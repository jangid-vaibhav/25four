// /order/?n=25F10001&t=…: the order page the confirmation email links to.
// While the payment is being confirmed it checks again every few seconds.
// "Invoice" shows a printable invoice (save it as PDF from the print dialog).
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { findSku, kaman } from '../../shared/catalogue'
import { SELLER } from '../../shared/seller'
import { ApiError, api, artwork, errorMessage, escapeHtml, formatDate, formatRupees } from './core'

const root = document.getElementById('order') as HTMLElement
const params = new URLSearchParams(location.search)
const number = params.get('n') ?? ''
const token = params.get('t') ?? ''

interface Order {
  number: string
  status: string
  items: { sku: string; product: string; edition: string; qty: number; price: number }[]
  subtotal: number
  shipping: number
  total: number
  createdAt: number
  paidAt: number | null
  invoiceNo: string | null
  paymentId: string | null
  awb: string | null
  shipmentStatus: string | null
  shippedAt: number | null
  deliveredAt: number | null
  customer: { email: string; phone: string; name: string; line1: string; line2: string; landmark: string; city: string; state: string; pin: string; gstin: string }
}

const STEPS = ['Placed', 'Paid', 'Packed', 'Shipped', 'Delivered']
const stepIndex = (status: string) => ({ awaiting_payment: 0, paid: 1, packed: 2, ready_to_ship: 2, shipped: 3, out_for_delivery: 3, delivered: 4 } as Record<string, number>)[status] ?? 1

/** The headline and line under it for each stage after payment. */
function heading(o: Order): { title: string; lead: string } {
  switch (o.status) {
    case 'paid': return { title: 'Thank you, your order is confirmed', lead: `We have emailed a receipt to ${escapeHtml(o.customer.email)}. Each lamp is made by hand in Jaipur; we will email you when yours ships.` }
    case 'ready_to_ship': return { title: 'Packed and waiting for pickup', lead: 'Your lamp is packed. Our delivery partner, Shadowfax, will collect it from our studio shortly; we will email you when it leaves.' }
    case 'shipped': return { title: 'On its way', lead: 'Your lamp has left our studio in Jaipur with our delivery partner, Shadowfax.' }
    case 'out_for_delivery': return { title: 'Out for delivery', lead: `The courier will call +91 ${escapeHtml(o.customer.phone)} when they are close.` }
    case 'delivered': return { title: 'Delivered', lead: `Delivered${o.deliveredAt ? ` on ${formatDate(o.deliveredAt)}` : ''}. We hope it brings you warm evenings. If anything is not right, write to us within 7 days.` }
    case 'returning': return { title: 'Coming back to us', lead: 'The courier could not deliver this parcel, so it is on its way back to our studio. We will write to you about delivering it again or a refund.' }
    case 'returned': return { title: 'Returned to us', lead: 'The parcel came back to our studio. We will write to you about delivering it again or a refund.' }
    case 'lost': return { title: 'We are looking into your delivery', lead: 'Our delivery partner has reported a problem with this parcel. We are on it and will write to you shortly.' }
    default: return { title: 'Your order', lead: '' }
  }
}

function address(c: Order['customer']): string {
  return [c.name, c.line1, c.line2, c.landmark && `Near ${c.landmark}`, `${c.city}, ${c.state} ${c.pin}`].filter(Boolean).map((l) => escapeHtml(l as string)).join('<br>')
}

function itemsTable(o: Order): string {
  return `<ul class="summary-lines">${o.items.map((i) => {
    const edition = findSku(i.sku)?.edition ?? kaman.editions[0]
    return `<li>${artwork(edition, 'shop-art-thumb')}<span><b>${escapeHtml(i.product)} ${escapeHtml(i.edition)}</b>${i.qty > 1 ? ` × ${i.qty}` : ''}</span><span>${formatRupees(i.price * i.qty)}</span></li>`
  }).join('')}</ul>
  <dl>
    <div><dt>Subtotal</dt><dd>${formatRupees(o.subtotal)}</dd></div>
    <div><dt>Delivery</dt><dd>${o.shipping ? formatRupees(o.shipping) : 'Free'}</dd></div>
    <div class="order-summary-total"><dt>Total <small>incl. all taxes</small></dt><dd>${formatRupees(o.total)}</dd></div>
  </dl>`
}

