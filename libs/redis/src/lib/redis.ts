import type { FactoryProvider, ModuleMetadata } from '@nestjs/common'

export interface RedisModuleOptions {
  url: string
  /** Use a different prefix for each microservice unless entries are intentionally shared. */
  keyPrefix?: string
  defaultTtlMs?: number
  connectTimeoutMs?: number
}

export type RedisModuleAsyncOptions = Pick<ModuleMetadata, 'imports'> & Pick<FactoryProvider<RedisModuleOptions>, 'inject' | 'useFactory'>
