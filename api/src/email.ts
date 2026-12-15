// Passwordless sign-in: a 6-digit code sent by email, valid for 10 minutes,
// with at most 5 guesses per code and 3 codes per address per 15 minutes.

import { randomCode, safeEqual } from './crypto'
import { HttpError, assertSameSitePost, clientIp, isAdmin, json, now, readJson, type Env } from './http'
import { sendEmail, signInCodeEmail, welcomeIfNew } from './mail'
import { applySignInChoice } from './marketing'
import { createSession, keys, normaliseEmail, rateLimit, upsertUserByEmail } from './store'

const CODE_SECONDS = 10 * 60
const MAX_ATTEMPTS = 5
const SEND_WINDOW_SECONDS = 15 * 60
const MAX_SENDS_PER_WINDOW = 3

interface CodeRow {
  code_hash: string
  expires_at: number
  attempts: number
  sends: number
  window_start: number
}

export async function startEmailSignIn(env: Env, request: Request): Promise<Response> {
  assertSameSitePost(env, request)
  const body = await readJson<{ email?: unknown }>(request)
  const email = normaliseEmail(body.email)
  const k = await keys(env)
  await rateLimit(env, `ip-send:${await k.index(clientIp(request))}`, 10, 3600)

  const emailIdx = await k.index(`email:${email}`)
  const t = now()
  const existing = await env.DB.prepare('SELECT sends, window_start FROM login_codes WHERE email_idx = ?')
    .bind(emailIdx).first<Pick<CodeRow, 'sends' | 'window_start'>>()
  const inWindow = existing && existing.window_start > t - SEND_WINDOW_SECONDS
  if (inWindow && existing.sends >= MAX_SENDS_PER_WINDOW) throw new HttpError(429, 'too_many_codes')

  const code = randomCode()
  const codeHash = await k.index(`code:${emailIdx}:${code}`)
  await env.DB.prepare(
    `INSERT INTO login_codes (email_idx, code_hash, expires_at, attempts, sends, window_start)
     VALUES (?1, ?2, ?3, 0, 1, ?4)
     ON CONFLICT(email_idx) DO UPDATE SET code_hash = ?2, expires_at = ?3, attempts = 0,
       sends = ?5, window_start = ?6`,
  ).bind(emailIdx, codeHash, t + CODE_SECONDS, t, inWindow ? existing.sends + 1 : 1, inWindow ? existing.window_start : t).run()

  await sendEmail(env, email, signInCodeEmail(env, code))
  // Same answer whether or not an account exists, so addresses can't be probed.
  return json({ ok: true, expiresInSeconds: CODE_SECONDS })
}

export async function verifyEmailSignIn(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  assertSameSitePost(env, request)
  const body = await readJson<{ email?: unknown; code?: unknown; news?: unknown }>(request)
  const email = normaliseEmail(body.email)
  const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : ''
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_code')

  const k = await keys(env)
  await rateLimit(env, `ip-verify:${await k.index(clientIp(request))}`, 30, 3600)

  const emailIdx = await k.index(`email:${email}`)
  const row = await env.DB.prepare('SELECT code_hash, expires_at, attempts FROM login_codes WHERE email_idx = ?')
    .bind(emailIdx).first<Pick<CodeRow, 'code_hash' | 'expires_at' | 'attempts'>>()
  if (!row || row.expires_at <= now()) throw new HttpError(400, 'code_expired')
  if (row.attempts >= MAX_ATTEMPTS) {
    await env.DB.prepare('DELETE FROM login_codes WHERE email_idx = ?').bind(emailIdx).run()
    throw new HttpError(429, 'too_many_attempts')
  }

  const attemptHash = await k.index(`code:${emailIdx}:${code}`)
  if (!safeEqual(attemptHash, row.code_hash)) {
    await env.DB.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email_idx = ?').bind(emailIdx).run()
    throw new HttpError(400, 'invalid_code')
  }

  await env.DB.prepare('DELETE FROM login_codes WHERE email_idx = ?').bind(emailIdx).run()
  const user = await upsertUserByEmail(env, email)
  await applySignInChoice(env, ctx, user, typeof body.news === 'boolean' ? body.news : undefined)
  welcomeIfNew(env, ctx, user)
  const sessionCookie = await createSession(env, user.id)
  return json({ user: { email: user.email, name: user.name, marketing: user.marketing, admin: isAdmin(env, user.email) } }, { headers: { 'Set-Cookie': sessionCookie } })
}
