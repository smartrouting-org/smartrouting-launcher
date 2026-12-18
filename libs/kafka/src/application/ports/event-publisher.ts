export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER')

export interface OutgoingEvent<T = unknown> {
  value: T
  key?: string
  headers?: Record<string, string>
}

export interface EventPublisher {
  publish<T>(topic: string, event: OutgoingEvent<T>): Promise<void>
}
