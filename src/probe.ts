import { errorMessage, RequestError } from './errors'
import { requestText } from './request'
import type { CandidateResult, FetchLike, ValidateContext, Validator } from './types'
import { extractConfig } from './validate'

export interface ProbeSettings {
  timeout: number
  probePath: string
  headers?: Record<string, string>
  fetch: FetchLike
  validate: Validator
  signal?: AbortSignal
}

export interface DomainRace {
  /** 最快通过校验的域名；全部失败为 null。 */
  winner: CandidateResult | null
  /** 全部候选的探测结果（按传入顺序）。 */
  attempts: Promise<CandidateResult[]>
}

/** 拼接网关地址与探测路径，并去掉 base 末尾的斜杠。 */
export function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '')
  const suffix = path.startsWith('/') ? path : `/${path}`
  return base + suffix
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

async function probeDomain(baseUrl: string, settings: ProbeSettings): Promise<CandidateResult> {
  const startedAt = Date.now()
  try {
    const response = await requestText(joinUrl(baseUrl, settings.probePath), settings)
    const body = parseJson(response.body)
    const config = extractConfig(body)
    const context: ValidateContext = {
      baseUrl,
      status: response.status,
      body,
      config,
      latency: response.latency,
    }

    let ok = false
    try {
      ok = await settings.validate(context)
    } catch (error) {
      return {
        baseUrl,
        ok: false,
        reason: 'rejected',
        status: response.status,
        latency: response.latency,
        error: errorMessage(error),
      }
    }

    if (!ok) {
      return {
        baseUrl,
        ok: false,
        reason: 'invalid',
        status: response.status,
        latency: response.latency,
        config,
      }
    }
    return {
      baseUrl,
      ok: true,
      status: response.status,
      latency: response.latency,
      config,
    }
  } catch (error) {
    const latency = Date.now() - startedAt
    if (error instanceof RequestError) {
      return { baseUrl, ok: false, reason: error.reason, latency, error: error.message }
    }
    return { baseUrl, ok: false, reason: 'network', latency, error: errorMessage(error) }
  }
}

/**
 * 并发探测一组域名，返回最先通过校验的那个。
 *
 * `winner` 在主流程中等待；`attempts` 供 detailed 结果收集完整数据，
 * 主接口 `testCos` 不需要等待它。
 */
export async function raceDomains(
  domains: string[],
  settings: ProbeSettings,
  abortOthers: boolean,
): Promise<DomainRace> {
  const controller = new AbortController()
  const localSettings: ProbeSettings = { ...settings, signal: controller.signal }

  const onAbort = (): void => controller.abort()
  if (settings.signal) {
    if (settings.signal.aborted) controller.abort()
    else settings.signal.addEventListener('abort', onAbort, { once: true })
  }

  let settled = false
  let resolveWinner!: (value: CandidateResult | null) => void
  const winnerPromise = new Promise<CandidateResult | null>((resolve) => {
    resolveWinner = resolve
  })

  const attempts = domains.map(async (baseUrl) => {
    const attempt = await probeDomain(baseUrl, localSettings)
    if (!settled && attempt.ok) {
      settled = true
      resolveWinner(attempt)
      if (abortOthers) controller.abort()
    }
    return attempt
  })
  const all = Promise.all(attempts)

  // 第一个成功即返回；全部失败时 all 会先完成，winner 为 null
  const winner = await Promise.race([winnerPromise, all.then(() => null)])

  void all.finally(() => {
    settings.signal?.removeEventListener('abort', onAbort)
  })

  return { winner, attempts: all }
}
