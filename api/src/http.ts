// Environment, responses, cookies and CORS for the API.

export interface Env {
  /** Where "Write to us" messages go. Defaults to support@25four.com. */
  CONTACT_TO?: string
  DB: D1Database
  SITE_ORIGIN: string
  API_ORIGIN: string
  GOOGLE_CLIENT_ID: string
  MAIL_FROM: string
  // Secrets
  GOOGLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  /** Resend key with full access, for the newsletter subscriber list. */
  RESEND_MARKETING_KEY?: string
  /** Resend segment that newsletters go to (not secret). */
  RESEND_SEGMENT_ID?: string
  /** Where replies to automatic emails go, e.g. support@25four.com. */
  MAIL_REPLY_TO?: string
  /** Cloudflare account ID and a read-only analytics token, for the daily usage check. */
  CF_ACCOUNT_ID?: string
  CF_ANALYTICS_TOKEN?: string
  DATA_KEY: string
  INDEX_KEY: string
  /** Razorpay: the key ID is public (it goes to the browser); the other two are secrets. */
  RAZORPAY_KEY_ID?: string
  RAZORPAY_KEY_SECRET?: string
  RAZORPAY_WEBHOOK_SECRET?: string
  /** Local development only: a mock Razorpay API to call instead of the real one. */
  RAZORPAY_API?: string
  /** Comma-separated emails allowed into the admin page (signed in as usual). */
  ADMIN_EMAILS?: string
  /** Inventory: the Google Sheet's ID (not secret) and the service account's JSON key (secret). */
  INVENTORY_SHEET_ID?: string
  GOOGLE_SA_JSON?: string
  /** Shadowfax: API base URL (staging or production), our service tier, and two secrets: the API token and the token Shadowfax sends with status updates. */
  SHADOWFAX_API?: string
  SHADOWFAX_SERVICE?: string
  SHADOWFAX_TOKEN?: string
  SHADOWFAX_WEBHOOK_TOKEN?: string
  SHADOWFAX_PICKUP_PINCODE?: string
  SHADOWFAX_PICKUP_CITY?: string
  SHADOWFAX_PICKUP_STATE?: string
  SHADOWFAX_RETURN_PINCODE?: string
  SHADOWFAX_RETURN_CITY?: string
  SHADOWFAX_RETURN_STATE?: string
  /** "staging" on the test copy (api-staging.25four.com): marks its emails. */
  SITE_ENV?: string
  /** Local development only: a mock Google API to call instead of the real one. */
  GOOGLE_API?: string
  /** "1" only in local development: allows http origins and prints sign-in codes. */
  DEV_MODE?: string
}

export const SESSION_COOKIE = '__Host-25four_session'
export const OAUTH_COOKIE = '__Host-25four_oauth'

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message?: string) {
    super(message ?? code)
    this.status = status
    this.code = code
  }
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(body), { ...init, headers })
}

export function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 302, headers })
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return null
}

/**
 * Host-only, HttpOnly, Secure cookie. The `__Host-` prefix makes browsers
 * refuse it unless it is Secure, has Path=/ and no Domain, so no other
 * subdomain can set or overwrite it.
 */
export function cookie(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`
}

export function clearCookie(name: string): string {
  return cookie(name, '', 0)
}

export function corsHeaders(env: Env, request: Request): Headers {
  const headers = new Headers()
  const origin = request.headers.get('Origin')
  if (origin && origin === env.SITE_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Credentials', 'true')
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Content-Type')
    headers.set('Access-Control-Max-Age', '600')
    headers.set('Vary', 'Origin')
  }
  return headers
}

/**
 * State-changing requests must come from our own site and carry JSON.
 * Together with SameSite cookies this blocks cross-site request forgery:
 * a plain HTML form on another site cannot send application/json.
 */
export function assertSameSitePost(env: Env, request: Request): void {
  const origin = request.headers.get('Origin')
  if (origin !== env.SITE_ORIGIN) throw new HttpError(403, 'bad_origin')
  const type = request.headers.get('Content-Type') ?? ''
  if (!type.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'json_required')
}

export async function readJson<T>(request: Request): Promise<T> {
  const text = await request.text()
  if (text.length > 4096) throw new HttpError(413, 'too_large')
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(400, 'bad_json')
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'unknown'
}

export function now(): number {
  return Math.floor(Date.now() / 1000)
}

/** True when the email may use the admin pages (ADMIN_EMAILS, comma-separated). */
export function isAdmin(env: Env, email: string): boolean {
  return (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase())
}
