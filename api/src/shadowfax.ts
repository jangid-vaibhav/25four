// Shadowfax forward-delivery API (https://developer.shadowfax.in/docs/forward-logistics).
// Staging and production differ only in the base URL and the token:
//   SHADOWFAX_API    https://dale.staging.shadowfax.in/api (staging) or https://dale.shadowfax.in/api
//   SHADOWFAX_TOKEN  secret; until it is set, shipping is off and the shop works as before.
// Shadowfax answers most refusals with HTTP 200 and "message": "Failure", so
// every call checks the message, not just the status code.
import { HttpError, type Env } from './http'

const PRODUCTION_API = 'https://dale.shadowfax.in/api'

export function shippingConfigured(env: Env): boolean {
  return Boolean(env.SHADOWFAX_TOKEN)
}

async function call<T>(env: Env, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (!env.SHADOWFAX_TOKEN) throw new HttpError(503, 'shipping_not_configured')
  const response = await fetch(`${env.SHADOWFAX_API ?? PRODUCTION_API}${path}`, {
    method,
    headers: {
      Authorization: `Token ${env.SHADOWFAX_TOKEN}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data: unknown
  try { data = JSON.parse(text) } catch { data = null }
  if (!response.ok) {
    console.error('Shadowfax error', method, path, response.status, text.slice(0, 500))
    throw new ShadowfaxError(response.status, failureText(data) ?? `HTTP ${response.status}`)
  }
  return data as T
}

export class ShadowfaxError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** The human-readable reason in a Shadowfax "Failure" answer. */
function failureText(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const errors = (data as { errors?: unknown }).errors ?? (data as { responseMsg?: unknown }).responseMsg ?? (data as { message?: unknown }).message
  if (typeof errors === 'string') return errors
  if (Array.isArray(errors)) return errors.map(String).join('; ')
  if (errors && typeof errors === 'object') return Object.entries(errors).map(([k, v]) => `${k}: ${String(v)}`).join('; ')
  return null
}

/** Shadowfax delivers to this PIN code with our service tier (Regular unless SHADOWFAX_SERVICE says otherwise). */
export async function deliversTo(env: Env, pin: string): Promise<boolean> {
  const tier = env.SHADOWFAX_SERVICE ?? 'Regular'
  const data = await call<{ code: number | string; services?: string[] }[]>(env, 'GET',
    `/v1/clients/serviceability/?service=customer_delivery&pincodes=${pin}`)
  const entry = Array.isArray(data) ? data.find((row) => String(row.code) === pin) : undefined
  return Boolean(entry?.services?.includes(tier))
}

export const LEGS = ['seller_pickup', 'seller_delivery', 'customer_delivery'] as const

/** The service tiers Shadowfax offers at each PIN code, for each leg of a seller-pickup (Marketplace) shipment. */
export async function serviceLegs(env: Env, pins: string[]): Promise<Record<string, Record<string, string[]>>> {
  const out: Record<string, Record<string, string[]>> = {}
  for (const pin of pins) out[pin] = {}
  for (const leg of LEGS) {
    const data = await call<{ code: number | string; services?: string[] }[]>(env, 'GET',
      `/v1/clients/serviceability/?service=${leg}&pincodes=${pins.join(',')}&count=${pins.length}`)
    for (const pin of pins) out[pin][leg] = (Array.isArray(data) ? data.find((row) => String(row.code) === pin)?.services : undefined) ?? []
  }
  return out
}

export interface ForwardOrder {
  order_details: Record<string, unknown>
  customer_details: Record<string, unknown>
  pickup_details: Record<string, unknown>
  return_details: Record<string, unknown>
  product_details: Record<string, unknown>[]
}

/** Books a pickup. Returns the AWB (tracking number) Shadowfax assigns. */
export async function placeOrder(env: Env, order: ForwardOrder): Promise<string> {
  const data = await call<{ message?: string; data?: { awb_number?: string }; AWB?: string }>(env, 'POST', '/v3/clients/orders/', order)
  if (data.message === 'Success' && data.data?.awb_number) return data.data.awb_number
  // A repeat of the same order ID within a few minutes returns the existing AWB.
  if (data.AWB) return data.AWB
  throw new ShadowfaxError(200, failureText(data) ?? 'Shadowfax refused the order')
}

/** A printable label (PDF) for a booked shipment; the link works for 2 days. */
export async function labelUrl(env: Env, awb: string): Promise<string> {
  const data = await call<{ message?: string; data?: { label_url?: string } }>(env, 'POST', '/client/generate_label/', { awb_number: awb, file_type: 'pdf' })
  if (data.message === 'Success' && data.data?.label_url) return data.data.label_url
  throw new ShadowfaxError(200, failureText(data) ?? 'No label returned')
}

/** Cancels a booking. Before pickup it is cancelled at once. */
export async function cancelOrder(env: Env, awb: string, remarks: string): Promise<void> {
  const data = await call<{ responseCode?: number; message?: string }>(env, 'POST', '/v3/clients/orders/cancel/', { request_id: awb, cancel_remarks: remarks })
  if (data.responseCode === 200 || data.message === 'Success') return
  throw new ShadowfaxError(200, failureText(data) ?? 'Cancellation refused')
}

export interface TrackingEvent { status_id: string; status?: string; created?: string; location?: string; remarks?: string }

/** Current status and history of a shipment. */
export async function track(env: Env, awb: string): Promise<{ status: string; display: string; events: TrackingEvent[] }> {
  const data = await call<{ message?: string; order_details?: { status?: string; status_display?: string }; tracking_details?: TrackingEvent[] }>(
    env, 'GET', `/v4/clients/orders/${encodeURIComponent(awb)}/track/`)
  if (data.message !== 'Success' || !data.order_details?.status) throw new ShadowfaxError(200, failureText(data) ?? 'No tracking returned')
  return { status: data.order_details.status, display: data.order_details.status_display ?? data.order_details.status, events: data.tracking_details ?? [] }
}

/**
 * Whether Shadowfax delivers to a PIN code, remembered for a day. null when
 * shipping is not set up or Shadowfax could not be asked: the shop then lets
 * the order through rather than turn a customer away over a hiccup.
 */
export async function cachedDeliverable(env: Env, pin: string): Promise<boolean | null> {
  if (!shippingConfigured(env) || !/^[1-9]\d{5}$/.test(pin)) return null
  const cache = (caches as unknown as { default: Cache }).default
  const key = new Request(`https://pincode-cache.25four.internal/${env.SITE_ENV ?? 'production'}/${pin}`)
  const hit = await cache.match(key)
  if (hit) return (await hit.json() as { ok: boolean }).ok
  try {
    const ok = await deliversTo(env, pin)
    await cache.put(key, new Response(JSON.stringify({ ok }), { headers: { 'Cache-Control': 'max-age=86400' } }))
    return ok
  } catch (error) {
    console.error('Shadowfax PIN check failed', pin, error)
    return null
  }
}
