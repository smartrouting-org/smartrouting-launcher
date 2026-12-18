# Persistencia: prisma / mysql

## Inicio

1. El archivo .env se genera automáticamente en la raíz del workspace. Revisa sus variables y las URLs de conexión; las variables existentes se conservan. .env.database.example contiene la configuración generada.
2. Inicia la base seleccionada: docker compose -f docker-compose.infra.yml up -d --wait mysql.
3. Ejecuta pnpm db:generate antes de compilar o iniciar la aplicación y después de modificar schema.prisma.
4. En desarrollo: pnpm db:migrate:dev --name init. En despliegue: pnpm db:migrate:deploy, una vez por release.

## Base de datos local en Docker

La selección del menú agrega automáticamente el servicio mysql a
docker-compose.infra.yml, con volumen persistente y healthcheck.
La base paymentsdb y el usuario payments_user usan las credenciales indicadas en el formulario. Ambos pools locales usan esa cuenta; configura una cuenta de solo lectura para PAYMENTS_MS_DATABASE_READ_URL si la necesitas. El contenedor crea la base y la cuenta al inicializar un volumen vacío.
MySQL toma MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD, MYSQL_ROOT_PASSWORD y MYSQL_PORT desde .env. Los cambios de credenciales no modifican usuarios de un volumen ya inicializado; actualízalos también en MySQL.
Si cambias el puerto publicado, actualiza ambas URLs en .env.
Las credenciales incluidas son para desarrollo local. Para otros entornos,
configura endpoints, autenticación y usuarios de lectura/escritura propios.
Desde otro contenedor en la misma red, utiliza mysql como host y el
puerto interno de la base. Puedes compartir la red iniciando ambos archivos:
docker compose -f docker-compose.apps.yml -f docker-compose.infra.yml up -d.

## MySQL unhealthy: ERROR 1045

Si MySQL inicia pero su healthcheck devuelve Access denied, verifica las credenciales
con: docker compose -f docker-compose.infra.yml exec mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -h 127.0.0.1 -u "$MYSQL_USER" -D "$MYSQL_DATABASE" -e "SELECT 1"'.
El healthcheck autentica al usuario de la aplicación; no basta con que el puerto esté abierto.

Las variables MYSQL\_\* solo crean la base y los usuarios al inicializar un volumen vacío.
Si el volumen procede de otra generación, cambiar .env o recrear el contenedor no
actualiza las cuentas almacenadas. Accede usando la contraseña administrativa original:
docker compose -f docker-compose.infra.yml exec mysql mysql -uroot -p.
Desde esa sesión, crea la base y el usuario del formulario y concede permisos sobre
esa base, o actualiza la cuenta existente para que coincida con .env.
Comprueba también la cuenta administrativa: docker compose -f docker-compose.infra.yml exec mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "SELECT 1"'.
El servicio database-metrics usa MYSQL_ROOT_PASSWORD; reparar solo la cuenta de la
aplicación no restablece la recolección si la contraseña administrativa tampoco coincide.
Al sincronizar la contraseña de root, revisa sus entradas en mysql.user (User y Host):
root@localhost y root@% pueden ser cuentas distintas. Conserva las otras cuentas y
bases del volumen y actualiza únicamente las credenciales que hayas configurado.
Después reintenta: docker compose -f docker-compose.infra.yml up -d --wait mysql.
La reparación de cuentas conserva las bases y los datos del volumen existente.

## CQRS y consistencia

PersistenceModule ya está registrado en AppModule. Inyecta CommandBus/QueryBus desde @nestjs/cqrs.
CreatePaymentCommand(amountMinor, currency) usa la primaria; GetPaymentQuery(id) usa lectura eventual.
GetPaymentQuery(id, 'primary') fuerza la primaria para lecturas críticas/read-after-write.
Los handlers dependen exclusivamente de puertos: PAYMENT_WRITE_REPOSITORY y PAYMENT_READ_REPOSITORY.
Las conexiones ORM están encapsuladas en infraestructura y no se exportan desde el módulo.
Payment es un ejemplo mínimo: el importe se almacena como cadena entera en unidades menores, sin coma flotante.
El proyecto inicial también expone un CRUD REST hexagonal sobre Payment. Consulta docs/default-project-crud.md para localizar sus peticiones REST.
La validación de moneda comprueba el formato de tres letras; adapta la lista de monedas al negocio.

## Pools y ciclo de vida

PAYMENTS_MS_DATABASE_WRITE_POOL_SIZE=10, PAYMENTS_MS_DATABASE_READ_POOL_SIZE=10.
PAYMENTS_MS_DATABASE_CONNECTION_TIMEOUT_MS=5000, PAYMENTS_MS_DATABASE_IDLE_TIMEOUT_MS=30000.
Cada proceso crea dos pools. Dimensiona SQL como réplicas de aplicación × (pool write + pool read),
reservando conexiones para migraciones/operación. En MongoDB el máximo se aplica por servidor y por cliente,
con conexiones adicionales de monitorización. No se crea un cliente por petición.
El arranque verifica ambas conexiones y limpia ambas si falla una. El cierre de Nest libera los pools;
main.ts habilita enableShutdownHooks(). No se registran credenciales ni URLs en logs propios.
Prisma usa @prisma/adapter-mariadb (sin mysql2). connectionLimit limita el pool; acquireTimeout y connectTimeout usan ms, idleTimeout segundos. Las opciones URL adicionales se rechazan: configura TLS explícitamente en el adapter según tu proveedor.

## Operación y transacciones

La infraestructura generada es una instancia local. La replicación SQL, promoción y failover deben configurarse para el entorno de despliegue.
Usa usuarios distintos y permisos SELECT/lectura para PAYMENTS_MS_DATABASE_READ_URL. No se hace fallback silencioso de URL.
Migraciones y transacciones deben ejecutarse únicamente sobre la conexión write. Para operaciones atómicas, implementa el caso de uso transaccional en infraestructura y propaga el cliente/manager transaccional a todos sus repositorios; no mezcles read dentro de esa transacción.
Prisma 7 requiere Node >=20.19 (o >=22.12/24) y TypeScript >=5.4. El cliente generado se incluye desde el código fuente para que Nx lo compile; moduleFormat=cjs coincide con el backend Nest estándar.
Para pagos reales agrega idempotencia, transiciones de estado y outbox según las reglas del dominio.
