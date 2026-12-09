// Database access: users, sessions and rate limits.

import { loadKeys, randomToken, sha256, type Keys } from './crypto'
import { HttpError, cookie, now, readCookie, SESSION_COOKIE, type Env } from './http'

export const SESSION_DAYS = 30
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60

export interface PublicUser {
  id: string
  email: string
  name: string | null
  /** True only on the sign-in that created the account. */
  isNew?: boolean
  /** Has agreed to marketing emails. */
  marketing: boolean
}

interface UserRow {
  id: string
  email_enc: string
  name_enc: string | null
  marketing_opt_in: number
}

const USER_COLUMNS = 'id, email_enc, name_enc, marketing_opt_in'

export function keys(env: Env): Promise<Keys> {
  return loadKeys(env.DATA_KEY, env.INDEX_KEY)
}

export function normaliseEmail(input: unknown): string {
  if (typeof input !== 'string') throw new HttpError(400, 'invalid_email')
  const email = input.trim().toLowerCase()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'invalid_email')
  return email
}

async function toPublic(k: Keys, row: UserRow): Promise<PublicUser> {
  return {
    id: row.id,
    email: await k.decrypt(row.email_enc),
    name: row.name_enc ? await k.decrypt(row.name_enc) : null,
    marketing: row.marketing_opt_in === 1,
  }
}

/** Finds the account for a verified email, creating it on first sign-in. */
export async function upsertUserByEmail(env: Env, email: string): Promise<PublicUser> {
  const k = await keys(env)
  const emailIdx = await k.index(`email:${email}`)
  const t = now()
  const existing = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email_idx = ?`)
    .bind(emailIdx).first<UserRow>()
  if (existing) {
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(t, existing.id).run()
    return toPublic(k, existing)
  }
  const id = crypto.randomUUID()
  const emailEnc = await k.encrypt(email)
  await env.DB.prepare('INSERT INTO users (id, email_idx, email_enc, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, emailIdx, emailEnc, t, t).run()
  return { id, email, name: null, isNew: true, marketing: false }
}

/**
 * Google sign-in: match on the Google account ID first, then on the verified
 * email (so someone who first used an email code keeps the same account).
 */
export async function upsertUserByGoogle(env: Env, sub: string, email: string, name: string | null): Promise<PublicUser> {
  const k = await keys(env)
  const subIdx = await k.index(`google:${sub}`)
  const emailIdx = await k.index(`email:${email}`)
  const t = now()
  const nameEnc = name ? await k.encrypt(name) : null

  const bySub = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE google_sub_idx = ?`)
    .bind(subIdx).first<UserRow>()
  const byEmail = bySub ?? await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email_idx = ?`)
    .bind(emailIdx).first<UserRow>()

  if (byEmail) {
    await env.DB.prepare(
      'UPDATE users SET google_sub_idx = ?, name_enc = COALESCE(?, name_enc), last_login_at = ? WHERE id = ?',
    ).bind(subIdx, nameEnc, t, byEmail.id).run()
    const user = await toPublic(k, byEmail)
    return { ...user, name: name ?? user.name }
  }

  const id = crypto.randomUUID()
  await env.DB.prepare(
    'INSERT INTO users (id, email_idx, email_enc, name_enc, google_sub_idx, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, emailIdx, await k.encrypt(email), nameEnc, subIdx, t, t).run()
  return { id, email, name, isNew: true, marketing: false }
}

/** Creates a session and returns the Set-Cookie header for it. */
export async function createSession(env: Env, userId: string): Promise<string> {
  const token = randomToken(32)
  const t = now()
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), userId, t, t + SESSION_SECONDS, t).run()
  return cookie(SESSION_COOKIE, token, SESSION_SECONDS)
}

export async function currentUser(env: Env, request: Request): Promise<PublicUser | null> {
  const token = readCookie(request, SESSION_COOKIE)
  if (!token || token.length > 100) return null
  const tokenHash = await sha256(token)
  const row = await env.DB.prepare(
    `SELECT u.id, u.email_enc, u.name_enc, u.marketing_opt_in, s.last_seen_at FROM sessions s
     JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(tokenHash, now()).first<UserRow & { last_seen_at: number }>()
  if (!row) return null
  // Touch at most once an hour to keep writes low.
  if (now() - row.last_seen_at > 3600) {
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').bind(now(), tokenHash).run()
  }
  return toPublic(await keys(env), row)
}

export async function endSession(env: Env, request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE)
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
}

/**
 * Fixed-window rate limit. Throws 429 once `limit` is exceeded within
 * `windowSeconds`. `key` should already be hashed if it contains personal data.
 */
export async function rateLimit(env: Env, key: string, limit: number, windowSeconds: number): Promise<void> {
  const t = now()
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start <= ?2 - ?3 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= ?2 - ?3 THEN ?2 ELSE rate_limits.window_start END
     RETURNING count`,
  ).bind(key, t, windowSeconds).first<{ count: number }>()
  if (row && row.count > limit) throw new HttpError(429, 'rate_limited')
}

/** The exact sentence shown next to the marketing checkbox, kept with each consent record. */
export const MARKETING_WORDING = 'Email me about new editions and stories from 25.four.'

/** Records a customer's marketing choice and keeps a dated record of the change. */
export async function setMarketing(env: Env, userId: string, optIn: boolean, source: string): Promise<void> {
  const t = now()
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET marketing_opt_in = ? WHERE id = ?').bind(optIn ? 1 : 0, userId),
    env.DB.prepare('INSERT INTO marketing_consents (user_id, opted_in, source, wording, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, optIn ? 1 : 0, source, MARKETING_WORDING, t),
  ])
}

/** Daily clean-up of expired rows. */
export async function purgeExpired(env: Env): Promise<void> {
  const t = now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(t),
    env.DB.prepare('DELETE FROM login_codes WHERE expires_at <= ?').bind(t - 3600),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start <= ?').bind(t - 86400),
  ])
}
