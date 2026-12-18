# Observabilidad local con LGTM

El servicio lgtm utiliza grafana/otel-lgtm e incluye OpenTelemetry Collector,
Loki (logs), Grafana, Tempo (trazas) y Prometheus (métricas), preconfigurados.

## Iniciar

```sh
docker compose -f docker-compose.infra.yml up -d lgtm
```

Grafana: http://localhost:3001 (usuario admin, contraseña admin).
OTLP HTTP: http://localhost:4318. OTLP gRPC: localhost:4317.
Los datos se conservan en el volumen lgtm-data.
Este comando también inicia node-exporter, requerido por lgtm.
Puedes cambiar los puertos con LGTM_GRAFANA_PORT, LGTM_OTLP_HTTP_PORT y
LGTM_OTLP_GRPC_PORT en el entorno o en el archivo .env del workspace.

## Métricas del servidor y dashboard

node-exporter obtiene métricas del host Linux mediante el namespace PID
y el sistema de archivos del host montado en modo de solo lectura.
El montaje no solicita propagación rslave, para no exigir que / sea compartido.
Prometheus consulta node-exporter:9100 cada 15 segundos por la red interna de Compose.
El exporter no publica puertos en el host ni requiere habilitar la red host de Docker Desktop.
LGTM espera a que el endpoint /metrics del exporter esté disponible antes de iniciar.
Con Docker Desktop, las métricas de CPU y memoria corresponden a la VM Linux de Docker.
Las métricas de interfaces de red describen el namespace de red del exporter.

En Grafana, abre Dashboards → carpeta con el nombre del microservicio →
Infraestructura. El dashboard se provisiona automáticamente al iniciar LGTM e
incluye disponibilidad del exporter, CPU, RAM, disco, red, carga y uptime.
La etiqueta microservice identifica la pila que recoge las métricas del servidor;
estas métricas describen el host completo, no solo el proceso del microservicio.

Configuración generada en infra/observability:

- prometheus.yml: scraping y configuración OTLP de Prometheus.
- grafana/provider.yml: carpeta y provisioning del dashboard.
- grafana/infrastructure.json: paneles y consultas PromQL.

Para comprobar la recolección:

```sh
docker compose -f docker-compose.infra.yml logs node-exporter
docker compose -f docker-compose.infra.yml exec lgtm curl -fsS http://node-exporter:9100/metrics
docker compose -f docker-compose.infra.yml exec lgtm curl -fsS http://localhost:9090/api/v1/targets
```

En Grafana Explore, selecciona Prometheus y consulta up{job="node-exporter"}.
El valor 1 indica que Prometheus está recogiendo métricas.

