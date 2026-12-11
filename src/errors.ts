import type { RequestFailureReason } from './types'

/** 网络请求失败（下载或探测）。 */
export class RequestError extends Error {
  constructor(
    readonly reason: RequestFailureReason,
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'RequestError'
  }
}

/** 密文解密或解密后内容解析失败。 */
export class DecryptError extends Error {
  constructor(
    readonly kind: 'decrypt' | 'parse',
    message: string,
  ) {
    super(message)
    this.name = 'DecryptError'
  }
}

/** 调用方通过 `options.signal` 取消。 */
export class AbortError extends Error {
  constructor(message = 'aborted by caller') {
    super(message)
    this.name = 'AbortError'
  }
}

/** 提取任意错误消息。 */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return String(error)
}
