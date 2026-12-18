export const CACHE_STORE = Symbol('CACHE_STORE')

export interface CacheStore {
  get<T>(key: string): Promise<T | null>
  /** TTL is expressed in milliseconds. Omit to use the module default. */
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>
  delete(key: string): Promise<void>
}
