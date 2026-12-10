// Razorpay: create orders, fetch and capture payments, check signatures.
// https://razorpay.com/docs/api/orders/  https://razorpay.com/docs/api/payments/

import { hmacHex, safeEqual } from './crypto'
import { HttpError, type Env } from './http'

export interface RzpOrder { id: string; amount: number; currency: string; receipt: string; status: string }
export interface RzpPayment {
  id: string
  order_id: string
  amount: number
  currency: string
  /** created, authorized, captured, refunded or failed */
  status: string
  method?: string
  error_description?: string | null
}

function base(env: Env): string {
  // A mock API is allowed only in local development.
  return env.DEV_MODE === '1' && env.RAZORPAY_API ? env.RAZORPAY_API : 'https://api.razorpay.com'
}

export function paymentsConfigured(env: Env): boolean {
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET)
}

async function call<T>(env: Env, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (!paymentsConfigured(env)) throw new HttpError(503, 'payments_not_configured')
  const response = await fetch(`${base(env)}/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    console.error('Razorpay error', method, path, response.status, await response.text())
    throw new HttpError(502, 'payment_provider_error')
  }
  return response.json() as Promise<T>
}

/** Creates the Razorpay order for an exact amount, in rupees. Payments on it are captured automatically. */
export function createRzpOrder(env: Env, rupees: number, receipt: string): Promise<RzpOrder> {
  return call<RzpOrder>(env, 'POST', '/orders', {
    amount: rupees * 100,
    currency: 'INR',
    receipt,
    payment_capture: 1,
    notes: { order: receipt },
  })
}

export function fetchPayment(env: Env, paymentId: string): Promise<RzpPayment> {
  if (!/^pay_[A-Za-z0-9]{6,32}$/.test(paymentId)) throw new HttpError(400, 'bad_payment')
  return call<RzpPayment>(env, 'GET', `/payments/${paymentId}`)
}

export function capturePayment(env: Env, payment: RzpPayment): Promise<RzpPayment> {
  return call<RzpPayment>(env, 'POST', `/payments/${payment.id}/capture`, { amount: payment.amount, currency: payment.currency })
}

export async function orderPayments(env: Env, rzpOrderId: string): Promise<RzpPayment[]> {
  const result = await call<{ items: RzpPayment[] }>(env, 'GET', `/orders/${rzpOrderId}/payments`)
  return result.items ?? []
}

/** Checkout's handler signature: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export async function checkoutSignatureValid(env: Env, rzpOrderId: string, paymentId: string, signature: string): Promise<boolean> {
  if (!env.RAZORPAY_KEY_SECRET || typeof signature !== 'string') return false
  return safeEqual(await hmacHex(env.RAZORPAY_KEY_SECRET, `${rzpOrderId}|${paymentId}`), signature)
}

/** Webhook signature: HMAC-SHA256 of the raw body with the webhook secret. */
export async function webhookSignatureValid(env: Env, rawBody: string, signature: string | null): Promise<boolean> {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false
  return safeEqual(await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature)
}
