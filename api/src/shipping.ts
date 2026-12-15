// Shipping lamps with Shadowfax, from the admin page.
//
//   paid ──Ready to ship──▶ ready_to_ship ──picked up──▶ shipped ──▶ out_for_delivery ──▶ delivered
//                 ▲                │                        └──── failed delivery ──▶ returning ──▶ returned
//                 └─Cancel shipment┘ (before pickup only)
//
// Status updates come from Shadowfax's webhook (POST /shadowfax/webhook, with
// the token set in Shadowfax 360) and, as a backstop, from polling open
// shipments every six hours. Customers get an email when their lamp ships,
// is out for delivery and is delivered.
import { findSku } from '../../shared/catalogue'
import { safeEqual } from './crypto'
import { HttpError, assertSameSitePost, json, now, readJson, type Env } from './http'
import { sendEmail, shipmentEmail, type ShipmentStage } from './mail'
import {
  type Customer, type OrderItem, type OrderRow,
  loadOrder, logEvent, orderLink, orderView, requireAdmin,
} from './orders'
import { ShadowfaxError, cachedDeliverable, serviceLegs, cancelOrder, labelUrl, placeOrder, shippingConfigured, track, type ForwardOrder } from './shadowfax'
import { keys } from './store'

/** Where Shadowfax picks lamps up, and where failed deliveries come back to. */
const STUDIO = {
  name: '25.four',
  contact: '7073790068',
  address_line_1: '54, Vikas Nagar-B, Heerapura, Ajmer Road',
  city: 'Jaipur',
  state: 'Rajasthan',
  pincode: 302021,
}

/**
 * The studio, unless SHADOWFAX_PICKUP_* / SHADOWFAX_RETURN_* say otherwise.
 * Shadowfax's staging system covers only a few PIN codes, so staging books
 * from test PIN codes; production leaves these unset and uses the studio.
 */
function place(env: Env, leg: 'PICKUP' | 'RETURN'): typeof STUDIO {
  const pin = Number(env[`SHADOWFAX_${leg}_PINCODE`])
  if (!pin) return STUDIO
  const city = env[`SHADOWFAX_${leg}_CITY`] ?? STUDIO.city
  return { ...STUDIO, address_line_1: `Staging test address, ${city}`, city, state: env[`SHADOWFAX_${leg}_STATE`] ?? STUDIO.state, pincode: pin }
}
const pickup = (env: Env) => place(env, 'PICKUP')

/**
 * GET /admin/shipping/check?pins=…: which Shadowfax services cover the pickup PIN
 * (and any other PINs given) for each leg. For setting up and fault-finding.
 */
export async function shippingCheck(env: Env, request: Request): Promise<Response> {
  await requireAdmin(env, request)
  const asked = (new URL(request.url).searchParams.get('pins') ?? '').split(',').map((p) => p.trim()).filter((p) => /^[1-9]\d{5}$/.test(p)).slice(0, 10)
  const pickupPin = String(pickup(env).pincode)
  const returnPin = String(place(env, 'RETURN').pincode)
  const pins = [...new Set([pickupPin, returnPin, String(STUDIO.pincode), ...asked])]
  try {
    return json({ api: env.SHADOWFAX_API, service: env.SHADOWFAX_SERVICE ?? 'Regular', pickupPin, returnPin, legs: await serviceLegs(env, pins) })
  } catch (error) {
    if (error instanceof ShadowfaxError) return json({ error: 'shadowfax_error', detail: error.message }, { status: 502 })
    throw error
  }
}

/** Our order status for each Shadowfax status code. Codes not listed only update the shipment detail. */
const STAGE_OF: Record<string, OrderStatus> = {
  new: 'ready_to_ship',
  assigned_for_pickup: 'ready_to_ship',
  assigned_for_seller_pickup: 'ready_to_ship',
  picked: 'shipped',
  recd_at_fwd_hub: 'shipped',
  recd_at_fwd_dc: 'shipped',
  in_transit: 'shipped',
  assigned_for_delivery: 'out_for_delivery',
  ofd: 'out_for_delivery',
  delivered: 'delivered',
  rto: 'returning',
  rts: 'returning',
  rto_d: 'returned',
  rts_d: 'returned',
  lost: 'lost',
}
type OrderStatus = 'ready_to_ship' | 'shipped' | 'out_for_delivery' | 'delivered' | 'returning' | 'returned' | 'lost'
/** Statuses only move forward: a late "picked" update never undoes "delivered". */
const RANK: Record<string, number> = { paid: 0, ready_to_ship: 1, shipped: 2, out_for_delivery: 3, delivered: 4, returning: 4, returned: 5, lost: 5 }
const EMAIL_FOR: Partial<Record<OrderStatus, ShipmentStage>> = { shipped: 'shipped', out_for_delivery: 'out_for_delivery', delivered: 'delivered' }
const OPEN = ['ready_to_ship', 'shipped', 'out_for_delivery', 'returning']

