import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common'
import { Kafka } from 'kafkajs'
import type { Consumer, Producer } from 'kafkajs'
import type { KafkaModuleOptions } from '../lib/kafka.js'

export class KafkaConnection implements OnModuleInit, OnApplicationShutdown {
  readonly producer: Producer
  readonly consumer?: Consumer

  constructor(options: KafkaModuleOptions) {
    if (!options.clientId?.trim() || !options.brokers?.length || options.brokers.some((broker) => !broker.trim())) {
      throw new Error('Kafka requires clientId and at least one broker')
    }
    if (options.groupId !== undefined && !options.groupId.trim()) throw new Error('Kafka groupId cannot be empty')
    if (options.connectionTimeoutMs !== undefined && (!Number.isSafeInteger(options.connectionTimeoutMs) || options.connectionTimeoutMs <= 0)) {
      throw new Error('Kafka connectionTimeoutMs must be a positive integer')
    }
    const kafka = new Kafka({ clientId: options.clientId, brokers: options.brokers, connectionTimeout: options.connectionTimeoutMs ?? 5000 })
    this.producer = kafka.producer()
    if (options.groupId) this.consumer = kafka.consumer({ groupId: options.groupId })
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.producer.connect()
      await this.consumer?.connect()
    } catch (error) {
      await this.disconnect()
      throw error
    }
  }

  async onApplicationShutdown(): Promise<void> {
    const results = await this.disconnect()
    const errors = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected').map((result) => result.reason)
    if (errors.length) throw new AggregateError(errors, 'Failed to close Kafka connections')
  }

  private async disconnect(): Promise<PromiseSettledResult<void>[]> {
    // Drain handlers first: an in-flight consumer may still publish through this producer.
    const consumers = await Promise.allSettled([this.consumer?.disconnect() ?? Promise.resolve()])
    const producers = await Promise.allSettled([this.producer.disconnect()])
    return [...consumers, ...producers]
  }
}
