import CircuitBreaker from 'opossum'
import {
  defaultResilienceOptions,
  ResilienceDeadline,
  ResilienceOverloaded,
  ResilienceUnavailable,
  ResilienceExecutor,
  type RetryPolicy,
  type ResilienceOptions,
  type ResilienceDependencies,
} from './contracts'
import { abortableDelay, throwIfAborted, untilDeadline } from './lifecycle'
type Action = () => Promise<unknown>
export class ResilienceEngine extends ResilienceExecutor {
  private readonly settings: ResilienceOptions
  private readonly circuits = new Map<string, CircuitBreaker<[Action], unknown>>()
  private readonly active = new Map<Promise<unknown>, AbortController>()
  private readonly counts = new Map<string, number>()
  private readonly lastUsed = new Map<string, number>()
  private readonly timer: ReturnType<typeof setInterval>
  private stopping = false
  constructor(
    options: Partial<ResilienceOptions>,
    private readonly dependencies: ResilienceDependencies,
  ) {
    super()
    this.settings = { ...defaultResilienceOptions, ...options }
    for (const [key, value] of Object.entries(this.settings)) {
      if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) throw new Error(key + ' inválido')
    }
    if (this.settings.errorPercent >= 100 || this.settings.retryAttempts > 5 || this.settings.retryMaxMs < this.settings.retryBaseMs) {
      throw new Error('Configuración de resiliencia inválida')
    }
    if (!dependencies.sharedScope) throw new Error('sharedScope es obligatorio')
    this.timer = setInterval(
      () => {
        for (const [scope, time] of this.lastUsed) {
          if (scope !== dependencies.sharedScope && Date.now() - time >= this.settings.idleMs) this.forget(scope)
        }
      },
      Math.min(this.settings.idleMs, 30000),
    )
    this.timer.unref()
    dependencies.observer?.sources({
      circuits: () =>
        [...this.circuits].map(([scope, c]) => ({ scope, state: c.opened ? 'open' : c.halfOpen || c.pendingClose ? 'half_open' : 'closed' })),
      concurrency: () => ({ active: this.active.size, limit: this.settings.concurrency }),
    })
  }
  private circuit(scope: string): CircuitBreaker<[Action], unknown> {
    const previous = this.circuits.get(scope)
    if (previous) {
      this.lastUsed.set(scope, Date.now())
      return previous
    }
    if (this.circuits.size >= this.settings.maxScopes + 2) throw new ResilienceOverloaded('Límite de circuitos alcanzado')
    this.lastUsed.set(scope, Date.now())
    const countsFailure = scope === this.dependencies.sharedScope ? this.dependencies.isSharedFailure : this.dependencies.isScopeFailure
    const breaker = new CircuitBreaker(async (action: Action) => action(), {
      name: scope,
      timeout: false,
      errorThresholdPercentage: this.settings.errorPercent,
      resetTimeout: this.settings.resetMs,
      volumeThreshold: this.settings.minimumRequests,
      rollingCountTimeout: this.settings.windowMs,
      rollingCountBuckets: 1,
      errorFilter: (error: unknown) => !countsFailure(error),
    })
    breaker.on('open', () => {
      this.dependencies.logger?.warn('Circuito abierto: ' + scope)
      this.dependencies.observer?.transition(scope, 'open')
    })
    breaker.on('halfOpen', () => {
      this.dependencies.logger?.log('Probando recuperación: ' + scope)
      this.dependencies.observer?.transition(scope, 'half_open')
    })
    breaker.on('close', () => {
      this.dependencies.logger?.log('Circuito cerrado: ' + scope)
      this.dependencies.observer?.transition(scope, 'closed')
    })
    this.circuits.set(scope, breaker)
    return breaker
  }
  async execute<T>(
    scope: string,
    operation: (signal: AbortSignal) => Promise<T>,
    operationName = 'operation',
    retryPolicy: RetryPolicy = 'none',
  ): Promise<T> {
    if (scope === this.dependencies.sharedScope) throw new Error('El scope de operación debe ser distinto del compartido')
    if (this.stopping) {
      this.dependencies.observer?.rejected(scope, 'stopped')
      throw new ResilienceUnavailable('Servicio detenido')
    }
    if (this.active.size >= this.settings.concurrency || (this.counts.get(scope) ?? 0) >= this.settings.scopeConcurrency) {
      this.dependencies.observer?.rejected(scope, 'capacity')
      throw new ResilienceOverloaded('Límite de concurrencia alcanzado')
    }
    const server = this.circuit(this.dependencies.sharedScope)
    const tenant = this.circuit(scope)
    const run = async (): Promise<T> => {
      const controller = new AbortController()
      const attempts = retryPolicy === 'read-only' && !server.halfOpen && !tenant.halfOpen ? this.settings.retryAttempts : 1
      const work = Promise.resolve().then(async () => {
        for (let attempt = 1; ; attempt++) {
          throwIfAborted(controller.signal)
          if (this.stopping) throw new ResilienceUnavailable('Servicio detenido')
          if (server.opened || tenant.opened) throw Object.assign(new Error('Circuito abierto'), { code: 'EOPENBREAKER' })
          try {
            return await operation(controller.signal)
          } catch (error) {
            throwIfAborted(controller.signal)
            if (attempt >= attempts || error instanceof ResilienceUnavailable || !this.dependencies.isTransient(error)) throw error
            const cap = Math.min(this.settings.retryMaxMs, this.settings.retryBaseMs * 2 ** (attempt - 1))
            await abortableDelay(Math.floor(Math.random() * (cap + 1)), controller.signal)
          }
        }
      })
      this.active.set(work, controller)
      this.counts.set(scope, (this.counts.get(scope) ?? 0) + 1)
      const timer = setTimeout(() => controller.abort(new ResilienceDeadline('Tiempo de operación excedido')), this.settings.operationMs)
      const started = performance.now()
      let outcome: 'success' | 'failure' | 'timeout' = 'success'
      try {
        return await work
      } catch (error) {
        outcome = error instanceof ResilienceDeadline ? 'timeout' : 'failure'
        throw error
      } finally {
        this.dependencies.observer?.completed(scope, operationName, outcome, (performance.now() - started) / 1000)
        clearTimeout(timer)
        this.active.delete(work)
        const count = (this.counts.get(scope) ?? 1) - 1
        if (count) this.counts.set(scope, count)
        else this.counts.delete(scope)
      }
    }
    try {
      return (await tenant.fire(() => server.fire(run))) as T
    } catch (error) {
      if ((error as { code?: string })?.code === 'EOPENBREAKER') this.dependencies.observer?.rejected(scope, 'circuit_open')
      if (error instanceof ResilienceUnavailable) throw error
      if (this.dependencies.isSharedFailure(error) || (error as { code?: string })?.code === 'EOPENBREAKER')
        throw new ResilienceUnavailable(undefined, error)
      throw error
    }
  }
  forget(scope: string): void {
    if (this.counts.has(scope) || scope === this.dependencies.sharedScope) return
    this.circuits.get(scope)?.shutdown()
    this.circuits.delete(scope)
    this.lastUsed.delete(scope)
  }
  snapshot(): ReadonlyArray<{ scope: string; open: boolean; failures: number; successes: number; rejects: number }> {
    return [...this.circuits].map(([scope, c]) => ({
      scope,
      open: c.opened,
      failures: c.stats.failures,
      successes: c.stats.successes,
      rejects: c.stats.rejects,
    }))
  }
  async stop(deadline = Date.now() + this.settings.drainMs): Promise<void> {
    this.stopping = true
    clearInterval(this.timer)
    for (const circuit of this.circuits.values()) circuit.shutdown()
    this.circuits.clear()
    this.lastUsed.clear()
    for (const controller of this.active.values()) controller.abort(new ResilienceUnavailable('Servicio detenido'))
    await untilDeadline(Promise.allSettled([...this.active.keys()]), deadline)
  }
}
