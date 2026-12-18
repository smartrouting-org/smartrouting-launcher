import { Module } from '@nestjs/common'
import type { DynamicModule, Provider } from '@nestjs/common'
import type { RedisModuleAsyncOptions, RedisModuleOptions } from './lib/redis.js'
import { CACHE_STORE } from './application/ports/cache-store.js'
import { RedisConnection } from './infrastructure/redis-connection.js'
import { RedisCacheAdapter } from './infrastructure/redis-cache-adapter.js'

const REDIS_OPTIONS = Symbol('REDIS_OPTIONS')

@Module({})
export class RedisModule {
  static register(options: RedisModuleOptions): DynamicModule {
    return this.configure({ provide: REDIS_OPTIONS, useValue: options })
  }

  static registerAsync(options: RedisModuleAsyncOptions): DynamicModule {
    return this.configure({ provide: REDIS_OPTIONS, inject: options.inject ?? [], useFactory: options.useFactory }, options.imports)
  }

  private static configure(options: Provider, imports: DynamicModule['imports'] = []): DynamicModule {
    return {
      module: RedisModule,
      imports,
      providers: [
        options,
        { provide: RedisConnection, inject: [REDIS_OPTIONS], useFactory: (config: RedisModuleOptions) => new RedisConnection(config) },
        { provide: CACHE_STORE, inject: [RedisConnection], useFactory: (connection: RedisConnection) => new RedisCacheAdapter(connection) },
      ],
      exports: [CACHE_STORE],
    }
  }
}
