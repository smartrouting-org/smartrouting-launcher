import type { FactoryProvider, ModuleMetadata } from '@nestjs/common'

export interface KafkaModuleOptions {
  brokers: string[]
  clientId: string
  /** Omit for publisher-only services. Independent services use different groups. */
  groupId?: string
  connectionTimeoutMs?: number
}

export type KafkaModuleAsyncOptions = Pick<ModuleMetadata, 'imports'> & Pick<FactoryProvider<KafkaModuleOptions>, 'inject' | 'useFactory'>
