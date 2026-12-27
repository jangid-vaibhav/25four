// Shop orders: checkout, payment confirmation, Razorpay webhooks, order pages.
//
// Money rules:
// - The browser sends only SKUs and quantities. Prices and totals come from
//   the shared catalogue, so an edited page cannot change what is charged.
// - An order becomes paid only when Razorpay itself says so: either the
//   checkout signature checks out AND the payment fetched from Razorpay is
//   captured, for this order, in INR, for exactly the order total; or a signed
//   webhook says the same. Both paths end in markPaid, which runs once.

import { MAX_QTY_PER_LINE, findSku, shippingFor } from '../../shared/catalogue'
import { randomToken, safeEqual } from './crypto'
import { cachedDeliverable } from './shadowfax'
import { flushOutbox, paidStatements, releaseStock, reserveStock } from './inventory'
import { HttpError, assertSameSitePost, clientIp, isAdmin, json, now, readJson, type Env } from './http'
import { orderConfirmationEmail, sendEmail } from './mail'
import {
  capturePayment,
  checkoutSignatureValid,
  createRzpOrder,
  fetchPayment,
  orderPayments,
  paymentsConfigured,
  webhookSignatureValid,
  type RzpPayment,
} from './razorpay'
import { currentUser, keys, normaliseEmail, rateLimit } from './store'

/** How long the customer has to pay before the order expires (and, from Phase 2, its stock is released). */
const PAYMENT_WINDOW_SECONDS = 20 * 60
const MAX_LINES = 10

export interface Customer {
  email: string
  phone: string
  name: string
  line1: string
  line2: string
  landmark: string
  city: string
  state: string
  pin: string
  gstin: string
}

export interface OrderItem { sku: string; product: string; edition: string; qty: number; price: number }

export interface OrderRow {
  number: string
  token_salt: string
  user_id: string | null
  email_idx: string
  customer_enc: string
  items_json: string
  subtotal: number
  shipping: number
  total: number
  status: string
  rzp_order_id: string | null
  rzp_payment_id: string | null
  invoice_no: string | null
  created_at: number
  expires_at: number
  paid_at: number | null
  awb: string | null
  shipment_status: string | null
  shipment_updated_at: number | null
  shipped_at: number | null
  delivered_at: number | null
  ship_attempts: number
}

// ---------- validation ----------

function text(input: unknown, field: string, { required = true, max = 120 } = {}): string {
  if (input === undefined || input === null || input === '') {
    if (required) throw new HttpError(400, `missing_${field}`)
    return ''
  }
  if (typeof input !== 'string') throw new HttpError(400, `invalid_${field}`)
  const value = input.replace(/\s+/g, ' ').trim()
  if ((required && !value) || value.length > max) throw new HttpError(400, `invalid_${field}`)
  return value
}

function phone(input: unknown): string {
  const digits = typeof input === 'string' ? input.replace(/[\s-]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '') : ''
  if (!/^[6-9]\d{9}$/.test(digits)) throw new HttpError(400, 'invalid_phone')
  return digits
}

function pin(input: unknown): string {
  const value = typeof input === 'string' ? input.replace(/\s/g, '') : ''
  if (!/^[1-9]\d{5}$/.test(value)) throw new HttpError(400, 'invalid_pin')
  return value
}

function gstin(input: unknown): string {
  const value = typeof input === 'string' ? input.replace(/\s/g, '').toUpperCase() : ''
  if (!value) return ''
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) throw new HttpError(400, 'invalid_gstin')
  return value
}

function customerFrom(body: Record<string, unknown>): Customer {
  const contact = (body.contact ?? {}) as Record<string, unknown>
  const address = (body.address ?? {}) as Record<string, unknown>
  return {
    email: normaliseEmail(contact.email),
    phone: phone(contact.phone),
    name: text(address.name, 'name', { max: 80 }),
    line1: text(address.line1, 'line1'),
    line2: text(address.line2, 'line2', { required: false }),
    landmark: text(address.landmark, 'landmark', { required: false, max: 80 }),
    city: text(address.city, 'city', { max: 60 }),
    state: text(address.state, 'state', { max: 60 }),
    pin: pin(address.pin),
    gstin: gstin(body.gstin),
  }
}

