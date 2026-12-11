import type { ValidateContext } from './types'

/**
 * 从响应体中提取 code：兼容 `{ res: { code } }` 与平铺 `{ code }`。
 * 优先 `res.code`，缺失时回退到平铺 `code`，与 App 的 settleResponse 语义一致。
 */
export function extractCode(body: unknown): number {
  if (body == null || typeof body !== 'object') return -1
  const raw = body as Record<string, unknown>
  const res = raw.res
  const nested = res != null && typeof res === 'object' ? (res as Record<string, unknown>).code : undefined
  const value = nested ?? (typeof raw.code === 'number' ? raw.code : -1)
  return typeof value === 'number' ? value : -1
}

/**
 * 从响应体中提取 config：兼容 `{ res: { config } }` 与平铺 `{ config }`。
 * 优先平铺 `config`，缺失时回退到 `res.config`，与 App 的 probeAndFetchConfig 一致。
 */
export function extractConfig(body: unknown): unknown {
  if (body == null || typeof body !== 'object') return null
  const raw = body as Record<string, unknown>
  const flat = raw.config
  if (flat != null) return flat
  const res = raw.res
  if (res != null && typeof res === 'object') {
    const nested = (res as Record<string, unknown>).config
    if (nested != null) return nested
  }
  return null
}

/**
 * 默认可用性校验，与 SuperIM App 的 `probeAndFetchConfig` 保持一致：
 * HTTP 200 且 `code === 0` 且 `config` 为对象。
 */
export function defaultValidate(context: ValidateContext): boolean {
  if (context.status !== 200) return false
  const code = extractCode(context.body)
  const config = context.config
  return code === 0 && config != null && typeof config === 'object'
}
