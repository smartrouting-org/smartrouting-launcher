import { Logger } from '@nestjs/common'
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common'
import { createClient } from 'redis'
import type { RedisModuleOptions } from '../lib/redis.js'

export class RedisConnection implements OnModuleInit, OnApplicationShutdown {
  readonly client: ReturnType<typeof createClient>
  private readonly logger = new Logger(RedisConnection.name)

  constructor(readonly options: RedisModuleOptions) {
    if (!options.url || !/^rediss?:\/\//.test(options.url)) throw new Error('Redis requires a redis:// or rediss:// URL')
    for (const value of [options.defaultTtlMs, options.connectTimeoutMs]) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) throw new Error('Redis TTL and timeout must be positive integers')
    }
    this.client = createClient({
      url: options.url,
      socket: {
        connectTimeout: options.connectTimeoutMs ?? 5000,
        reconnectStrategy: (retries) => (retries < 5 ? Math.min((retries + 1) * 100, 1000) : new Error('Redis reconnect limit reached')),
      },
    })
    this.client.on('error', (error: Error) => this.logger.error('Redis client error', error.stack))
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.connect()
      await this.client.ping()
    } catch (error) {
      if (this.client.isOpen) this.client.destroy()
      throw error
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (!this.client.isOpen) return
    if (!this.client.isReady) {
      this.client.destroy()
      return
    }
    try {
      await this.client.close()
    } finally {
      if (this.client.isOpen) this.client.destroy()
    }
  }
}
