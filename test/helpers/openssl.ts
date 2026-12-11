import { createCipheriv, createHash, randomBytes } from 'node:crypto'

/**
 * OpenSSL EVP_BytesToKey（MD5）：
 * D_i = MD5(D_{i-1} || password || salt)，D_0 为空。
 */
export function evpBytesToKey(password: string, salt: Buffer, keyLength: number): Buffer {
  const passwordBytes = Buffer.from(password, 'utf8')
  const chunks: Buffer[] = []
  let previous = Buffer.alloc(0)
  let total = 0
  while (total < keyLength) {
    previous = createHash('md5').update(Buffer.concat([previous, passwordBytes, salt])).digest()
    chunks.push(previous)
    total += previous.length
  }
  return Buffer.concat(chunks).subarray(0, keyLength)
}

/**
 * 生成与 `openssl enc -aes-256-cbc -salt -a -pass pass:<password>` 一致的密文。
 * 输出 base64，含 `Salted__` 前缀。
 */
export function opensslEncrypt(plainText: string, password: string): string {
  const salt = randomBytes(8)
  const keyAndIv = evpBytesToKey(password, salt, 48)
  const cipher = createCipheriv('aes-256-cbc', keyAndIv.subarray(0, 32), keyAndIv.subarray(32, 48))
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
  return Buffer.concat([Buffer.from('Salted__'), salt, encrypted]).toString('base64')
}

/** 按固定宽度换行，模拟 COS 上的 PEM 式文件。 */
export function pemWrap(base64: string, width = 64): string {
  const lines = base64.match(new RegExp(`.{1,${width}}`, 'g')) ?? []
  return lines.join('\n')
}
