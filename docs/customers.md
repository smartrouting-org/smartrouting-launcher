# Usuarios: CRUD hexagonal

## Arquitectura

El bloque customers ejecuta desde la raíz del workspace:

`pnpm nx g @nx/nest:application --name=customers-ms --directory=apps/customers-ms --linter=eslint --unitTestRunner=jest --verbose`.

En esta versión de Nx, `--directory` indica la carpeta final de la aplicación.
El módulo se genera en `apps/customers-ms/src/app/modules/customers`, dentro de su propio microservicio.
Inicia el servicio con `pnpm nx serve customers-ms`.
Durante la creación del monorepo, Docker lo construye e inicia automáticamente junto
al proyecto principal. El servicio se registra en `docker-compose.apps.yml` y publica
http://localhost:3002 (configurable mediante CUSTOMERS_PORT), evitando el puerto 3001
de Grafana. REST Client apunta a ese puerto; para ejecutar con Nx, cambia baseUrl a 3001.
El bootstrap usa `FastifyAdapter` y `NestFastifyApplication`, escucha en `0.0.0.0:3001`
y los filtros HTTP responden mediante `send()`.
Helmet se registra con `await fastify.register(helmet)` usando `@fastify/helmet` sobre la instancia del adaptador,
antes de configurar las rutas, con sus cabeceras de seguridad predeterminadas habilitadas globalmente.
La protección CSRF usa `@fastify/cookie` y `@fastify/csrf-protection`.
Primero solicita `GET /api/csrf-token` en customers, conserva la cookie y envía el
`csrfToken` devuelto en la cabecera `X-CSRF-Token` de POST, PATCH y DELETE.
Sin cookie y token válidos, las escrituras devuelven 403. Las peticiones GET, HEAD
y OPTIONS no requieren token. El archivo REST Client incluye este flujo.

customers/domain: contrato Customer, validaciones y puertos segregados de lectura/escritura.
customers/infrastructure/adapters/inbound/http/dto/requests: DTO de entrada HTTP para creación, actualización y consultas.
El ValidationPipe global aplica whitelist y transforma los cuerpos y query antes de llegar al controller.
ListCustomersQueryDto extiende PaginationQueryDto desde @shared/nestjs, al igual que el CRUD por defecto.
customers/application/use-cases: create-customer.use-case.ts, get-customer.use-case.ts, list-customers.use-case.ts,
update-customer.use-case.ts y delete-customer.use-case.ts. Cada archivo contiene un único caso de uso,
sin dependencias Nest ni ORM; se inyectan puertos segregados de lectura/escritura.
La consistencia de lectura está en customers/application/read-consistency.ts (SRP) y la paginación se reutiliza desde @shared/nestjs (libs/nestjs).
customers/infrastructure: controller REST, traducción de errores y adapter de repositorio.
CustomersModule conecta los casos de uso mediante factories y registra el controller en Nest.
El modelo expone id, name, email, createdAt y updatedAt; los emails se normalizan a minúsculas.

## Persistencia

El esquema Prisma incluye el modelo Customer, con email y documento únicos. El SQL de inicialización crea la base customers y las tablas customers y customer_addresses para instalaciones nuevas. Para bases existentes, revisa y aplica una migración de datos antes de iniciar el servicio; no se migran automáticamente tablas antiguas. Ejecuta pnpm db:customers:generate para generar el cliente.
Configura CUSTOMERS_DATABASE_WRITE_URL y CUSTOMERS_DATABASE_READ_URL en .env a partir de .env.database.example, creando la base de datos customers y sus credenciales. customers tiene sus propios pools write/read. Para desarrollo sin réplica, ambas URLs pueden apuntar a la misma base de datos.

## API

La URL en Docker es http://localhost:3002/api; con Nx local es http://localhost:3001/api. Las rutas son relativas al prefijo /api.
Abre apps/customers-ms/.restclient/customers.api.http en VS Code con REST Client y pulsa Send Request.
El directorio apps/customers-ms/.restclient incluye un README con el orden del flujo.
Ejecuta primero usersCsrf y createCustomer; las demás peticiones reutilizan el ID y el email de su respuesta.

| Método | Ruta                         | Resultado                                |
| ------ | ---------------------------- | ---------------------------------------- |
| GET    | /                            | 200, salud del servicio                  |
| GET    | /csrf-token                  | 200, token CSRF y cookie para escrituras |
| POST   | /customers                   | 201, crea un usuario                     |
| GET    | /customers?limit=20&offset=0 | 200, { items, limit, offset }            |
| GET    | /customers/:id               | 200, usuario o 404                       |
| PATCH  | /customers/:id               | 200, actualización parcial o 404         |
| DELETE | /customers/:id               | 204 sin cuerpo o 404                     |

POST: { "name": "Ana Pérez", "email": "ana@example.com" }
PATCH: { "name": "Ana María" } o { "email": "nuevo@example.com" }.
GET admite consistency=eventual|primary tanto en listado como en detalle.
Paginación: limit 1–100 (por defecto 20), offset 0–1000000 (por defecto 0), orden estable por id.
Los listados paginados pueden cambiar entre peticiones cuando hay escrituras concurrentes.

## Validación y errores

Solo se aceptan name y email en los cuerpos; name admite 1–100 caracteres y email hasta 254.
PATCH requiere al menos un campo. No se aceptan null, cuerpos que no sean objetos ni campos desconocidos.
Los DTO validan la capa HTTP con class-validator y el ValidationPipe global; los casos de uso repiten las reglas de dominio cuando se invocan fuera de HTTP.
Errores de entrada: 400. Usuario inexistente: 404. Email duplicado: 409, respaldado por índice único en BD.
Los demás errores del driver se propagan al manejo estándar de errores de Nest.
