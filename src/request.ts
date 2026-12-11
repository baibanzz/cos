import { errorMessage, RequestError } from './errors'
import type { FetchLike } from './types'

export interface RequestSettings {
  timeout: number
  headers?: Record<string, string>
  fetch: FetchLike
  signal?: AbortSignal
}

export interface TextResponse {
  status: number
  body: string
  latency: number
}

/**
 * GET 一个文本资源，带超时与外部取消。
 *
 * 超时用两层：AbortController 尽量掐断底层请求；同时用 Promise.race 兜底，
 * 即使自定义 fetch 忽略 signal，也一定会返回。
 */
export async function requestText(url: string, settings: RequestSettings): Promise<TextResponse> {
  if (settings.signal?.aborted) {
    throw new RequestError('aborted', 'aborted by caller')
  }

  const startedAt = Date.now()
  const controller = new AbortController()
  const onAbort = (): void => controller.abort()
  settings.signal?.addEventListener('abort', onAbort, { once: true })

  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
      reject(new RequestError('timeout', `request timed out after ${settings.timeout}ms`))
    }, settings.timeout)
  })
  // Node 下不要让等待中的超时定时器拖住进程退出
  const unref = (timer as unknown as { unref?: () => void } | undefined)?.unref
  if (typeof unref === 'function') unref.call(timer)

  try {
    const response = await Promise.race([
      settings.fetch(url, {
        method: 'GET',
        headers: settings.headers,
        signal: controller.signal,
      }),
      timeout,
    ])
    const body = await Promise.race([response.text(), timeout])
    return { status: response.status, body, latency: Date.now() - startedAt }
  } catch (error) {
    if (settings.signal?.aborted) throw new RequestError('aborted', 'aborted by caller')
    if (timedOut) throw new RequestError('timeout', `request timed out after ${settings.timeout}ms`)
    if (error instanceof RequestError) throw error
    throw new RequestError('network', errorMessage(error))
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    settings.signal?.removeEventListener('abort', onAbort)
  }
}
