# Librería compartida Redis

Importa desde @shared/redis. La librería vive en libs/redis y cada microservicio
registra su configuración en el módulo que proporciona sus servicios de caché.

```ts
import { Module } from '@nestjs/common'
import { RedisModule } from '@shared/redis'

@Module({
  imports: [
    RedisModule.register({
      url: process.env.REDIS_URL ?? 'redis://localhost:6379',
      keyPrefix: 'orders-ms:',
      defaultTtlMs: 60000,
    }),
  ],
})
export class OrdersModule {}
```

También existe RedisModule.registerAsync({ imports, inject, useFactory }) para
resolver las opciones con proveedores de configuración. No es un módulo global:
impórtalo donde se consumen los puertos o reexpórtalo desde un módulo propio.

## Puerto de caché

```ts
import { Inject, Injectable } from '@nestjs/common'
import { CACHE_STORE } from '@shared/redis'
import type { CacheStore } from '@shared/redis'

@Injectable()
export class OrderCache {
  constructor(@Inject(CACHE_STORE) private readonly cache: CacheStore) {}

  async example(): Promise<void> {
    await this.cache.set('order:42', { id: '42' }, 30000)
    const order = await this.cache.get<{ id: string }>('order:42')
    if (order) console.log(order.id)
    await this.cache.delete('order:42')
  }
}
```

Los valores se serializan como JSON. get devuelve null cuando la clave no existe.
El parámetro TTL y defaultTtlMs se expresan en milisegundos y deben ser enteros
positivos. Sin TTL explícito ni predeterminado, la clave no expira. Cada operación
antepone keyPrefix a la clave. Usa prefijos distintos por microservicio para
aislar sus claves, o el mismo prefijo si los datos son intencionalmente compartidos.

El puerto CacheStore no importa Nest ni el cliente Redis. Para casos de uso puros,
inyéctalo mediante una factory NestJS. Los fallos del cliente y de serialización
se propagan al llamador, que decide su política de recuperación.

RedisConnection conecta y verifica PING en onModuleInit. Durante el cierre vacía
la cola y cierra el cliente; también libera la conexión si falla la inicialización.
Activa app.enableShutdownHooks() en el bootstrap de cada microservicio. Cada proceso
mantiene su propio cliente. Desde el host usa redis://localhost:6379; desde la red
Compose configura REDIS_URL=redis://redis:6379.
