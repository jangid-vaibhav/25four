// Small Web Crypto helpers: random tokens, hashes, keyed hashes and
// field-level encryption for personal data stored in D1.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function fromBase64(value: string): Uint8Array {
  return fromBase64Url(value.trim())
}

/** Random URL-safe token with `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** Uniform random 6-digit code, without modulo bias. */
export function randomCode(): string {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return String(buf[0] % 1_000_000).padStart(6, '0')
}

export async function sha256(value: string): Promise<string> {
  return toBase64Url(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
}

/** HMAC-SHA256 of `message` with `secret`, as lowercase hex (the form Razorpay signs with). */
export async function hmacHex(secret: string, message: string | ArrayBuffer): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const data = typeof message === 'string' ? encoder.encode(message) : message
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data))
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i]
  return diff === 0
}

export interface Keys {
  /** Keyed hash for lookups (blind index), so plain emails are never stored. */
  index(value: string): Promise<string>
  encrypt(value: string): Promise<string>
  decrypt(value: string): Promise<string>
}

const keyCache = new Map<string, Promise<Keys>>()

/** Imports the two secrets once per isolate. Both are base64 32-byte keys. */
export function loadKeys(dataKey: string, indexKey: string): Promise<Keys> {
  const cacheKey = `${dataKey}:${indexKey}`
  let keys = keyCache.get(cacheKey)
  if (!keys) {
    keys = buildKeys(dataKey, indexKey)
    keyCache.set(cacheKey, keys)
  }
  return keys
}

async function buildKeys(dataKey: string, indexKey: string): Promise<Keys> {
  const rawData = fromBase64(dataKey)
  const rawIndex = fromBase64(indexKey)
  if (rawData.length !== 32 || rawIndex.length !== 32) {
    throw new Error('DATA_KEY and INDEX_KEY must each be 32 random bytes, base64-encoded')
  }
  const aes = await crypto.subtle.importKey('raw', rawData, 'AES-GCM', false, ['encrypt', 'decrypt'])
  const hmac = await crypto.subtle.importKey('raw', rawIndex, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])

  return {
    async index(value) {
      return toBase64Url(await crypto.subtle.sign('HMAC', hmac, encoder.encode(value)))
    },
    async encrypt(value) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, encoder.encode(value)))
      const out = new Uint8Array(iv.length + sealed.length)
      out.set(iv)
      out.set(sealed, iv.length)
      return `v1.${toBase64Url(out)}`
    },
    async decrypt(value) {
      const [version, payload] = value.split('.')
      if (version !== 'v1' || !payload) throw new Error('Unknown encrypted value format')
      const bytes = fromBase64Url(payload)
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, aes, bytes.slice(12))
      return decoder.decode(plain)
    },
  }
}
