// 25.four API: customer sign-in (Google or an emailed code) and sessions.
//
//   GET  /health                  liveness check
//   GET  /me                      the signed-in customer, or 401
//   POST /auth/email/start        { email }        -> emails a 6-digit code
//   POST /auth/email/verify       { email, code }  -> signs in
//   GET  /auth/google/start       ?return=/path    -> redirects to Google
//   GET  /auth/google/callback                     -> signs in, back to the site
//   POST /auth/logout                              -> ends the session
//   POST /me/marketing            { optIn }        -> marketing emails on or off
//   GET  /me/orders                                -> the signed-in customer's orders
//
// Shop:
//   POST /shop/orders             { items, contact, address, gstin? } -> order + Razorpay order
//   POST /shop/orders/verify      { number, token, orderId, paymentId, signature } -> paid?
//   GET  /shop/orders/:number     ?t=token         -> the order page
//   POST /razorpay/webhook                         -> Razorpay's signed payment events
//   GET  /admin/orders            ?status=         -> orders (admin emails only)
//   GET  /admin/orders/:number                     -> one order with its history

import { checkUsage } from './usage'
import { startEmailSignIn, verifyEmailSignIn } from './email'
import { finishGoogle, startGoogle } from './google'
import { HttpError, SESSION_COOKIE, assertSameSitePost, clearCookie, corsHeaders, isAdmin, json, type Env } from './http'
import { reconcileUnsubscribes, updateMarketing } from './marketing'
import { adminOrder, adminOrders, createOrder, getOrder, myOrders, razorpayWebhook, settleStaleOrders, verifyOrderPayment } from './orders'
import { currentUser, endSession, purgeExpired } from './store'
import { inventoryHousekeeping, stockStatus } from './inventory'

async function route(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url)
  const method = request.method

  if (method === 'GET' && pathname === '/health') return json({ ok: true })

  if (method === 'GET' && pathname === '/me') {
    const user = await currentUser(env, request)
    return user ? json({ user: { email: user.email, name: user.name, marketing: user.marketing, admin: isAdmin(env, user.email) } }) : json({ user: null }, { status: 401 })
  }

  if (method === 'GET' && pathname === '/shop/stock') return stockStatus(env)

  if (method === 'POST' && pathname === '/auth/email/start') return startEmailSignIn(env, request)
  if (method === 'POST' && pathname === '/auth/email/verify') return verifyEmailSignIn(env, request, ctx)
  if (method === 'GET' && pathname === '/auth/google/start') return startGoogle(env, request)
  if (method === 'GET' && pathname === '/auth/google/callback') return finishGoogle(env, request, ctx)

  if (method === 'POST' && pathname === '/me/marketing') return updateMarketing(env, request, ctx)

  if (method === 'GET' && pathname === '/me/orders') return myOrders(env, request)

  if (method === 'POST' && pathname === '/shop/orders') return createOrder(env, request)
  if (method === 'POST' && pathname === '/shop/orders/verify') return verifyOrderPayment(env, request, ctx)
  const orderPath = pathname.match(/^\/shop\/orders\/(25F\d{5,9})$/)
  if (method === 'GET' && orderPath) return getOrder(env, request, orderPath[1])
  if (method === 'POST' && pathname === '/razorpay/webhook') return razorpayWebhook(env, request, ctx)
  if (method === 'GET' && pathname === '/admin/orders') return adminOrders(env, request)
  const adminPath = pathname.match(/^\/admin\/orders\/(25F\d{5,9})$/)
  if (method === 'GET' && adminPath) return adminOrder(env, request, adminPath[1])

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
  async fetch(request, env, ctx): Promise<Response> {
    const cors = corsHeaders(env, request)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    let response: Response
    try {
      response = await route(env, request, ctx)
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

  async scheduled(_controller, env, ctx): Promise<void> {
    await purgeExpired(env)
    await settleStaleOrders(env, ctx).catch((error) => console.error('Settling stale orders failed', error))
    await inventoryHousekeeping(env).catch((error) => console.error('Inventory housekeeping failed', error))
    await reconcileUnsubscribes(env)
    await checkUsage(env).catch((error) => console.error('Usage check failed', error))
  },
} satisfies ExportedHandler<Env>