/** Turns the bag into priced order lines. Prices come only from the catalogue. */
export function priceItems(input: unknown): { items: OrderItem[]; subtotal: number; shipping: number; total: number } {
  if (!Array.isArray(input) || input.length === 0) throw new HttpError(400, 'empty_bag')
  if (input.length > MAX_LINES) throw new HttpError(400, 'too_many_lines')
  const merged = new Map<string, number>()
  for (const line of input as { sku?: unknown; qty?: unknown }[]) {
    const sku = typeof line?.sku === 'string' ? line.sku : ''
    const qty = line?.qty
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1) throw new HttpError(400, 'invalid_quantity')
    merged.set(sku, (merged.get(sku) ?? 0) + qty)
  }
  const items: OrderItem[] = []
  for (const [sku, qty] of merged) {
    const found = findSku(sku)
    if (!found || !found.edition.onSale) throw new HttpError(400, 'unavailable_item')
    if (qty > MAX_QTY_PER_LINE) throw new HttpError(400, 'quantity_limit')
    items.push({ sku, product: found.product.name, edition: found.edition.name, qty, price: found.edition.price })
  }
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
  const shipping = shippingFor(subtotal)
  return { items, subtotal, shipping, total: subtotal + shipping }
}

// ---------- helpers ----------

async function orderToken(env: Env, number: string, salt: string): Promise<string> {
  return (await keys(env)).index(`order-link:${number}:${salt}`)
}

export async function orderLink(env: Env, row: Pick<OrderRow, 'number' | 'token_salt'>): Promise<string> {
  return `${env.SITE_ORIGIN}/order/?n=${row.number}&t=${await orderToken(env, row.number, row.token_salt)}`
}

export async function logEvent(env: Env, number: string, type: string, detail?: string): Promise<void> {
  await env.DB.prepare('INSERT INTO order_events (number, at, type, detail) VALUES (?, ?, ?, ?)')
    .bind(number, now(), type, detail ?? null).run()
}

export async function loadOrder(env: Env, number: unknown): Promise<OrderRow> {
  if (typeof number !== 'string' || !/^25F\d{5,9}$/.test(number)) throw new HttpError(404, 'order_not_found')
  const row = await env.DB.prepare('SELECT * FROM orders WHERE number = ?').bind(number).first<OrderRow>()
  if (!row) throw new HttpError(404, 'order_not_found')
  return row
}

/** The customer may see an order with its private link, or when signed in to the account that placed it. */
async function authoriseOrder(env: Env, request: Request, row: OrderRow, token: unknown): Promise<void> {
  if (typeof token === 'string' && token && safeEqual(token, await orderToken(env, row.number, row.token_salt))) return
  const user = await currentUser(env, request)
  if (user && (row.user_id === user.id || row.email_idx === (await (await keys(env)).index(`email:${user.email}`)))) return
  throw new HttpError(404, 'order_not_found')
}

