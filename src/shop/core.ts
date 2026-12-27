// Shared by the shop pages: the bag (kept in this browser), calls to the API,
// prices from the catalogue and placeholder artwork until product photos exist.

import { MAX_QTY_PER_LINE, findSku, formatRupees, onOffer, shippingFor, type Edition, type Product } from '../../shared/catalogue'

/** Staging takes Razorpay test payments: its pages say so. The live shop never shows this. */
export const PAYMENTS_TEST_MODE = import.meta.env.VITE_SITE_ENV === 'staging'
export const API = (import.meta.env.VITE_API_ORIGIN as string | undefined) ?? 'https://api.25four.com'
export { formatRupees }

// ---------- bag ----------

const BAG_KEY = '25four.bag'
export interface BagLine { sku: string; qty: number }
export interface PricedLine extends BagLine { product: Product; edition: Edition; lineTotal: number }

export function readBag(): BagLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(BAG_KEY) ?? '[]') as BagLine[]
    const lines: BagLine[] = []
    for (const line of Array.isArray(raw) ? raw : []) {
      const found = typeof line?.sku === 'string' ? findSku(line.sku) : null
      const qty = Math.min(MAX_QTY_PER_LINE, Math.max(1, Math.floor(Number(line?.qty) || 0)))
      if (found?.edition.onSale && !lines.some((l) => l.sku === line.sku)) lines.push({ sku: line.sku, qty })
    }
    return lines
  } catch {
    return []
  }
}

function writeBag(lines: BagLine[]): void {
  try { localStorage.setItem(BAG_KEY, JSON.stringify(lines)) } catch { /* private mode: the bag lasts for this page only */ }
  updateBagBadges()
  window.dispatchEvent(new CustomEvent('bag:change'))
}

/** Adds to the bag and returns the quantity now in it (capped at the per-order limit). */
export function addToBag(sku: string, qty: number): number {
  const lines = readBag()
  const line = lines.find((l) => l.sku === sku)
  if (line) line.qty = Math.min(MAX_QTY_PER_LINE, line.qty + qty)
  else lines.push({ sku, qty: Math.min(MAX_QTY_PER_LINE, qty) })
  writeBag(lines)
  return lines.find((l) => l.sku === sku)?.qty ?? 0
}

export function setQty(sku: string, qty: number): void {
  writeBag(readBag().map((l) => (l.sku === sku ? { ...l, qty: Math.min(MAX_QTY_PER_LINE, Math.max(1, qty)) } : l)))
}

export function removeFromBag(sku: string): void {
  writeBag(readBag().filter((l) => l.sku !== sku))
}

export function clearBag(): void {
  writeBag([])
}

export function bagCount(): number {
  return readBag().reduce((sum, l) => sum + l.qty, 0)
}

export function priceBag(lines = readBag()) {
  const priced: PricedLine[] = []
  for (const line of lines) {
    const found = findSku(line.sku)
    if (found) priced.push({ ...line, product: found.product, edition: found.edition, lineTotal: found.edition.price * line.qty })
  }
  const subtotal = priced.reduce((sum, l) => sum + l.lineTotal, 0)
  const shipping = shippingFor(subtotal)
  return { lines: priced, subtotal, shipping, total: subtotal + shipping }
}

/** Shows the number of items on every bag icon in the header. */
export function updateBagBadges(): void {
  const count = bagCount()
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.header-bag')) {
    let badge = link.querySelector<HTMLElement>('.bag-count')
    if (!badge) {
      badge = document.createElement('span')
      badge.className = 'bag-count'
      badge.setAttribute('aria-hidden', 'true')
      link.append(badge)
    }
    badge.textContent = count > 9 ? '9+' : String(count)
    badge.hidden = count === 0
    link.setAttribute('aria-label', count ? `Bag, ${count} item${count === 1 ? '' : 's'}` : 'Bag')
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === BAG_KEY) {
    updateBagBadges()
    window.dispatchEvent(new CustomEvent('bag:change'))
  }
})

// ---------- API ----------

