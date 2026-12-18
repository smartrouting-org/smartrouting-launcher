export const EVENT_SUBSCRIBER = Symbol('EVENT_SUBSCRIBER')

export interface IncomingEvent {
  topic: string
  partition: number
  key: string | null
  value: string | null
  headers: Record<string, string | string[] | undefined>
}

export type EventHandler = (event: IncomingEvent) => Promise<void>

export interface EventSubscriber {
  subscribe(topics: string[], handler: EventHandler, fromBeginning?: boolean): Promise<void>
}
