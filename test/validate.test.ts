import { describe, expect, it } from 'vitest'
import { defaultValidate, extractCode, extractConfig } from '../src/validate'
import type { ValidateContext } from '../src/types'

function context(body: unknown, status = 200): ValidateContext {
  return { baseUrl: 'https://gw.example.com', status, body, config: extractConfig(body), latency: 1 }
}

describe('defaultValidate', () => {
  it('接受平铺 code/config', () => {
    expect(defaultValidate(context({ code: 0, config: {} }))).toBe(true)
  })

  it('接受 res 包装', () => {
    expect(defaultValidate(context({ res: { code: 0, config: {} } }))).toBe(true)
  })

  it('拒绝非 200', () => {
    expect(defaultValidate(context({ code: 0, config: {} }, 500))).toBe(false)
  })

  it('拒绝 code 非 0', () => {
    expect(defaultValidate(context({ code: 1, config: {} }))).toBe(false)
  })

  it('拒绝缺少 config', () => {
    expect(defaultValidate(context({ code: 0 }))).toBe(false)
  })

  it('拒绝非 JSON 响应', () => {
    expect(defaultValidate(context(undefined))).toBe(false)
  })
})

describe('extractCode / extractConfig', () => {
  it('优先 res.code，缺失时回退平铺 code', () => {
    expect(extractCode({ res: { code: 0 }, code: 9 })).toBe(0)
    expect(extractCode({ res: {}, code: 9 })).toBe(9)
    expect(extractCode({ res: {} })).toBe(-1)
  })

  it('优先平铺 config，缺失时回退 res.config', () => {
    expect(extractConfig({ config: { a: 1 }, res: { config: { a: 2 } } })).toEqual({ a: 1 })
    expect(extractConfig({ res: { config: { a: 2 } } })).toEqual({ a: 2 })
    expect(extractConfig({})).toBeNull()
  })
})