const MESSAGES: Record<string, string> = {
  empty_bag: 'Your bag is empty.',
  unavailable_item: 'Something in your bag is no longer available. Please check your bag.',
  out_of_stock: 'Sorry, a lamp in your bag has just sold out, or there are fewer left than you asked for. Please check your bag.',
  quantity_limit: `You can order up to ${MAX_QTY_PER_LINE} of each edition.`,
  invalid_email: 'Please enter a valid email address.',
  invalid_phone: 'Please enter a 10-digit Indian mobile number.',
  invalid_pin: 'Please enter a 6-digit PIN code.',
  pin_not_serviceable: "Sorry, we can't deliver to this PIN code yet. Please check it, or write to support@25four.com and we'll try to help.",
  shipment_refused: 'Shadowfax did not accept this shipment.',
  shipping_not_configured: 'Shipping is not set up on this server yet.',
  invalid_gstin: 'That GSTIN does not look right. Please check it, or leave it empty.',
  missing_name: 'Please enter the name for delivery.',
  missing_line1: 'Please enter your house or flat and street.',
  missing_city: 'Please enter your city.',
  missing_state: 'Please choose your state.',
  payments_not_configured: 'Payments are not switched on yet. Please try again soon.',
  payment_provider_error: 'We could not reach the payment service. Please try again.',
  payment_not_verified: 'We could not confirm that payment. If money was taken, it will be refunded automatically.',
  payment_mismatch: 'That payment did not match your order. If money was taken, it will be refunded.',
  rate_limited: 'Too many tries from this connection. Please wait a while and try again.',
  order_not_found: 'We could not find that order. Please use the link in your confirmation email.',
  signed_out: 'Please sign in.',
  not_admin: 'This account cannot open the admin page.',
  network: 'We could not reach 25.four. Check your connection and try again.',
}
export const errorMessage = (code: string) => MESSAGES[code] ?? 'Something went wrong. Please try again.'

export class ApiError extends Error {
  readonly status: number
  constructor(code: string, status: number) { super(code); this.status = status }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('network', 0)
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new ApiError(data.error ?? 'server_error', response.status)
  return data
}

// ---------- display ----------

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** Placeholder artwork: the Kaman arches in the edition's ink on a pale wash. Replaced by photos later. */
export function artwork(edition: Edition, className = ''): string {
  return `<div class="shop-art ${className}" style="--ink:${edition.color}" role="img" aria-label="Kaman, ${escapeHtml(edition.name)} edition"><span></span></div>`
}

export function formatDate(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
}

/** Selling price, with the MRP struck through when the edition is on offer. */
export function priceHtml(edition: Edition): string {
  const now = formatRupees(edition.price)
  if (!onOffer(edition)) return now
  return `${now} <del class="mrp"><span class="visually-hidden">MRP </span>${formatRupees(edition.mrp)}</del>`
}

// Admin hint: set when the signed-in account is an admin, so the header can
// show an Orders link. Only a hint for the menu; the server checks every
// admin request itself.
const ADMIN_KEY = '25four.admin'
export function setAdminHint(isAdmin: boolean): void {
  try {
    if (isAdmin) localStorage.setItem(ADMIN_KEY, '1')
    else localStorage.removeItem(ADMIN_KEY)
  } catch { /* storage blocked */ }
  showAdminLinks()
}
export function hasAdminHint(): boolean {
  try { return localStorage.getItem(ADMIN_KEY) === '1' } catch { return false }
}
/** Adds or removes the Orders link beside the account and bag icons. */
export function showAdminLinks(): void {
  const actions = document.querySelector('.legal-header .header-actions')
  if (!actions) return
  const existing = actions.querySelector('.header-admin')
  if (!hasAdminHint()) { existing?.remove(); return }
  if (existing) return
  const link = document.createElement('a')
  link.className = 'header-admin'
  link.href = '/admin/'
  link.textContent = 'Orders'
  if (location.pathname.startsWith('/admin')) link.setAttribute('aria-current', 'page')
  actions.prepend(link)
}

export type StockStatus = { status: 'in_stock' } | { status: 'low'; left: number } | { status: 'sold_out' } | { status: 'off' }

/** Stock per SKU from the inventory sheet, or null when stock is not tracked or unreachable. */
export async function fetchStock(): Promise<Record<string, StockStatus> | null> {
  try {
    const response = await fetch(`${API}/shop/stock`)
    if (!response.ok) return null
    const data = await response.json() as { tracked: boolean; items: Record<string, StockStatus> }
    return data.tracked ? data.items : null
  } catch {
    return null
  }
}
