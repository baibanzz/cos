import { describe, expect, it } from 'vitest'
import { decryptDomainList, stripCipherWhitespace } from '../src/decrypt'
import { DecryptError } from '../src/errors'
import { opensslEncrypt, pemWrap } from './helpers/openssl'

const PASSWORD = 'superim'

describe('decryptDomainList', () => {
  it('解密 OpenSSL 加盐 AES 密文并保留域名顺序', () => {
    const domains = ['https://a.example.com', 'https://b.example.com']
    const cipher = opensslEncrypt(JSON.stringify(domains), PASSWORD)
    expect(decryptDomainList(pemWrap(cipher), PASSWORD)).toEqual(domains)
  })

  it('去掉密文中的全部空白字符', () => {
    const cipher = pemWrap(opensslEncrypt('["https://a.example.com"]', PASSWORD), 20)
    expect(stripCipherWhitespace(cipher)).not.toMatch(/\s/)
  })

  it('去重并过滤空域名与非字符串', () => {
    const plain = JSON.stringify(['https://a.example.com', 'https://a.example.com', '', 1])
    const cipher = opensslEncrypt(plain, PASSWORD)
    expect(decryptDomainList(cipher, PASSWORD)).toEqual(['https://a.example.com'])
  })

  it('密码错误时抛 DecryptError', () => {
    const cipher = opensslEncrypt('["https://a.example.com"]', PASSWORD)
    expect(() => decryptDomainList(cipher, 'wrong-password')).toThrow(DecryptError)
  })

  it('密文为空时抛 DecryptError', () => {
    expect(() => decryptDomainList(' \n\t ', PASSWORD)).toThrow(DecryptError)
  })

  it('解密后不是 JSON 数组时抛 DecryptError', () => {
    const cipher = opensslEncrypt('{"a":1}', PASSWORD)
    expect(() => decryptDomainList(cipher, PASSWORD)).toThrow(DecryptError)
  })
})