function render(o: Order): void {
  if (o.status === 'awaiting_payment') {
    root.innerHTML = `
      <h1>Confirming your payment</h1>
      <p class="lead">Order ${escapeHtml(o.number)}. This usually takes a few seconds; you can keep this page open.</p>
      <div class="order-progress-spinner" aria-hidden="true"></div>
      <p class="account-fine">If you closed the payment window without paying, nothing has been charged and this order will lapse in 20 minutes. Your bag is still saved.</p>`
    return
  }
  if (o.status === 'expired') {
    root.innerHTML = `
      <h1>Payment not received</h1>
      <p class="lead">Order ${escapeHtml(o.number)} was not paid, so it has been closed. Nothing has been charged.</p>
      <p>If money left your account, Razorpay returns it automatically within 5–7 working days. Write to <a href="mailto:support@25four.com">support@25four.com</a> with your order number if you need help.</p>
      <p><a class="btn-primary btn-inline" href="/bag/">Back to your bag</a></p>`
    return
  }
  const step = stepIndex(o.status)
  const head = heading(o)
  const tracking = o.awb && o.status !== 'ready_to_ship'
    ? `<div><h2>Shipping</h2><p>Shadowfax${o.shippedAt ? ` · sent ${formatDate(o.shippedAt)}` : ''}<br><span class="muted">Tracking number ${escapeHtml(o.awb)}</span></p></div>`
    : ''
  root.innerHTML = `
    <p class="product-eyebrow">Order ${escapeHtml(o.number)}</p>
    <h1>${head.title}</h1>
    <p class="lead">${head.lead}</p>
    ${['returning', 'returned', 'lost'].includes(o.status) ? '' : `<ol class="order-steps" aria-label="Order progress">${STEPS.map((s, i) => `<li class="${i <= step ? 'done' : ''}" ${i === step ? 'aria-current="step"' : ''}>${s}</li>`).join('')}</ol>`}
    <section class="order-summary order-detail" aria-label="Items">${itemsTable(o)}</section>
    <div class="order-facts">
      <div><h2>Delivering to</h2><p>${address(o.customer)}</p></div>
      <div><h2>Contact</h2><p>${escapeHtml(o.customer.email)}<br>+91 ${escapeHtml(o.customer.phone)}</p></div>
      <div><h2>Paid</h2><p>${o.paidAt ? formatDate(o.paidAt) : ''}<br><span class="muted">Payment ${escapeHtml(o.paymentId ?? '')}</span></p></div>
      ${tracking}
    </div>
    <p class="order-actions">
      ${o.invoiceNo ? '<button type="button" class="btn-secondary" id="show-invoice">Invoice</button>' : ''}
      <a class="btn-secondary" href="mailto:support@25four.com?subject=${encodeURIComponent(`Order ${o.number}`)}">Get help</a>
    </p>
    <div id="invoice"></div>`
  root.querySelector('#show-invoice')?.addEventListener('click', () => showInvoice(o))
  if (params.get('invoice') === '1') showInvoice(o)
}