El bootstrap de trazas del microservicio utiliza localhost:4318/v1/traces
por defecto. Si cambias el puerto HTTP, configura OTEL_EXPORTER_OTLP_ENDPOINT
con la URL completa de trazas (http://localhost:PUERTO/v1/traces).
Los clientes OTLP de métricas y logs pueden usar los endpoints
http://localhost:4318/v1/metrics y http://localhost:4318/v1/logs.

## Microservicio en Docker

Si seleccionaste Docker, inicia ambos archivos para compartir la red:

```sh
docker compose -f docker-compose.apps.yml -f docker-compose.infra.yml up -d
```

Dentro de esa red, el endpoint HTTP es http://lgtm:4318.
El compose del microservicio configura las trazas a http://lgtm:4318/v1/traces.

## Dashboard de base de datos

Con una base seleccionada en el menú y LGTM habilitado, se provisiona
**Base de datos · MongoDB/MySQL/PostgreSQL** en la misma carpeta de Grafana.
Inicia la recolección con:

```sh
docker compose -f docker-compose.infra.yml up -d --build database-metrics lgtm
```

database-metrics consulta el motor cada 15 s por la red interna; no publica puertos.
Las credenciales se leen del entorno de Compose y no se incluyen en etiquetas ni logs.
Para un servidor externo, ajusta DB_HOST, DB_NAME, DB_USER y DB_PASSWORD del collector.
Usa una cuenta con permisos de estadísticas (pg_monitor en PostgreSQL,
PROCESS y lectura de information_schema en MySQL, clusterMonitor y dbStats en MongoDB).
La configuración local reutiliza la cuenta administrativa creada por Compose.

Los pools de aplicación se exportan por OTLP, separados por rol write/read y proceso.
El límite configurado está disponible para todos los adapters. Los contadores de
ocupación, conexiones libres y cola solo aparecen si el driver expone su pool:
TypeORM PostgreSQL/MySQL y Prisma PostgreSQL/MySQL. Los adapters Prisma MongoDB
y TypeORM MongoDB no exponen una API pública equivalente: estos paneles indican
Sin datos. Las sesiones del servidor nunca se presentan como ocupación del pool.

Consultas lentas activas cuenta operaciones > 1 s al sondear; no es un registro
de todas las consultas lentas. MySQL también muestra Slow_queries (long_query_time).
PostgreSQL habilita pg_stat_statements en la infraestructura local para latencia
media de consultas. En volúmenes existentes ejecuta CREATE EXTENSION IF NOT EXISTS
pg_stat_statements en la base seleccionada y reinicia PostgreSQL con el nuevo comando.
MongoDB usa currentOp y opLatencies; no requiere habilitar el profiler.
No se exportan texto SQL, comandos ni parámetros de consultas.
Recolección por sección permite detectar métricas ausentes por permisos o versión;
un error elimina los valores anteriores de esa sección en vez de mostrarlos como actuales.

## Dashboard de Redis

Al seleccionar Redis y LGTM se provisiona **Redis** en la misma carpeta de Grafana
que Infraestructura y Base de datos. Configuración: infra/observability/grafana/redis.json.

```sh
docker compose -f docker-compose.infra.yml up -d lgtm
```

El comando también inicia redis-exporter y Redis. Prometheus consulta
redis-exporter:9121 cada 15 s por la red interna, sin publicar el puerto del exporter.
El dashboard incluye disponibilidad, uptime, memoria/RSS, fragmentación, cache hit
ratio, claves/TTL, expiraciones/evictions, clientes, rechazos, comandos, tiempo medio
de ejecución, tráfico, CPU y cambios pendientes de snapshot RDB.

Disponibilidad del exporter y de Redis se muestran por separado. Las métricas son
del servidor, no del pool del cliente. El tiempo por comando proviene de commandstats,
no mide latencia de red ni percentiles. No se recolectan claves ni argumentos.
El uso porcentual de memoria queda Sin datos si maxmemory=0; el hit ratio y el
tiempo medio quedan Sin datos si no hay operaciones en el intervalo.
Los cambios RDB no describen la durabilidad del AOF (habilitado en el Redis generado).

Para un Redis externo ajusta REDIS_ADDR en redis-exporter; si requiere autenticación,
configura REDIS_USER y REDIS_PASSWORD en el entorno del exporter.
Para verificar la recolección, consulta en Grafana Explore:
up{job="redis-exporter"} y redis_up{job="redis-exporter"}; ambos deben valer 1.

## Dashboard de Kafka

Al seleccionar Kafka y LGTM se provisiona **Kafka** en la misma carpeta de Grafana
que Infraestructura, Base de datos y Redis (según las tecnologías seleccionadas).
Configuración: infra/observability/grafana/kafka.json.

```sh
docker compose -f docker-compose.infra.yml up -d lgtm
```

El comando también inicia kafka-exporter y el broker Kafka. El exporter utiliza
el listener interno kafka:29092 y espera el healthcheck del broker. Prometheus
consulta kafka-exporter:9308 cada 15 s sin publicar ese puerto en el host.
Los tópicos del proyecto se crean durante la generación mediante kafka-topics-init.

El dashboard permite filtrar por exporter, tópico y grupo consumidor e incluye:
brokers, tópicos/particiones, replicación/ISR, líderes, avance de offsets de
producción, rango retenido, lag por grupo/tópico/partición, miembros y commits.
Los grupos aparecen cuando existen consumidores registrados. Sin consumidores,
commits válidos o permisos de lectura, los paneles afectados muestran Sin datos.
Los grupos inactivos con offsets conservados también se recolectan.

El lag se expresa en offsets, no en segundos. Las tasas usan deriv sobre gauges
de offsets y son estimaciones; los commits no miden mensajes procesados exactamente.
Los offsets retenidos no cuentan mensajes exactos cuando hay compactación o
transacciones. Los resets pueden alterar estas estimaciones.
Disponibilidad del exporter indica scraping HTTP, no garantiza que toda la
recolección Kafka haya tenido éxito; revisa brokers y logs del exporter.
La configuración local de un broker con replication-factor=1 no ofrece redundancia.

Para un clúster externo ajusta --kafka.server (repetible) y --kafka.version en
kafka-exporter, y sus opciones SASL/TLS si corresponden. La cuenta necesita permisos
para describir tópicos y grupos y consultar sus offsets. No se leen payloads.
Para comprobar la recolección consulta en Grafana Explore:
up{job="kafka-exporter"}, kafka_brokers y kafka_consumergroup_lag.
