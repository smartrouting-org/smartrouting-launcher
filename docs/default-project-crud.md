# CRUD de payments-ms

La aplicación inicial incluye un CRUD REST hexagonal, siguiendo el patrón de customers.
La entidad de ejemplo Payment conserva los campos amountMinor (cadena entera positiva,
máximo 30 dígitos), currency (tres letras mayúsculas) y status (PENDING, COMPLETED o CANCELLED).
Adapta este dominio a las reglas del proyecto.

## Arquitectura

- src/app/payments/domain: entidad, validaciones, errores y puertos read/write, sin dependencias de Nest ni ORM.
- src/app/payments/application/use-cases: crear, obtener, listar, actualizar y eliminar; dependen de los puertos.
- src/app/payments/infrastructure/http: un controlador REST por operación y traducción compartida de errores a HTTP.
- src/app/payments/payments.module.ts: composición e inyección de dependencias.
- src/app/persistence/infrastructure: adaptadores del ORM seleccionado y conexiones independientes write/read. Los contratos CQRS se reexportan desde el dominio del feature; ambos caminos usan la misma entidad y repositorios.

## Endpoints

El prefijo global de Nest es /api y el recurso es /payments:

| Método | Ruta                            | Operación                                                |
| ------ | ------------------------------- | -------------------------------------------------------- |
| POST   | /api/payments                   | Crear con amountMinor y currency; status inicial PENDING |
| GET    | /api/payments?limit=20&offset=0 | Listar con paginación (limit 1–100; offset 0–1000000)    |
| GET    | /api/payments/:id               | Consultar por ID                                         |
| PATCH  | /api/payments/:id               | Actualizar amountMinor, currency o status                |
| DELETE | /api/payments/:id               | Eliminar, respuesta 204                                  |

Las lecturas aceptan consistency=eventual (por defecto) o consistency=primary.
Los datos inválidos devuelven 400 y los registros inexistentes 404.
Los errores internos del driver no se devuelven al cliente.
La DTO ListPaymentsQueryDto extiende PaginationQueryDto desde libs/nestjs; class-validator valida los límites y class-transformer convierte limit y offset a números mediante el ValidationPipe global.
Configura la base de datos y ejecuta las migraciones o db:push indicadas en docs/database.md antes de usar el CRUD.

Puedes ejecutar las peticiones de apps/payments-ms/.restclient/payments.http con REST Client.
Primero ejecuta GET /api/csrf-token y conserva la cookie devuelta. Las operaciones
POST, PATCH y DELETE requieren además la cabecera X-CSRF-Token con el csrfToken
de esa respuesta; un token ausente o inválido devuelve 403. La petición inicial
está incluida en el archivo REST Client (mantén habilitado su almacén de cookies).