/** Splits a GST-inclusive amount (in rupees) into taxable value and tax, to the paisa. */
function splitGst(gross: number, rate: number): { taxable: number; tax: number } {
  const taxable = Math.round((gross * 100) / (1 + rate / 100)) / 100
  return { taxable, tax: Math.round((gross - taxable) * 100) / 100 }
}
const money = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Whole rupees in words, Indian style (lakh, crore): 1599 → "One Thousand Five Hundred Ninety Nine". */
function rupeesInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`)
  const three = (n: number) => [n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ')
  let n = Math.round(amount)
  if (n === 0) return 'Zero'
  const parts: string[] = []
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand']] as const) {
    if (n >= size) { parts.push(`${two(Math.floor(n / size)) || three(Math.floor(n / size))} ${name}`); n %= size }
  }
  if (n) parts.push(three(n))
  return parts.join(' ')
}

// The site's wordmark (studio mark + 25.four), inline so it always prints.
const WORDMARK = '<div class="inv-wordmark" aria-label="25.four"><svg viewBox="0 0 85.64 25.1" aria-hidden="true"><path d="M16.81 0H45.72L28.9 25.1H0Z"/><path d="M56.74 0H85.64L68.83 25.1H39.92Z"/></svg><span>25.<b>four</b></span></div>'

function showInvoice(o: Order): void {
  const holder = root.querySelector('#invoice') as HTMLElement
  const taxInvoice = Boolean(SELLER.gstin)
  const intraState = o.customer.state === SELLER.state
  const rate = kaman.gstRate
  const lines = o.items.map((i) => ({ label: `${i.product} table lamp, ${i.edition} edition`, hsn: kaman.hsn, qty: i.qty, rate: i.price, amount: i.price * i.qty }))
  if (o.shipping) lines.push({ label: 'Delivery', hsn: '9965', qty: 1, rate: o.shipping, amount: o.shipping })
  const { taxable, tax } = splitGst(o.total, rate)
  const num = (v: number) => money(v).slice(1)
  const field = (label: string, value: string) => `<div><div class="inv-label">${label}</div><div class="inv-value">${value}</div></div>`
  const sum = (label: string, value: string) => `<div class="inv-sum"><span>${label}</span><span>${value}</span></div>`
  const c = o.customer
  const paidOn = o.paidAt ? formatDate(o.paidAt) : ''
  holder.innerHTML = `
    <article class="inv" aria-label="Invoice">
      <div class="inv-head">${WORDMARK}<div class="inv-title">${taxInvoice ? 'Tax invoice' : 'Invoice'}</div></div>
      <div class="inv-meta">
        ${field('Invoice number', escapeHtml(o.invoiceNo ?? ''))}
        ${field('Date', paidOn)}
        ${field('Order number', escapeHtml(o.number))}
        ${field('Amount paid', money(o.total))}
      </div>
      <div class="inv-parties">
        <div>
          <div class="inv-label">Billed to</div>
          <div class="inv-name">${escapeHtml(c.name)}</div>
          <div class="inv-soft">${[c.line1, c.line2, c.landmark && `Near ${c.landmark}`, `${c.city}, ${c.state} ${c.pin}`].filter(Boolean).map((l) => escapeHtml(l as string)).join('<br>')}</div>
          <div class="inv-plain">+91 ${escapeHtml(c.phone)}<br>${escapeHtml(c.email)}${c.gstin ? `<br>GSTIN ${escapeHtml(c.gstin)}` : ''}</div>
          <div class="inv-label inv-gap">Place of supply</div>
          <div class="inv-value">${escapeHtml(c.state)}</div>
        </div>
        <div>
          <div class="inv-label">From</div>
          <div class="inv-name">${escapeHtml(SELLER.name)}</div>
          <div class="inv-soft">${escapeHtml(SELLER.legalName)}, proprietor<br>${SELLER.address.map(escapeHtml).join('<br>')}<br>${escapeHtml(SELLER.phone)}&nbsp;&nbsp; ${escapeHtml(SELLER.email)}</div>
          ${taxInvoice ? `<div class="inv-plain">GSTIN ${escapeHtml(SELLER.gstin)}</div>` : ''}
        </div>
      </div>
      <table class="inv-lines">
        <thead><tr><th>Description</th><th>HSN</th><th>Qty</th><th>Rate</th><th>Amount (₹)</th></tr></thead>
        <tbody>${lines.map((l) => `<tr><td>${escapeHtml(l.label)}</td><td>${l.hsn}</td><td>${l.qty}</td><td>${num(l.rate)}</td><td>${num(l.amount)}</td></tr>`).join('')}</tbody>
      </table>
      <div class="inv-sums">
        <div>
          <div class="inv-label">Amount in words</div>
          <div class="inv-value">Rupees ${rupeesInWords(o.total)} Only</div>
          <div class="inv-label inv-gap">Payment</div>
          <div class="inv-value">Paid online through Razorpay on ${paidOn}</div>
          <div class="inv-soft">Payment ID ${escapeHtml(o.paymentId ?? '')}</div>
        </div>
        <div>
          ${sum('Subtotal', num(o.subtotal))}
          ${sum('Delivery', o.shipping ? num(o.shipping) : 'Free')}
          ${taxInvoice ? sum('Taxable value', num(taxable)) + (intraState ? sum(`CGST ${rate / 2}%`, num(tax / 2)) + sum(`SGST ${rate / 2}%`, num(tax / 2)) : sum(`IGST ${rate}%`, num(tax))) : ''}
          <div class="inv-total"><span>Total</span><span>${money(o.total)}</span></div>
        </div>
      </div>
      <div class="inv-foot">
        <div>
          <div class="inv-label">Terms</div>
          <div class="inv-small">${taxInvoice ? 'GST is shown separately above.' : 'Supplier not registered under GST. Prices include all applicable taxes.'}<br>Returns and warranty: 25four.com/shipping-returns and 25four.com/warranty-care.</div>
        </div>
        <div class="inv-sign">
          <div class="inv-value">For 25.four</div>
          <div class="inv-seal"><img src="/invoice-signature.png" alt="" onerror="this.remove()"></div>
          <div class="inv-signatory">Authorised signatory</div>
        </div>
      </div>
      <div class="inv-note">Computer-generated invoice. Questions? support@25four.com · ${escapeHtml(SELLER.phone)}</div>
    </article>
    <p class="invoice-print"><button type="button" class="btn-primary btn-inline" id="print-invoice">Print or save as PDF</button></p>`
  holder.querySelector('#print-invoice')?.addEventListener('click', () => window.print())
  holder.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function load(attempt = 0): Promise<void> {
  if (!/^25F\d{5,9}$/.test(number)) {
    root.innerHTML = `<h1>Order not found</h1><p class="lead">${escapeHtml(errorMessage('order_not_found'))}</p>`
    return
  }
  try {
    const { order } = await api<{ order: Order }>(`/shop/orders/${number}?t=${encodeURIComponent(token)}`)
    render(order)
    // Keep checking while payment is confirmed: every 3 seconds for 2 minutes, then every 20 seconds.
    if (order.status === 'awaiting_payment') setTimeout(() => void load(attempt + 1), attempt < 40 ? 3000 : 20_000)
  } catch (error) {
    const code = error instanceof ApiError ? error.message : 'network'
    root.innerHTML = `<h1>${code === 'order_not_found' ? 'Order not found' : 'Something went wrong'}</h1><p class="lead">${escapeHtml(errorMessage(code))}</p>`
  }
}

void load()
