import { decryptDomainList } from './decrypt'
import { downloadCipher } from './download'
import { AbortError, DecryptError, errorMessage, RequestError } from './errors'
import { raceDomains, type ProbeSettings } from './probe'
import { defaultValidate } from './validate'
import type {
  CandidateResult,
  SourceFailureReason,
  SourceResult,
  TestCosOptions,
  TestCosResult,
  Validator,
} from './types'

export { AbortError, DecryptError, RequestError } from './errors'
export { decryptDomainList, stripCipherWhitespace } from './decrypt'
export { defaultValidate, extractCode, extractConfig } from './validate'
export { joinUrl } from './probe'
export type {
  CandidateFailureReason,
  CandidateResult,
  FetchLike,
  FetchResponseLike,
  RequestFailureReason,
  SourceFailureReason,
  SourceResult,
  TestCosOptions,
  TestCosResult,
  ValidateContext,
  Validator,
} from './types'

const DEFAULT_PROBE_PATH = '/api/system/global-config'
const DEFAULT_TIMEOUT = 4000
const DEFAULT_DOWNLOAD_TIMEOUT = 10000

interface TestRun {
  baseUrl: string | null
  latency: number | null
  config: unknown
  sources: SourceResult[]
  candidateGroups: Array<Promise<CandidateResult[]>>
}

/**
 * 下载、解密并测试 COS 上的网关配置，返回最快可用的 API 地址。
 *
 * - 多个 COS 源按传入顺序尝试：一个源解出的全部域名都不可用时才进入下一个源。
 * - 同一源的域名全部并发探测，第一个通过校验的立即返回，其余请求被 abort。
 * - 全部失败返回 null；仅参数非法或外部取消时抛错。
 *
 * @param urls 一个或多个 COS 密文地址
 * @param password 解密密码
 * @param validatorOrOptions 自定义校验函数，或选项对象
 * @param options 选项对象（当第三参为校验函数时使用）
 */
export async function testCos(
  urls: string | readonly string[],
  password: string,
  validatorOrOptions?: Validator | TestCosOptions,
  options?: TestCosOptions,
): Promise<string | null> {
  const run = await runTest(urls, password, validatorOrOptions, options)
  return run.baseUrl
}

/**
 * 与 `testCos` 相同，但返回完整结果：各 COS 源状态、每个候选域名的耗时与失败原因。
 * 会等待所有已发起的探测结束（其余请求已被 abort，通常很快）。
 */
export async function testCosDetailed(
  urls: string | readonly string[],
  password: string,
  validatorOrOptions?: Validator | TestCosOptions,
  options?: TestCosOptions,
): Promise<TestCosResult> {
  const run = await runTest(urls, password, validatorOrOptions, options)
  const candidates = (await Promise.all(run.candidateGroups)).flat()
  return {
    baseUrl: run.baseUrl,
    latency: run.latency,
    config: run.config,
    sources: run.sources,
    candidates,
  }
}

/** `testCos` 的小写别名。 */
export const testcos = testCos

async function runTest(
  urls: string | readonly string[],
  password: string,
  validatorOrOptions?: Validator | TestCosOptions,
  options?: TestCosOptions,
): Promise<TestRun> {
  const sourceUrls = normalizeUrls(urls)
  if (sourceUrls.length === 0) {
    throw new TypeError('urls must contain at least one non-empty URL')
  }
  if (typeof password !== 'string' || password === '') {
    throw new TypeError('password must be a non-empty string')
  }

  const resolved = resolveOptions(validatorOrOptions, options)
  const timeout = resolveDuration(resolved.timeout, DEFAULT_TIMEOUT, 'timeout')
  const downloadTimeout = resolveDuration(resolved.downloadTimeout, DEFAULT_DOWNLOAD_TIMEOUT, 'downloadTimeout')
  const probePath = resolved.probePath ?? DEFAULT_PROBE_PATH
  if (typeof probePath !== 'string' || probePath.trim() === '') {
    throw new TypeError('probePath must be a non-empty string')
  }

  const fetchImpl = resolved.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined)
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetch is not available in this environment; pass a custom fetch via options')
  }
  const validate = resolved.validate ?? defaultValidate
  if (typeof validate !== 'function') {
    throw new TypeError('validate must be a function')
  }
  const abortOthers = resolved.abortOthers !== false

  const sources: SourceResult[] = []
  const candidateGroups: Array<Promise<CandidateResult[]>> = []
  const probeSettings: ProbeSettings = {
    timeout,
    probePath: probePath.trim(),
    headers: resolved.headers,
    fetch: fetchImpl,
    validate,
  }

  for (const url of sourceUrls) {
    throwIfAborted(resolved.signal)
    const startedAt = Date.now()

    let downloaded: Awaited<ReturnType<typeof downloadCipher>>
    try {
      downloaded = await downloadCipher(url, {
        timeout: downloadTimeout,
        headers: resolved.headers,
        fetch: fetchImpl,
        signal: resolved.signal,
      })
    } catch (error) {
      throwIfAborted(resolved.signal)
      const reason: SourceFailureReason = error instanceof RequestError ? error.reason : 'network'
      sources.push({
        url,
        ok: false,
        reason,
        domains: [],
        latency: Date.now() - startedAt,
        error: errorMessage(error),
      })
      continue
    }

    let domains: string[]
    try {
      domains = decryptDomainList(downloaded.cipher, password)
    } catch (error) {
      const reason: SourceFailureReason = error instanceof DecryptError ? error.kind : 'decrypt'
      sources.push({
        url,
        ok: false,
        reason,
        domains: [],
        latency: downloaded.latency,
        error: errorMessage(error),
      })
      continue
    }

    sources.push({ url, ok: true, domains, latency: downloaded.latency })
    throwIfAborted(resolved.signal)

    const race = await raceDomains(domains, { ...probeSettings, signal: resolved.signal }, abortOthers)
    candidateGroups.push(race.attempts)
    throwIfAborted(resolved.signal)

    if (race.winner) {
      return {
        baseUrl: race.winner.baseUrl,
        latency: race.winner.latency,
        config: race.winner.config ?? null,
        sources,
        candidateGroups,
      }
    }
  }

  return { baseUrl: null, latency: null, config: null, sources, candidateGroups }
}

function normalizeUrls(input: string | readonly string[]): string[] {
  const list: readonly unknown[] =
    typeof input === 'string' ? [input] : Array.isArray(input) ? (input as readonly unknown[]) : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (typeof item !== 'string') continue
    const url = item.trim()
    if (url === '' || seen.has(url)) continue
    seen.add(url)
    out.push(url)
  }
  return out
}

function resolveOptions(
  validatorOrOptions?: Validator | TestCosOptions,
  extraOptions?: TestCosOptions,
): TestCosOptions {
  const options: TestCosOptions = {}
  if (validatorOrOptions != null) {
    if (typeof validatorOrOptions === 'function') {
      options.validate = validatorOrOptions
    } else if (typeof validatorOrOptions === 'object') {
      Object.assign(options, validatorOrOptions)
    } else {
      throw new TypeError('third argument must be a validator function or an options object')
    }
  }
  if (extraOptions != null) {
    if (typeof extraOptions !== 'object') {
      throw new TypeError('fourth argument must be an options object')
    }
    Object.assign(options, extraOptions)
  }
  return options
}

function resolveDuration(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive number`)
  }
  return value
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AbortError()
}
