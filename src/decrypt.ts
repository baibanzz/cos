import CryptoJS from 'crypto-js'
import { DecryptError } from './errors'

/**
 * 去掉密文中的全部空白字符。
 * COS 上的文件常按 PEM 风格每 64 字符换行，base64 解码前必须清理。
 */
export function stripCipherWhitespace(cipherText: string): string {
  return cipherText.replace(/\s+/g, '')
}

/**
 * 解密域名配置并返回去重后的域名列表。
 *
 * 密文与 SuperIM App 的格式一致：OpenSSL 加盐 AES（`Salted__` 前缀），
 * 等价于 `openssl enc -aes-256-cbc -salt -a -pass pass:<password>`。
 * 解密后为 JSON 字符串数组。
 */
export function decryptDomainList(cipherText: string, password: string): string[] {
  const cipher = stripCipherWhitespace(cipherText)
  if (cipher === '') {
    throw new DecryptError('decrypt', 'ciphertext is empty')
  }

  let decrypted = ''
  try {
    decrypted = CryptoJS.AES.decrypt(cipher, password).toString(CryptoJS.enc.Utf8)
  } catch (error) {
    throw new DecryptError('decrypt', `AES decrypt failed: ${String(error)}`)
  }
  if (decrypted === '') {
    throw new DecryptError('decrypt', 'decryption produced no output (wrong password or unsupported format)')
  }

  const trimmed = decrypted.trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new DecryptError('parse', 'decrypted payload is not valid JSON')
  }
  if (!Array.isArray(parsed)) {
    throw new DecryptError('parse', 'decrypted payload is not a JSON array')
  }

  const domains = dedupe(
    parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item !== ''),
  )
  if (domains.length === 0) {
    throw new DecryptError('parse', 'decrypted payload contains no domains')
  }
  return domains
}

function dedupe(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    if (seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}
