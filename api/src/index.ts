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
//
// Shipping (Shadowfax):
//   GET  /shop/pincode/:pin                        -> { deliverable: true | false | null }
//   POST /shadowfax/webhook                        -> Shadowfax status updates (token in Authorization)
//   POST /admin/orders/:number/ship                -> book the pickup, get the AWB
//   POST /admin/orders/:number/label               -> link to the printable label
//   POST /admin/orders/:number/cancel-shipment     -> cancel a booking before pickup
//   POST /admin/orders/:number/refresh-tracking    -> fetch the latest status now
//   POST /admin/orders/:number/simulate-shipment   { event } -> staging only: play a status update
//   GET  /admin/shipping/check    ?pins=           -> which Shadowfax services cover these PIN codes

import { contactMessage } from './contact'
import { checkUsage } from './usage'
import { startEmailSignIn, verifyEmailSignIn } from './email'
import { finishGoogle, startGoogle } from './google'
import { HttpError, SESSION_COOKIE, assertSameSitePost, clearCookie, corsHeaders, isAdmin, json, type Env } from './http'
import { reconcileUnsubscribes, updateMarketing } from './marketing'
import { adminOrder, adminOrders, createOrder, getOrder, myOrders, razorpayWebhook, settleStaleOrders, verifyOrderPayment } from './orders'
import { currentUser, endSession, purgeExpired } from './store'
import { inventoryHousekeeping, stockStatus } from './inventory'
import { cancelShipment, pincodeCheck, refreshTracking, shadowfaxWebhook, shipOrder, shippingCheck, shippingLabel, simulateShipment, trackOpenShipments } from './shipping'

async function route(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url)
  const method = request.method

  if (method === 'GET' && pathname === '/health') return json({ ok: true })

  if (method === 'GET' && pathname === '/me') {
    const user = await currentUser(env, request)
    return user ? json({ user: { email: user.email, name: user.name, marketing: user.marketing, admin: isAdmin(env, user.email) } }) : json({ user: null }, { status: 401 })
  }

  if (method === 'GET' && pathname === '/shop/stock') return stockStatus(env)
  const pinPath = pathname.match(/^\/shop\/pincode\/(\d{6})$/)
  if (method === 'GET' && pinPath) return pincodeCheck(env, pinPath[1])
  if (method === 'POST' && pathname === '/shadowfax/webhook') return shadowfaxWebhook(env, request, ctx)

  if (method === 'POST' && pathname === '/contact') return contactMessage(env, request)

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
  if (method === 'GET' && pathname === '/admin/shipping/check') return shippingCheck(env, request)
  const adminPath = pathname.match(/^\/admin\/orders\/(25F\d{5,9})$/)
  if (method === 'GET' && adminPath) return adminOrder(env, request, adminPath[1])
  const shipPath = pathname.match(/^\/admin\/orders\/(25F\d{5,9})\/(ship|label|cancel-shipment|refresh-tracking|simulate-shipment)$/)
  if (method === 'POST' && shipPath) {
    const [, number, action] = shipPath
    if (action === 'ship') return shipOrder(env, request, number)
    if (action === 'label') return shippingLabel(env, request, number)
    if (action === 'cancel-shipment') return cancelShipment(env, request, number)
    if (action === 'refresh-tracking') return refreshTracking(env, request, ctx, number)
    return simulateShipment(env, request, ctx, number)
  }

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

  // Runs every six hours: shipment tracking each time, the rest once a day (the 03:17 UTC run).
  async scheduled(controller, env, ctx): Promise<void> {
    await trackOpenShipments(env, ctx).catch((error) => console.error('Shipment tracking failed', error))
    if (new Date(controller.scheduledTime).getUTCHours() !== 3) return
    await purgeExpired(env)
    await settleStaleOrders(env, ctx).catch((error) => console.error('Settling stale orders failed', error))
    await inventoryHousekeeping(env).catch((error) => console.error('Inventory housekeeping failed', error))
    await reconcileUnsubscribes(env)
    await checkUsage(env).catch((error) => console.error('Usage check failed', error))
  },
} satisfies ExportedHandler<Env>
