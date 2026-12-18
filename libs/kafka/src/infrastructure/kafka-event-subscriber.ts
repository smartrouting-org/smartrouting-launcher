import type { EventHandler, EventSubscriber } from '../application/ports/event-subscriber.js'
import type { KafkaConnection } from './kafka-connection.js'

export class KafkaEventSubscriber implements EventSubscriber {
  private started = false

  constructor(private readonly connection: KafkaConnection) {}

  async subscribe(topics: string[], handler: EventHandler, fromBeginning = false): Promise<void> {
    const consumer = this.connection.consumer
    if (!consumer) throw new Error('Configure groupId in KafkaModule to consume events')
    if (!topics.length || topics.some((topic) => !topic.trim())) throw new Error('At least one event topic is required')
    if (this.started) throw new Error('Subscribe once per KafkaModule with all topics and dispatch in the application handler')
    this.started = true
    try {
      await consumer.subscribe({ topics, fromBeginning })
      await consumer.run({
        eachMessage: async ({ topic, partition, message }) => {
          await handler({
            topic,
            partition,
            key: message.key?.toString() ?? null,
            value: message.value?.toString() ?? null,
            headers: Object.fromEntries(
              Object.entries(message.headers ?? {}).map(([name, value]) => [
                name,
                Array.isArray(value) ? value.map((item) => item.toString()) : value?.toString(),
              ]),
            ),
          })
        },
      })
    } catch (error) {
      this.started = false
      throw error
    }
  }
}
