import { RequestError } from './errors'
import { requestText } from './request'
import type { FetchLike } from './types'

export interface DownloadSettings {
  timeout: number
  headers?: Record<string, string>
  fetch: FetchLike
  signal?: AbortSignal
}

export interface DownloadedCipher {
  url: string
  cipher: string
  latency: number
}

/**
 * 下载单个 COS 加密文件。
 *
 * 失败语义与 App 一致：5xx 视为网络层不可用；4xx / 空内容视为配置不可用。
 */
export async function downloadCipher(url: string, settings: DownloadSettings): Promise<DownloadedCipher> {
  const response = await requestText(url, settings)
  if (response.status >= 500) {
    throw new RequestError('network', `HTTP ${response.status} from ${url}`, response.status)
  }
  if (response.status !== 200) {
    throw new RequestError('http', `HTTP ${response.status} from ${url}`, response.status)
  }
  if (response.body.trim() === '') {
    throw new RequestError('http', `empty response body from ${url}`, response.status)
  }
  return { url, cipher: response.body, latency: response.latency }
}
