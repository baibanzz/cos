import { describe, expect, it } from 'vitest'
import { AbortError, testCos, testCosDetailed } from '../src/index'
import type { FetchLike, FetchResponseLike } from '../src/types'
import { opensslEncrypt, pemWrap } from './helpers/openssl'

const PASSWORD = 'superim'
const COS_A = 'https://cos.example.com/a'
const COS_B = 'https://cos.example.com/b'

function jsonResponse(body: unknown, status = 200): FetchResponseLike {
  return { status, text: async () => JSON.stringify(body) }
}

function textResponse(body: string, status = 200): FetchResponseLike {
  return { status, text: async () => body }
}

function cipherText(domains: string[], password = PASSWORD): string {
  return pemWrap(opensslEncrypt(JSON.stringify(domains), password))
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type Route = (url: string, init: { signal?: AbortSignal }) => FetchResponseLike | Promise<FetchResponseLike>

/** 按 URL 前缀路由的 fetch mock；长前缀优先，避免域名前缀互相误匹配。 */
function routeFetch(routes: Record<string, Route>): FetchLike {
  const entries = Object.entries(routes).sort((a, b) => b[0].length - a[0].length)
  return async (url, init) => {
    const hit = entries.find(([key]) => url === key || url.startsWith(`${key}/`))
    if (!hit) throw new Error(`unexpected url: ${url}`)
    return hit[1](url, { signal: init?.signal })
  }
}

describe('testCos', () => {
  it('返回同一源中最快通过校验的域名', async () => {
    const slow = 'https://slow.gw.example.com'
    const fast = 'https://fast.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([slow, fast])),
      [slow]: async () => {
        await delay(100)
        return jsonResponse({ code: 0, config: { name: 'slow' } })
      },
      [fast]: () => jsonResponse({ code: 0, config: { name: 'fast' } }),
    })

    const base = await testCos([COS_A, COS_B], PASSWORD, { fetch: fetchImpl })
    expect(base).toBe(fast)
  })

  it('某个域名成功后 abort 其余探测', async () => {
    const slow = 'https://slow2.gw.example.com'
    const fast = 'https://fast2.gw.example.com'
    let slowSignal: AbortSignal | undefined
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([slow, fast])),
      [slow]: async (_url, init) => {
        slowSignal = init.signal
        await delay(200)
        return jsonResponse({ code: 0, config: {} })
      },
      [fast]: () => jsonResponse({ code: 0, config: {} }),
    })

    expect(await testCos([COS_A], PASSWORD, { fetch: fetchImpl })).toBe(fast)
    expect(slowSignal?.aborted).toBe(true)
  })

  it('第一个源返回 5xx 时继续下一个源', async () => {
    const gateway = 'https://b.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse('boom', 500),
      [COS_B]: () => textResponse(cipherText([gateway])),
      [gateway]: () => jsonResponse({ code: 0, config: { ok: true } }),
    })

    const result = await testCosDetailed([COS_A, COS_B], PASSWORD, { fetch: fetchImpl })
    expect(result.baseUrl).toBe(gateway)
    expect(result.sources.map((source) => source.reason)).toEqual(['network', undefined])
    expect(result.sources[0]?.ok).toBe(false)
    expect(result.sources[1]?.ok).toBe(true)
  })

  it('解密失败时继续下一个源', async () => {
    const gateway = 'https://ok.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([gateway], 'another-password')),
      [COS_B]: () => textResponse(cipherText([gateway])),
      [gateway]: () => jsonResponse({ code: 0, config: {} }),
    })

    const result = await testCosDetailed([COS_A, COS_B], PASSWORD, { fetch: fetchImpl })
    expect(result.baseUrl).toBe(gateway)
    expect(['decrypt', 'parse']).toContain(result.sources[0]?.reason)
    expect(result.sources[0]?.ok).toBe(false)
  })

  it('默认校验要求 code === 0 且 config 存在，自定义校验可覆盖', async () => {
    const bad = 'https://bad.gw.example.com'
    const good = 'https://good.gw.example.com'
    const defaultFetch = routeFetch({
      [COS_A]: () => textResponse(cipherText([bad, good])),
      [bad]: () => jsonResponse({ code: 500, config: {} }),
      [good]: () => jsonResponse({ code: 0, config: { ok: true } }),
    })
    expect(await testCos([COS_A], PASSWORD, { fetch: defaultFetch })).toBe(good)

    const customFetch = routeFetch({
      [COS_A]: () => textResponse(cipherText([bad, good])),
      [bad]: () => jsonResponse({ code: 500 }),
      [good]: () => jsonResponse({ code: 0, config: { ok: true } }),
    })
    const validator = (context: { status: number }): boolean => context.status === 200
    expect(await testCos([COS_A], PASSWORD, validator, { fetch: customFetch })).toBe(bad)
  })

  it('探测超时后继续下一个源', async () => {
    const slow = 'https://timeout.gw.example.com'
    const fast = 'https://after-timeout.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([slow])),
      [slow]: (_url, init) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
      [COS_B]: () => textResponse(cipherText([fast])),
      [fast]: () => jsonResponse({ code: 0, config: {} }),
    })

    const result = await testCosDetailed([COS_A, COS_B], PASSWORD, { fetch: fetchImpl, timeout: 30 })
    expect(result.baseUrl).toBe(fast)
    expect(result.candidates[0]?.reason).toBe('timeout')
  })

  it('全部失败返回 null 并记录每个候选的原因', async () => {
    const d1 = 'https://d1.gw.example.com'
    const d2 = 'https://d2.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([d1, d2])),
      [d1]: () => jsonResponse({}, 502),
      [d2]: () => jsonResponse({ code: 1 }, 200),
    })

    const result = await testCosDetailed([COS_A], PASSWORD, { fetch: fetchImpl })
    expect(result.baseUrl).toBeNull()
    expect(result.latency).toBeNull()
    expect(result.candidates).toHaveLength(2)
    expect(result.candidates.every((candidate) => !candidate.ok)).toBe(true)
    expect(result.candidates.every((candidate) => candidate.reason === 'invalid')).toBe(true)
  })

  it('外部 signal 取消时抛 AbortError', async () => {
    const controller = new AbortController()
    const fetchImpl = routeFetch({
      [COS_A]: (_url, init) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
    })

    const pending = testCos([COS_A], PASSWORD, { fetch: fetchImpl, signal: controller.signal })
    setTimeout(() => controller.abort(), 10)
    await expect(pending).rejects.toBeInstanceOf(AbortError)
  })

  it('参数非法时抛 TypeError', async () => {
    await expect(testCos([], PASSWORD)).rejects.toBeInstanceOf(TypeError)
    await expect(testCos([COS_A], '')).rejects.toBeInstanceOf(TypeError)
  })

  it('支持自定义 probePath', async () => {
    const gateway = 'https://path.gw.example.com'
    const fetchImpl = routeFetch({
      [COS_A]: () => textResponse(cipherText([gateway])),
      [gateway]: () => jsonResponse({ code: 0, config: {} }),
    })

    expect(await testCos([COS_A], PASSWORD, { fetch: fetchImpl, probePath: '/health' })).toBe(gateway)
  })
})
