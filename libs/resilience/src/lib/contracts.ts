export class ResilienceUnavailable extends Error {
  constructor(
    message = 'Persistencia temporalmente no disponible',
    readonly original?: unknown,
  ) {
    super(message)
  }
}
export class ResilienceOverloaded extends ResilienceUnavailable {}
export class ResilienceDeadline extends ResilienceUnavailable {}
export type RetryPolicy = 'none' | 'read-only'
export abstract class ResilienceExecutor {
  abstract execute<T>(scope: string, operation: (signal: AbortSignal) => Promise<T>, operationName?: string, retryPolicy?: RetryPolicy): Promise<T>
  abstract forget(scope: string): void
  abstract stop(deadline?: number): Promise<void>
  abstract snapshot(): ReadonlyArray<{ scope: string; open: boolean; failures: number; successes: number; rejects: number }>
}
export interface ResilienceOptions {
  errorPercent: number
  minimumRequests: number
  windowMs: number
  resetMs: number
  operationMs: number
  maxScopes: number
  concurrency: number
  scopeConcurrency: number
  idleMs: number
  drainMs: number
  retryAttempts: number
  retryBaseMs: number
  retryMaxMs: number
}
export const defaultResilienceOptions: Readonly<ResilienceOptions> = {
  errorPercent: 50,
  minimumRequests: 5,
  windowMs: 10000,
  resetMs: 30000,
  operationMs: 10000,
  maxScopes: 100,
  concurrency: 20,
  scopeConcurrency: 5,
  idleMs: 300000,
  drainMs: 15000,
  retryAttempts: 3,
  retryBaseMs: 100,
  retryMaxMs: 1000,
}
export interface ResilienceObserver {
  completed(scope: string, operation: string, outcome: 'success' | 'failure' | 'timeout', seconds: number): void
  rejected(scope: string, reason: 'capacity' | 'circuit_open' | 'stopped'): void
  transition(scope: string, state: 'closed' | 'open' | 'half_open'): void
  sources(readers: {
    circuits?: () => { scope: string; state: 'closed' | 'open' | 'half_open' }[]
    concurrency?: () => { active: number; limit: number }
  }): void
}
export interface ResilienceDependencies {
  sharedScope: string
  isTransient(error: unknown): boolean
  isSharedFailure(error: unknown): boolean
  isScopeFailure(error: unknown): boolean
  observer?: ResilienceObserver
  logger?: { log(message: string): void; warn(message: string): void }
}
