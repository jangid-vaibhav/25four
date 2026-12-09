// 25.four API: customer sign-in (Google or an emailed code) and sessions.
//
//   GET  /health                  liveness check
//   GET  /me                      the signed-in customer, or 401
//   POST /auth/email/start        { email }        -> emails a 6-digit code
//   POST /auth/email/verify       { email, code }  -> signs in
//   GET  /auth/google/start       ?return=/path    -> redirects to Google
//   GET  /auth/google/callback                     -> signs in, back to the site
//   POST /auth/logout                              -> ends the session

import { startEmailSignIn, verifyEmailSignIn } from './email'
import { finishGoogle, startGoogle } from './google'
import { HttpError, SESSION_COOKIE, assertSameSitePost, clearCookie, corsHeaders, json, type Env } from './http'
import { currentUser, endSession, purgeExpired } from './store'

async function route(env: Env, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  const method = request.method

  if (method === 'GET' && pathname === '/health') return json({ ok: true })

  if (method === 'GET' && pathname === '/me') {
    const user = await currentUser(env, request)
    return user ? json({ user: { email: user.email, name: user.name } }) : json({ user: null }, { status: 401 })
  }

  if (method === 'POST' && pathname === '/auth/email/start') return startEmailSignIn(env, request)
  if (method === 'POST' && pathname === '/auth/email/verify') return verifyEmailSignIn(env, request)
  if (method === 'GET' && pathname === '/auth/google/start') return startGoogle(env, request)
  if (method === 'GET' && pathname === '/auth/google/callback') return finishGoogle(env, request)

  if (method === 'POST' && pathname === '/auth/logout') {
    assertSameSitePost(env, request)
    await endSession(env, request)
    return json({ ok: true }, { headers: { 'Set-Cookie': clearCookie(SESSION_COOKIE) } })
  }

  throw new HttpError(404, 'not_found')
}

function securityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export default {
  async fetch(request, env): Promise<Response> {
    const cors = corsHeaders(env, request)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    let response: Response
    try {
      response = await route(env, request)
    } catch (error) {
      if (error instanceof HttpError) {
        response = json({ error: error.code }, { status: error.status })
      } else {
        console.error(error)
        response = json({ error: 'server_error' }, { status: 500 })
      }
    }
    for (const [name, value] of cors) response.headers.set(name, value)
    return securityHeaders(response)
  },

  async scheduled(_controller, env): Promise<void> {
    await purgeExpired(env)
  },
} satisfies ExportedHandler<Env>
