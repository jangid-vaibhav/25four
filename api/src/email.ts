// Passwordless sign-in: a 6-digit code sent by email, valid for 10 minutes,
// with at most 5 guesses per code and 3 codes per address per 15 minutes.

import { randomCode, safeEqual } from './crypto'
import { HttpError, assertSameSitePost, clientIp, json, now, readJson, type Env } from './http'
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

  await sendCode(env, email, code)
  // Same answer whether or not an account exists, so addresses can't be probed.
  return json({ ok: true, expiresInSeconds: CODE_SECONDS })
}

export async function verifyEmailSignIn(env: Env, request: Request): Promise<Response> {
  assertSameSitePost(env, request)
  const body = await readJson<{ email?: unknown; code?: unknown }>(request)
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
  const sessionCookie = await createSession(env, user.id)
  return json({ user: { email: user.email, name: user.name } }, { headers: { 'Set-Cookie': sessionCookie } })
}

async function sendCode(env: Env, email: string, code: string): Promise<void> {
  if (!env.RESEND_API_KEY) {
    if (env.DEV_MODE === '1') {
      console.log(`[dev] sign-in code for ${email}: ${code}`)
      return
    }
    throw new HttpError(503, 'email_not_configured')
  }
  const text = [
    `Your 25.four sign-in code is ${code}`,
    '',
    'It expires in 10 minutes. If you did not ask for it, you can ignore this email.',
    '',
    '25.four · 25four.com',
  ].join('\n')
  const html = `<!doctype html><html><body style="margin:0;padding:32px 20px;background:#ffffff;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#424245">
<div style="max-width:440px;margin:0 auto">
<p style="font-size:15px;margin:0 0 24px;color:#1d1d1f"><strong>25.four</strong></p>
<p style="font-size:15px;line-height:1.6;margin:0 0 16px">Your sign-in code is</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:600;color:#1d1d1f;margin:0 0 24px">${code}</p>
<p style="font-size:14px;line-height:1.6;margin:0 0 32px">It expires in 10 minutes. If you did not ask for it, you can ignore this email.</p>
<p style="font-size:12px;color:#6e6e73;margin:0">25.four · <a href="https://25four.com" style="color:#ad4f39">25four.com</a></p>
</div></body></html>`

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject: `${code} is your 25.four sign-in code`, text, html }),
  })
  if (!response.ok) {
    console.error('Resend error', response.status, await response.text())
    throw new HttpError(502, 'email_failed')
  }
}
