import type { EventPublisher, OutgoingEvent } from '../application/ports/event-publisher.js'
import type { KafkaConnection } from './kafka-connection.js'

export class KafkaEventPublisher implements EventPublisher {
  constructor(private readonly connection: KafkaConnection) {}

  async publish<T>(topic: string, event: OutgoingEvent<T>): Promise<void> {
    if (!topic.trim()) throw new Error('Event topic cannot be empty')
    const value = JSON.stringify(event.value)
    if (value === undefined) throw new Error('Event value must be JSON serializable')
    await this.connection.producer.send({
      topic,
      messages: [
        { value, ...(event.key === undefined ? {} : { key: event.key }), ...(event.headers === undefined ? {} : { headers: event.headers }) },
      ],
    })
  }
}
