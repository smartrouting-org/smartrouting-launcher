import type { CacheStore } from '../application/ports/cache-store.js'
import type { RedisConnection } from './redis-connection.js'

export class RedisCacheAdapter implements CacheStore {
  constructor(private readonly connection: RedisConnection) {}

  async get<T>(key: string): Promise<T | null> {
    const value = await this.connection.client.get(this.key(key))
    return value === null ? null : (JSON.parse(value) as T)
  }

  async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    const ttl = ttlMs ?? this.connection.options.defaultTtlMs
    if (ttl !== undefined && (!Number.isSafeInteger(ttl) || ttl <= 0)) throw new Error('Cache TTL must be a positive integer in milliseconds')
    const serialized = JSON.stringify(value)
    if (serialized === undefined) throw new Error('Cache value must be JSON serializable')
    await this.connection.client.set(this.key(key), serialized, ttl === undefined ? undefined : { PX: ttl })
  }

  async delete(key: string): Promise<void> {
    await this.connection.client.del(this.key(key))
  }

  private key(key: string): string {
    if (!key.trim()) throw new Error('Cache key cannot be empty')
    return (this.connection.options.keyPrefix ?? '') + key
  }
}