/** Indian financial year label, e.g. "2026-27", for invoice series. */
function financialYear(at: number): string {
  const ist = new Date((at + 5.5 * 3600) * 1000)
  const year = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`
}

/** Checks a payment Razorpay reported against our order. Captures it if it is only authorised. */
async function settledPayment(env: Env, row: OrderRow, payment: RzpPayment): Promise<RzpPayment | null> {
  if (payment.order_id !== row.rzp_order_id) throw new HttpError(400, 'payment_mismatch')
  if (payment.currency !== 'INR' || payment.amount !== row.total * 100) {
    await logEvent(env, row.number, 'amount_mismatch', `${payment.id} ${payment.currency} ${payment.amount}`)
    throw new HttpError(400, 'payment_mismatch')
  }
  if (payment.status === 'authorized') payment = await capturePayment(env, payment)
  return payment.status === 'captured' ? payment : null
}

/**
 * Marks an order paid exactly once and gives it the next invoice number.
 * Returns true only for the call that made the change.
 */
async function markPaid(env: Env, ctx: ExecutionContext, row: OrderRow, paymentId: string, via: string): Promise<boolean> {
  const t = now()
  const changed = await env.DB.prepare(
    `UPDATE orders SET status = 'paid', rzp_payment_id = ?, paid_at = ?, updated_at = ?
     WHERE number = ? AND status IN ('awaiting_payment', 'expired') RETURNING number`,
  ).bind(paymentId, t, t, row.number).first()
  if (!changed) return false

  const fy = financialYear(t)
  const series = `invoice:${fy}`
  await env.DB.batch([
    env.DB.prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1').bind(series),
    env.DB.prepare(
      `UPDATE orders SET invoice_no = ? || printf('%04d', (SELECT value FROM counters WHERE name = ?))
       WHERE number = ? AND invoice_no IS NULL`,
    ).bind(`${env.SITE_ENV === 'staging' ? 'TEST-' : ''}25F/${fy}/`, series, row.number),
    env.DB.prepare('INSERT INTO order_events (number, at, type, detail) VALUES (?, ?, ?, ?)')
      .bind(row.number, t, `paid_${via}`, paymentId),
    ...paidStatements(env, row.number, JSON.parse(row.items_json) as OrderItem[], t),
  ])
  ctx.waitUntil(flushOutbox(env).catch((error) => console.error('Inventory sheet update failed', row.number, error)))

  ctx.waitUntil((async () => {
    const paid = await env.DB.prepare('SELECT * FROM orders WHERE number = ?').bind(row.number).first<OrderRow>()
    if (!paid) return
    const customer = JSON.parse(await (await keys(env)).decrypt(paid.customer_enc)) as Customer
    await sendEmail(env, customer.email, orderConfirmationEmail(env, {
      number: paid.number,
      name: customer.name,
      items: JSON.parse(paid.items_json) as OrderItem[],
      subtotal: paid.subtotal,
      shipping: paid.shipping,
      total: paid.total,
      link: await orderLink(env, paid),
    }))
  })().catch((error) => console.error('Order confirmation email failed', row.number, error)))
  return true
}

// ---------- routes ----------

/** POST /shop/orders: prices the bag, saves the order and opens a Razorpay order for the exact total. */
export async function createOrder(env: Env, request: Request): Promise<Response> {
  assertSameSitePost(env, request)
  if (!paymentsConfigured(env)) throw new HttpError(503, 'payments_not_configured')
  // The live shop shows no test-mode notice, so it must not take test payments:
  // until live Razorpay keys are set, it refuses new orders.
  if (env.SITE_ENV !== 'staging' && env.DEV_MODE !== '1' && env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')) throw new HttpError(503, 'payments_not_configured')
  const k = await keys(env)
  await rateLimit(env, `order:${await k.index(clientIp(request))}`, 20, 3600)

  const body = await readJson<Record<string, unknown>>(request)
  const { items, subtotal, shipping, total } = priceItems(body.items)
  const customer = customerFrom(body)
  // Refuse PIN codes Shadowfax says it cannot deliver to (unknown counts as yes).
  if ((await cachedDeliverable(env, customer.pin)) === false) throw new HttpError(400, 'pin_not_serviceable')
  const user = await currentUser(env, request)

  const counter = await env.DB.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order' RETURNING value").first<{ value: number }>()
  if (!counter) throw new Error('order counter missing')
  const number = `25F${counter.value}`
  const salt = randomToken(16)
  const t = now()

  await env.DB.prepare(
    `INSERT INTO orders (number, token_salt, user_id, email_idx, customer_enc, items_json, subtotal, shipping, total,
       status, created_at, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?)`,
  ).bind(
    number, salt, user?.id ?? null, await k.index(`email:${customer.email}`), await k.encrypt(JSON.stringify(customer)),
    JSON.stringify(items), subtotal, shipping, total, t, t + PAYMENT_WINDOW_SECONDS, t,
  ).run()

  try {
    await reserveStock(env, number, items, t + PAYMENT_WINDOW_SECONDS)
  } catch (error) {
    await env.DB.prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE number = ?").bind(now(), number).run()
    if (error instanceof HttpError) await logEvent(env, number, error.code)
    throw error
  }

  let rzpOrderId: string
  try {
    rzpOrderId = (await createRzpOrder(env, total, number)).id
  } catch (error) {
    await env.DB.prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE number = ?").bind(now(), number).run()
    await releaseStock(env, number)
    throw error
  }
  await env.DB.prepare('UPDATE orders SET rzp_order_id = ? WHERE number = ?').bind(rzpOrderId, number).run()
  await logEvent(env, number, 'created', rzpOrderId)

  return json({
    number,
    token: await orderToken(env, number, salt),
    total,
    razorpay: {
      key: env.RAZORPAY_KEY_ID,
      orderId: rzpOrderId,
      amount: total * 100,
      currency: 'INR',
      prefill: { name: customer.name, email: customer.email, contact: `+91${customer.phone}` },
    },
  })
}

/** POST /shop/orders/verify: the browser reports a payment; we check it with Razorpay before believing it. */
export async function verifyOrderPayment(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  assertSameSitePost(env, request)
  const body = await readJson<Record<string, unknown>>(request)
  const row = await loadOrder(env, body.number)
  await authoriseOrder(env, request, row, body.token)
  if (row.status === 'paid') return json({ status: 'paid' })

  const paymentId = typeof body.paymentId === 'string' ? body.paymentId : ''
  const signature = typeof body.signature === 'string' ? body.signature : ''
  if (!row.rzp_order_id || body.orderId !== row.rzp_order_id || !(await checkoutSignatureValid(env, row.rzp_order_id, paymentId, signature))) {
    await logEvent(env, row.number, 'bad_signature', paymentId.slice(0, 40))
    throw new HttpError(400, 'payment_not_verified')
  }

  const payment = await settledPayment(env, row, await fetchPayment(env, paymentId))
  if (!payment) return json({ status: 'pending' })
  await markPaid(env, ctx, row, payment.id, 'checkout')
  return json({ status: 'paid' })
}

/** POST /razorpay/webhook: Razorpay's own report, signed with the webhook secret. */
export async function razorpayWebhook(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const raw = await request.text()
  if (raw.length > 100_000) throw new HttpError(413, 'too_large')
  if (!(await webhookSignatureValid(env, raw, request.headers.get('X-Razorpay-Signature')))) throw new HttpError(401, 'bad_signature')

  const event = JSON.parse(raw) as { event: string; payload?: { payment?: { entity?: RzpPayment } } }
  const payment = event.payload?.payment?.entity
  if (!payment?.order_id) return json({ ok: true })
  const row = await env.DB.prepare('SELECT * FROM orders WHERE rzp_order_id = ?').bind(payment.order_id).first<OrderRow>()
  if (!row) return json({ ok: true })

  if (event.event === 'payment.failed') {
    await logEvent(env, row.number, 'payment_failed', `${payment.id} ${payment.error_description ?? ''}`.trim())
  } else if (event.event === 'order.paid' || event.event === 'payment.captured' || event.event === 'payment.authorized') {
    try {
      const settled = await settledPayment(env, row, payment)
      if (settled) await markPaid(env, ctx, row, settled.id, 'webhook')
    } catch (error) {
      // A mismatched amount is logged on the order; answer 200 so Razorpay does not retry it forever.
      if (!(error instanceof HttpError)) throw error
    }
  }
  return json({ ok: true })
}

/** GET /shop/orders/:number?t=token: the order page. */
export async function getOrder(env: Env, request: Request, number: string): Promise<Response> {
  const row = await loadOrder(env, number)
  await authoriseOrder(env, request, row, new URL(request.url).searchParams.get('t'))
  return json({ order: await orderView(env, row, true) })
}

export async function orderView(env: Env, row: OrderRow, withCustomer: boolean) {
  const t = now()
  const customer = withCustomer ? (JSON.parse(await (await keys(env)).decrypt(row.customer_enc)) as Customer) : undefined
  return {
    number: row.number,
    status: row.status === 'awaiting_payment' && row.expires_at < t ? 'expired' : row.status,
    items: JSON.parse(row.items_json) as OrderItem[],
    subtotal: row.subtotal,
    shipping: row.shipping,
    total: row.total,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    invoiceNo: row.invoice_no,
    paymentId: row.rzp_payment_id,
    awb: row.awb,
    shipmentStatus: row.shipment_status,
    shippedAt: row.shipped_at,
    deliveredAt: row.delivered_at,
    customer,
  }
}

/** GET /me/orders: orders placed by the signed-in customer, including as a guest with the same email. */
export async function myOrders(env: Env, request: Request): Promise<Response> {
  const user = await currentUser(env, request)
  if (!user) throw new HttpError(401, 'signed_out')
  const emailIdx = await (await keys(env)).index(`email:${user.email}`)
  const { results } = await env.DB.prepare(
    `SELECT * FROM orders WHERE (user_id = ? OR email_idx = ?) AND status != 'awaiting_payment' AND status != 'expired'
     ORDER BY created_at DESC LIMIT 50`,
  ).bind(user.id, emailIdx).all<OrderRow>()
  return json({ orders: await Promise.all(results.map((row) => orderView(env, row, false))) })
}

// ---------- admin ----------

export async function requireAdmin(env: Env, request: Request): Promise<void> {
  const user = await currentUser(env, request)
  if (!user) throw new HttpError(401, 'signed_out')
  if (!isAdmin(env, user.email)) throw new HttpError(403, 'not_admin')
}

/** GET /admin/orders: recent orders with customer details. */
export async function adminOrders(env: Env, request: Request): Promise<Response> {
  await requireAdmin(env, request)
  const status = new URL(request.url).searchParams.get('status')
  const statement = status && /^[a-z_]{3,20}$/.test(status)
    ? env.DB.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT 200').bind(status)
    : env.DB.prepare("SELECT * FROM orders WHERE status != 'awaiting_payment' OR expires_at > ? ORDER BY created_at DESC LIMIT 200").bind(now() - 86400)
  const { results } = await statement.all<OrderRow>()
  return json({ orders: await Promise.all(results.map((row) => orderView(env, row, true))) })
}

/** GET /admin/orders/:number: one order with its history. */
export async function adminOrder(env: Env, request: Request, number: string): Promise<Response> {
  await requireAdmin(env, request)
  const row = await loadOrder(env, number)
  const { results } = await env.DB.prepare('SELECT at, type, detail FROM order_events WHERE number = ? ORDER BY id').bind(number).all()
  return json({ order: await orderView(env, row, true), events: results, link: await orderLink(env, row) })
}

// ---------- daily clean-up ----------

/**
 * Settles orders whose payment window has passed: if Razorpay holds a captured
 * payment we never heard about, the order is marked paid; otherwise it expires.
 * At most 20 per run, to stay within the free plan's 50 outgoing calls.
 */
export async function settleStaleOrders(env: Env, ctx: ExecutionContext): Promise<void> {
  if (!paymentsConfigured(env)) return
  const { results } = await env.DB.prepare(
    "SELECT * FROM orders WHERE status = 'awaiting_payment' AND expires_at < ? AND rzp_order_id IS NOT NULL ORDER BY created_at LIMIT 20",
  ).bind(now()).all<OrderRow>()
  for (const row of results) {
    const payments = await orderPayments(env, row.rzp_order_id as string)
    let settled: RzpPayment | null = null
    for (const payment of payments) {
      try { settled = (await settledPayment(env, row, payment)) ?? settled } catch { /* logged */ }
      if (settled) break
    }
    if (settled) await markPaid(env, ctx, row, settled.id, 'reconcile')
    else {
      await env.DB.prepare("UPDATE orders SET status = 'expired', updated_at = ? WHERE number = ? AND status = 'awaiting_payment'").bind(now(), row.number).run()
      await logEvent(env, row.number, 'expired')
    }
  }
}
