import { Module } from '@nestjs/common'
import type { DynamicModule, Provider } from '@nestjs/common'
import type { KafkaModuleAsyncOptions, KafkaModuleOptions } from './lib/kafka.js'
import { EVENT_PUBLISHER } from './application/ports/event-publisher.js'
import { EVENT_SUBSCRIBER } from './application/ports/event-subscriber.js'
import { KafkaConnection } from './infrastructure/kafka-connection.js'
import { KafkaEventPublisher } from './infrastructure/kafka-event-publisher.js'
import { KafkaEventSubscriber } from './infrastructure/kafka-event-subscriber.js'

const KAFKA_OPTIONS = Symbol('KAFKA_OPTIONS')

@Module({})
export class KafkaModule {
  static register(options: KafkaModuleOptions): DynamicModule {
    return this.configure({ provide: KAFKA_OPTIONS, useValue: options })
  }

  static registerAsync(options: KafkaModuleAsyncOptions): DynamicModule {
    return this.configure({ provide: KAFKA_OPTIONS, inject: options.inject ?? [], useFactory: options.useFactory }, options.imports)
  }

  private static configure(options: Provider, imports: DynamicModule['imports'] = []): DynamicModule {
    return {
      module: KafkaModule,
      imports,
      providers: [
        options,
        { provide: KafkaConnection, inject: [KAFKA_OPTIONS], useFactory: (config: KafkaModuleOptions) => new KafkaConnection(config) },
        { provide: EVENT_PUBLISHER, inject: [KafkaConnection], useFactory: (connection: KafkaConnection) => new KafkaEventPublisher(connection) },
        { provide: EVENT_SUBSCRIBER, inject: [KafkaConnection], useFactory: (connection: KafkaConnection) => new KafkaEventSubscriber(connection) },
      ],
      exports: [EVENT_PUBLISHER, EVENT_SUBSCRIBER],
    }
  }
}
