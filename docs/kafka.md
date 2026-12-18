# Librería compartida Kafka

Importa desde @shared/kafka. La librería vive en libs/kafka y cada microservicio
configura su módulo una vez, en el módulo que proporciona sus productores o consumidores.

## Registrar la conexión

```ts
import { Module } from '@nestjs/common'
import { KafkaModule } from '@shared/kafka'

@Module({
  imports: [
    KafkaModule.register({
      brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
      clientId: 'orders-ms',
      groupId: 'orders-ms-events',
    }),
  ],
})
export class OrdersModule {}
```

También existe KafkaModule.registerAsync({ imports, inject, useFactory }) para
resolver las opciones con proveedores de configuración de NestJS.
No es un módulo global: importa el módulo configurado en el módulo que consume
los puertos, o reexpórtalo desde un módulo de integración propio del microservicio.

## Publicar eventos

```ts
import { Inject, Injectable } from '@nestjs/common'
import { EVENT_PUBLISHER } from '@shared/kafka'
import type { EventPublisher } from '@shared/kafka'

@Injectable()
export class PublishOrder {
  constructor(@Inject(EVENT_PUBLISHER) private readonly events: EventPublisher) {}

  execute(order: { id: string }): Promise<void> {
    return this.events.publish('events', { key: order.id, value: { type: 'order.created', order } })
  }
}
```

Para mantener un caso de uso puro, conecta EventPublisher mediante una factory
NestJS en lugar de utilizar decoradores en aplicación. El puerto no importa Nest
ni KafkaJS. La aplicación define sus contratos de eventos; el adaptador serializa
el valor como JSON y propaga los fallos de publicación.

## Consumir eventos

```ts
import { Inject, Injectable } from '@nestjs/common'
import type { OnModuleInit } from '@nestjs/common'
import { EVENT_SUBSCRIBER } from '@shared/kafka'
import type { EventSubscriber } from '@shared/kafka'

@Injectable()
export class OrdersConsumer implements OnModuleInit {
  constructor(@Inject(EVENT_SUBSCRIBER) private readonly events: EventSubscriber) {}

  async onModuleInit(): Promise<void> {
    await this.events.subscribe(['events'], async (event) => {
      if (event.value === null) return
      const payload: unknown = JSON.parse(event.value)
      // Valida payload y delega en el caso de uso de este microservicio.
      console.log(event.topic, payload)
    })
  }
}
```

Registra el consumidor en providers. Realiza una única llamada a subscribe con
todos los tópicos del módulo y distribuye los mensajes en el handler. El tercer
argumento permite fromBeginning (false por defecto). Los errores del handler se
propagan a KafkaJS; no se capturan como éxitos. Los handlers deben ser idempotentes
porque Kafka puede volver a entregar mensajes.

Microservicios que deban recibir cada uno los mismos eventos usan groupId
distintos. Réplicas del mismo consumidor comparten groupId para repartir carga.
Omite groupId si el microservicio solo publica. Cada proceso tiene su conexión;
no se comparten conexiones en memoria entre microservicios.

## Ciclo de vida y Docker

El dashboard Kafka UI se inicia junto con Kafka y está disponible en
http://localhost:8082. Puedes cambiar el puerto con KAFKA_UI_PORT. Se conecta al
broker por kafka:29092 dentro de Docker; el puerto 9092 no es una interfaz HTTP.

KafkaConnection conecta en onModuleInit y desconecta productor y consumidor en
onApplicationShutdown. En el bootstrap de cada microservicio activa:

```ts
app.enableShutdownHooks()
```

Inicia docker-compose.infra.yml y espera a que kafka-topics-init termine con
código 0 antes de iniciar consumidores. Desde el host usa localhost:9092; desde
la red Compose configura KAFKA_BROKERS=kafka:29092. Publica y consume únicamente
los tópicos configurados en el inicializador. Los adaptadores y conexiones están
en infrastructure; la API pública exporta módulos, opciones y puertos.

Al aplicar el bloque Kafka, la CLI arranca el broker, espera a que esté saludable
y ejecuta kafka-topics-init con los tópicos indicados en el menú. Requiere Docker
disponible; si falla el arranque o la creación, el bloque informa un error.
El inicializador termina tras crearlos y no se ejecuta
de nuevo cuando Docker reinicia automáticamente el broker. Si faltan tópicos,
ejecuta desde la raíz del workspace:

```sh
docker compose -f docker-compose.infra.yml run --rm kafka-topics-init
docker compose -f docker-compose.infra.yml exec kafka kafka-topics --bootstrap-server kafka:29092 --list
```

La inicialización usa --if-not-exists: crea los que falten y conserva los existentes.
