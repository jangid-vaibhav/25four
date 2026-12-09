// "Continue with Google": OAuth 2.0 authorization code flow with PKCE,
// a state value and a nonce, asking only for openid, email and profile.

import { fromBase64Url, randomToken, safeEqual, toBase64Url } from './crypto'
import { OAUTH_COOKIE, clearCookie, cookie, now, readCookie, redirect, type Env } from './http'
import { welcomeIfNew } from './mail'
import { applySignInChoice } from './marketing'
import { createSession, normaliseEmail, upsertUserByGoogle } from './store'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com'])

function callbackUrl(env: Env): string {
  return `${env.API_ORIGIN}/auth/google/callback`
}

/** Only allow returning to a path on our own site, never another origin. */
function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/account/'
  return value.slice(0, 200)
}

export async function startGoogle(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url)
  const state = randomToken(24)
  const verifier = randomToken(32)
  const nonce = randomToken(24)
  const challenge = toBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const returnTo = safeReturnPath(url.searchParams.get('return'))
  // The sign-in box: '1' ticked, '0' unticked, anything else means not shown.
  const newsParam = url.searchParams.get('news')
  const news = newsParam === '1' || newsParam === '0' ? newsParam : '-'

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackUrl(env),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  })
  const pending = [state, verifier, nonce, toBase64Url(new TextEncoder().encode(returnTo)), news].join('.')
  return redirect(`${AUTH_URL}?${params}`, [cookie(OAUTH_COOKIE, pending, 600)])
}

interface IdTokenClaims {
  iss: string
  aud: string
  exp: number
  sub: string
  email?: string
  email_verified?: boolean
  name?: string
  nonce?: string
}

export async function finishGoogle(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  const fail = (reason: string) =>
    redirect(`${env.SITE_ORIGIN}/account/?error=${encodeURIComponent(reason)}`, [clearCookie(OAUTH_COOKIE)])

  if (url.searchParams.get('error')) return fail('google_cancelled')
  const pending = readCookie(request, OAUTH_COOKIE)?.split('.')
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  if (!pending || pending.length !== 5 || !state || !code || !safeEqual(state, pending[0])) return fail('google_state')
  const [, verifier, nonce, returnEncoded, newsFlag] = pending
  const news = newsFlag === '1' ? true : newsFlag === '0' ? false : undefined
  const returnTo = safeReturnPath(new TextDecoder().decode(fromBase64Url(returnEncoded)))

  if (!env.GOOGLE_CLIENT_SECRET) return fail('google_not_configured')
  const tokenResponse = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackUrl(env),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  })
  if (!tokenResponse.ok) {
    console.error('Google token error', tokenResponse.status, await tokenResponse.text())
    return fail('google_token')
  }
  const { id_token: idToken } = await tokenResponse.json<{ id_token?: string }>()
  if (!idToken) return fail('google_token')

  // The ID token came straight from Google's token endpoint over TLS, in
  // exchange for our client secret, so its signature need not be re-checked
  // (OpenID Connect Core 3.1.3.7). We still check every claim we rely on.
  const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(idToken.split('.')[1] ?? ''))) as IdTokenClaims
  const valid =
    GOOGLE_ISSUERS.has(claims.iss) &&
    claims.aud === env.GOOGLE_CLIENT_ID &&
    claims.exp > now() &&
    typeof claims.nonce === 'string' && safeEqual(claims.nonce, nonce) &&
    claims.email_verified === true && typeof claims.email === 'string'
  if (!valid) return fail('google_claims')

  const email = normaliseEmail(claims.email)
  const name = typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim().slice(0, 120) : null
  const user = await upsertUserByGoogle(env, claims.sub, email, name)
  await applySignInChoice(env, ctx, user, news)
  welcomeIfNew(env, ctx, user)
  const session = await createSession(env, user.id)
  return redirect(`${env.SITE_ORIGIN}${returnTo}`, [session, clearCookie(OAUTH_COOKIE)])
}