// ---------- public ----------

/** GET /shop/pincode/:pin: can we deliver here? deliverable is null when we cannot tell. */
export async function pincodeCheck(env: Env, pin: string): Promise<Response> {
  const deliverable = await cachedDeliverable(env, pin)
  return new Response(JSON.stringify({ pin, deliverable }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}

/** POST /shadowfax/webhook: Shadowfax's status updates, sent with the Authorization header set in Shadowfax 360. */
export async function shadowfaxWebhook(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const expected = env.SHADOWFAX_WEBHOOK_TOKEN
  const given = (request.headers.get('Authorization') ?? '').trim().replace(/^(Bearer|Token)\s+/i, '')
  if (!expected || !given || !safeEqual(given, expected)) throw new HttpError(401, 'bad_token')
  const raw = await request.text()
  if (raw.length > 50_000) throw new HttpError(413, 'too_large')
  let update: { awb_number?: string; event?: string; status?: string; event_timestamp?: string; current_location?: string; comments?: string }
  try { update = JSON.parse(raw) } catch { throw new HttpError(400, 'bad_json') }
  if (!update.awb_number || !update.event) return json({ ok: true })
  const row = await env.DB.prepare('SELECT * FROM orders WHERE awb = ?').bind(update.awb_number).first<OrderRow>()
  if (!row) return json({ ok: true })
  await applyShipmentStatus(env, ctx, row, update.event, [update.status, update.current_location, update.comments].filter(Boolean).join(' · '), 'webhook')
  return json({ ok: true })
}

// ---------- admin ----------

/** POST /admin/orders/:number/ship: books the Shadowfax pickup for a paid order. */
export async function shipOrder(env: Env, request: Request, number: string): Promise<Response> {
  assertSameSitePost(env, request)
  await requireAdmin(env, request)
  if (!shippingConfigured(env)) throw new HttpError(503, 'shipping_not_configured')
  const row = await loadOrder(env, number)
  if (row.status !== 'paid') throw new HttpError(409, 'not_ready_to_ship')

  const attempt = row.ship_attempts + 1
  // Claim the booking first, so two clicks cannot book two pickups.
  const claimed = await env.DB.prepare(
    'UPDATE orders SET ship_attempts = ?, updated_at = ? WHERE number = ? AND status = ? AND ship_attempts = ? RETURNING number',
  ).bind(attempt, now(), number, 'paid', row.ship_attempts).first()
  if (!claimed) throw new HttpError(409, 'not_ready_to_ship')

  const customer = JSON.parse(await (await keys(env)).decrypt(row.customer_enc)) as Customer
  let awb: string
  try {
    awb = await placeOrder(env, forwardOrder(env, row, customer, attempt))
  } catch (error) {
    if (!(error instanceof ShadowfaxError)) throw error
    await logEvent(env, number, 'shipment_refused', error.message.slice(0, 300))
    return json({ error: 'shipment_refused', detail: error.message }, { status: 502 })
  }
  const t = now()
  await env.DB.prepare(
    `UPDATE orders SET status = 'ready_to_ship', awb = ?, shipment_status = 'new', shipment_updated_at = ?, updated_at = ? WHERE number = ?`,
  ).bind(awb, t, t, number).run()
  await logEvent(env, number, 'shipment_booked', awb)
  return json({ awb })
}

/** POST /admin/orders/:number/label: a fresh link to the printable label (valid for 2 days). */
export async function shippingLabel(env: Env, request: Request, number: string): Promise<Response> {
  assertSameSitePost(env, request)
  await requireAdmin(env, request)
  const row = await loadOrder(env, number)
  if (!row.awb || row.status !== 'ready_to_ship') throw new HttpError(409, 'no_label')
  try {
    return json({ url: await labelUrl(env, row.awb) })
  } catch (error) {
    if (!(error instanceof ShadowfaxError)) throw error
    return json({ error: 'label_failed', detail: error.message }, { status: 502 })
  }
}

/** POST /admin/orders/:number/cancel-shipment: cancels a booking before pickup; the order goes back to paid. */
export async function cancelShipment(env: Env, request: Request, number: string): Promise<Response> {
  assertSameSitePost(env, request)
  await requireAdmin(env, request)
  const row = await loadOrder(env, number)
  if (!row.awb || row.status !== 'ready_to_ship') throw new HttpError(409, 'cannot_cancel_shipment')
  try {
    await cancelOrder(env, row.awb, 'Cancelled by 25.four before pickup')
  } catch (error) {
    if (!(error instanceof ShadowfaxError)) throw error
    return json({ error: 'cancel_failed', detail: error.message }, { status: 502 })
  }
  const t = now()
  await env.DB.prepare(
    `UPDATE orders SET status = 'paid', awb = NULL, shipment_status = 'cancelled', shipment_updated_at = ?, updated_at = ? WHERE number = ? AND awb = ?`,
  ).bind(t, t, number, row.awb).run()
  await logEvent(env, number, 'shipment_cancelled', row.awb)
  return json({ ok: true })
}

/** POST /admin/orders/:number/refresh-tracking: asks Shadowfax for the latest status now. */
export async function refreshTracking(env: Env, request: Request, ctx: ExecutionContext, number: string): Promise<Response> {
  assertSameSitePost(env, request)
  await requireAdmin(env, request)
  const row = await loadOrder(env, number)
  if (!row.awb) throw new HttpError(409, 'not_shipped')
  await pollOne(env, ctx, row)
  return json({ order: await orderView(env, (await loadOrder(env, number)), true) })
}

/**
 * POST /admin/orders/:number/simulate-shipment { event }: staging only. Plays a
 * Shadowfax status update (staging shipments never really move), to test the
 * order page and the emails.
 */
export async function simulateShipment(env: Env, request: Request, ctx: ExecutionContext, number: string): Promise<Response> {
  assertSameSitePost(env, request)
  if (env.SITE_ENV !== 'staging') throw new HttpError(404, 'not_found')
  await requireAdmin(env, request)
  const { event } = await readJson<{ event?: unknown }>(request)
  if (typeof event !== 'string' || !(event in STAGE_OF)) throw new HttpError(400, 'bad_event')
  const row = await loadOrder(env, number)
  if (!row.awb) throw new HttpError(409, 'not_shipped')
  await applyShipmentStatus(env, ctx, row, event, 'Simulated on staging', 'simulated')
  return json({ order: await orderView(env, (await loadOrder(env, number)), true) })
}

// ---------- background ----------

/** Every six hours: asks Shadowfax about open shipments not updated for 5 hours (at most 15 a run). */
export async function trackOpenShipments(env: Env, ctx: ExecutionContext): Promise<void> {
  if (!shippingConfigured(env)) return
  const { results } = await env.DB.prepare(
    `SELECT * FROM orders WHERE awb IS NOT NULL AND status IN (${OPEN.map(() => '?').join(',')})
     AND COALESCE(shipment_updated_at, 0) < ? ORDER BY shipment_updated_at LIMIT 15`,
  ).bind(...OPEN, now() - 5 * 3600).all<OrderRow>()
  for (const row of results) {
    await pollOne(env, ctx, row).catch((error) => console.error('Tracking failed', row.number, error))
  }
}

async function pollOne(env: Env, ctx: ExecutionContext, row: OrderRow): Promise<void> {
  const latest = await track(env, row.awb as string)
  if (latest.status === row.shipment_status) {
    await env.DB.prepare('UPDATE orders SET shipment_updated_at = ? WHERE number = ?').bind(now(), row.number).run()
    return
  }
  const last = latest.events.at(-1)
  await applyShipmentStatus(env, ctx, row, latest.status, [latest.display, last?.location, last?.remarks].filter(Boolean).join(' · '), 'tracking')
}

/**
 * Records a Shadowfax status on the order, moves the order forward if the
 * status means a new stage, and emails the customer once per stage.
 */
async function applyShipmentStatus(env: Env, ctx: ExecutionContext, row: OrderRow, code: string, detail: string, via: string): Promise<void> {
  const t = now()
  await logEvent(env, row.number, `shipment_${code}`, `${detail} (${via})`.slice(0, 300))

  // Shadowfax cancelled a booking before pickup: the lamp is still here, so the order is back to paid.
  if (code.startsWith('cancelled') && row.status === 'ready_to_ship') {
    await env.DB.prepare(
      `UPDATE orders SET status = 'paid', awb = NULL, shipment_status = ?, shipment_updated_at = ?, updated_at = ? WHERE number = ? AND status = 'ready_to_ship'`,
    ).bind(code, t, t, row.number).run()
    return
  }

  const stage = STAGE_OF[code]
  const moves = stage !== undefined && RANK[stage] > (RANK[row.status] ?? 0)
  if (!moves) {
    // A late update for an earlier stage (say "ofd" after "delivered") is kept in the history only.
    const behind = stage !== undefined && RANK[stage] < (RANK[row.status] ?? 0)
    await env.DB.prepare(`UPDATE orders SET ${behind ? '' : 'shipment_status = ?, '}shipment_updated_at = ? WHERE number = ?`)
      .bind(...(behind ? [t, row.number] : [code, t, row.number])).run()
    return
  }
  // Only the update that changes the status sends the email, even if Shadowfax repeats itself.
  const changed = await env.DB.prepare(
    `UPDATE orders SET status = ?, shipment_status = ?, shipment_updated_at = ?, updated_at = ?,
       shipped_at = CASE WHEN ? IN ('shipped', 'out_for_delivery', 'delivered') THEN COALESCE(shipped_at, ?) ELSE shipped_at END,
       delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE delivered_at END
     WHERE number = ? AND status = ? RETURNING number`,
  ).bind(stage, code, t, t, stage, t, stage, t, row.number, row.status).first()
  const email = EMAIL_FOR[stage]
  if (!changed || !email || !row.awb) return
  ctx.waitUntil((async () => {
    const customer = JSON.parse(await (await keys(env)).decrypt(row.customer_enc)) as Customer
    await sendEmail(env, customer.email, shipmentEmail(env, email, { number: row.number, name: customer.name, awb: row.awb as string, link: await orderLink(env, row) }))
  })().catch((error) => console.error('Shipment email failed', row.number, error)))
}

// ---------- the booking ----------

function forwardOrder(env: Env, row: OrderRow, customer: Customer, attempt: number): ForwardOrder {
  const items = JSON.parse(row.items_json) as OrderItem[]
  let grams = 0
  let volumetricKg = 0
  for (const item of items) {
    const box = findSku(item.sku)?.product.shipping ?? { weightG: 1000, lengthMm: 203, widthMm: 203, heightMm: 203 }
    grams += box.weightG * item.qty
    // Couriers bill the greater of actual and volumetric weight (L × W × H in cm ÷ 5000).
    volumetricKg += ((box.lengthMm / 10) * (box.widthMm / 10) * (box.heightMm / 10) / 5000) * item.qty
  }
  const address = [customer.line1, customer.line2, customer.landmark ? `Near ${customer.landmark}` : ''].filter(Boolean).join(', ')
  return {
    order_details: {
      // A new ID for each booking, so a re-booking after a cancellation is not taken for a duplicate.
      client_order_id: attempt > 1 ? `${row.number}-${attempt}` : row.number,
      product_value: row.total,
      total_amount: row.total,
      payment_mode: 'prepaid',
      cod_amount: 0,
      actual_weight: Math.round(grams / 10) / 100,
      volumetric_weight: Math.round(volumetricKg * 100) / 100,
      order_service: env.SHADOWFAX_SERVICE ?? 'Regular',
    },
    customer_details: {
      name: customer.name,
      contact: customer.phone,
      address_line_1: address,
      city: customer.city,
      state: customer.state,
      pincode: Number(customer.pin),
    },
    pickup_details: { pickup_type: 'seller', ...pickup(env) },
    return_details: { return_type: 'seller', ...place(env, 'RETURN') },
    product_details: items.map((item) => ({
      // Plain ASCII: Shadowfax's label printer garbles characters such as "·".
      sku_name: `${item.product} lamp - ${item.edition}`,
      sku_id: item.sku,
      price: item.price,
      category: 'Home decor',
      brand: '25.four',
      hsn_code: findSku(item.sku)?.product.hsn ?? '9405',
      invoice_no: row.invoice_no ?? undefined,
      additional_details: { quantity: item.qty },
    })),
  }
}
