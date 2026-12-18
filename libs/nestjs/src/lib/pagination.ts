import { Type } from 'class-transformer'
import { IsInt, IsOptional, Max, Min } from 'class-validator'

export const DEFAULT_PAGE_LIMIT = 20
export const MAX_PAGE_LIMIT = 100
export const MAX_PAGE_OFFSET = 1000000

export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_PAGE_OFFSET)
  offset?: number
}

export class PaginationValidationError extends Error {}

export interface PaginationPage<T> {
  items: T[]
  limit: number
  offset: number
}

export function parsePageNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+$/.test(String(value))) {
    throw new PaginationValidationError('Paginación no válida')
  }
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new PaginationValidationError('Paginación fuera de rango')
  }
  return number
}

export function paginationPage<T>(items: T[], limit: number, offset: number): PaginationPage<T> {
  return { items, limit, offset }
}
