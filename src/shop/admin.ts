// /admin/: the orders list for 25.four. Open only to the emails in the
// Worker's ADMIN_EMAILS setting, signed in the usual way on /account/.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { API, ApiError, api, errorMessage, escapeHtml, formatDate, formatRupees, setAdminHint } from './core'

const root = document.getElementById('admin') as HTMLElement

interface Customer { email: string; phone: string; name: string; line1: string; line2: string; landmark: string; city: string; state: string; pin: string; gstin: string }
interface Order {
  number: string; status: string; total: number; createdAt: number; paidAt: number | null; invoiceNo: string | null; paymentId: string | null
  awb: string | null; shipmentStatus: string | null; shippedAt: number | null; deliveredAt: number | null
  items: { product: string; edition: string; qty: number; price: number }[]; customer: Customer
}

const LABEL: Record<string, string> = {
  awaiting_payment: 'Awaiting payment', paid: 'Paid · to pack', expired: 'Not paid', packed: 'Packed', ready_to_ship: 'Awaiting pickup',
  shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', returning: 'Returning', returned: 'Returned', lost: 'Lost',
  cancelled: 'Cancelled', refunded: 'Refunded',
}
const FILTERS: [string, string][] = [['', 'All'], ['paid', 'To pack'], ['ready_to_ship', 'Awaiting pickup'], ['shipped', 'Shipped'], ['awaiting_payment', 'Awaiting payment'], ['expired', 'Not paid']]
const STAGING = import.meta.env.VITE_SITE_ENV === 'staging'
const SIMULATE: [string, string][] = [['picked', 'Picked up'], ['ofd', 'Out for delivery'], ['delivered', 'Delivered'], ['rto', 'Returning']]

/** POST to an admin action. Unlike api(), it keeps the courier's own reason when it refuses. */
async function action<T>(path: string, body: unknown = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error(errorMessage('network'))
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; detail?: string }
  if (!response.ok) throw new Error(data.detail ? `${errorMessage(data.error ?? '')} ${data.detail}`.trim() : errorMessage(data.error ?? 'server_error'))
  return data
}

function shippingPanel(o: Order): string {
  const buttons: string[] = []
  if (o.status === 'paid') buttons.push('<button type="button" class="btn-primary btn-inline" data-act="ship">Ready to ship</button>')
  if (o.status === 'ready_to_ship') {
    buttons.push('<button type="button" class="btn-primary btn-inline" data-act="label">Print label</button>')
    buttons.push('<button type="button" class="btn-secondary" data-act="cancel-shipment">Cancel shipment</button>')
  }
  if (o.awb) buttons.push('<button type="button" class="btn-secondary" data-act="refresh-tracking">Refresh tracking</button>')
  const simulate = STAGING && o.awb
    ? `<p class="admin-simulate"><span class="muted">Staging only, play a Shadowfax update:</span> ${SIMULATE.map(([code, label]) => `<button type="button" class="btn-secondary" data-simulate="${code}">${label}</button>`).join(' ')}</p>`
    : ''
  if (!buttons.length && !o.awb) return ''
  return `
    <h3>Shipping</h3>
    ${o.awb ? `<p>Shadowfax AWB <b>${escapeHtml(o.awb)}</b>${o.shipmentStatus ? ` · ${escapeHtml(o.shipmentStatus.replace(/_/g, ' '))}` : ''}${o.shippedAt ? `<br><span class="muted">Picked up ${formatDate(o.shippedAt)}</span>` : ''}${o.deliveredAt ? `<br><span class="muted">Delivered ${formatDate(o.deliveredAt)}</span>` : ''}</p>` : ''}
    ${o.status === 'paid' ? '<p class="muted">Pack the lamp first. Ready to ship books the Shadowfax pickup from the studio and gives you the label to stick on the box.</p>' : ''}
    <p class="order-actions">${buttons.join('')}</p>
    ${simulate}
    <div id="ship-alert" aria-live="polite"></div>`
}
let filter = new URLSearchParams(location.search).get('status') ?? ''

async function list(): Promise<void> {
  let orders: Order[]
  try {
    orders = (await api<{ orders: Order[] }>(`/admin/orders${filter ? `?status=${filter}` : ''}`)).orders
  } catch (error) {
    const code = error instanceof ApiError ? error.message : 'network'
    if (code === 'signed_out' || code === 'not_admin') setAdminHint(false)
    root.innerHTML = code === 'signed_out'
      ? `<p class="lead">Sign in with the admin account to see orders.</p><p><a class="btn-primary btn-inline" href="/account/">Sign in</a></p>`
      : `<p class="account-alert" role="alert">${escapeHtml(errorMessage(code))}</p>`
    return
  }
  const paidToday = orders.filter((o) => o.status === 'paid').length
  root.innerHTML = `
    <div class="admin-bar">
      <nav class="admin-filters" aria-label="Filter orders">${FILTERS.map(([v, l]) => `<button type="button" data-filter="${v}" ${v === filter ? 'aria-pressed="true"' : 'aria-pressed="false"'}>${l}</button>`).join('')}</nav>
      <p class="muted">${orders.length} order${orders.length === 1 ? '' : 's'}${paidToday ? ` · ${paidToday} to pack` : ''}</p>
    </div>
    ${orders.length ? `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th></tr></thead>
      <tbody>${orders.map((o) => `
        <tr data-number="${o.number}" tabindex="0">
          <td>${o.number}</td>
          <td>${formatDate(o.createdAt)}</td>
          <td>${escapeHtml(o.customer.name)}<br><span class="muted">${escapeHtml(o.customer.city)} ${escapeHtml(o.customer.pin)}</span></td>
          <td>${o.items.map((i) => `${escapeHtml(i.edition)}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join(', ')}</td>
          <td>${formatRupees(o.total)}</td>
          <td><span class="status status-${o.status}">${LABEL[o.status] ?? o.status}</span></td>
        </tr>`).join('')}</tbody></table></div>` : '<p class="lead">No orders here yet.</p>'}
    <div id="admin-detail"></div>`
  root.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.filter ?? ''
    history.replaceState(null, '', filter ? `?status=${filter}` : location.pathname)
    void list()
  }))
  root.querySelectorAll<HTMLTableRowElement>('tr[data-number]').forEach((tr) => {
    const open = () => void detail(tr.dataset.number as string)
    tr.addEventListener('click', open)
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open() })
  })
}

async function detail(number: string, scroll = true): Promise<void> {
  const holder = root.querySelector('#admin-detail') as HTMLElement
  const { order: o, events, link } = await api<{ order: Order; events: { at: number; type: string; detail: string | null }[]; link: string }>(`/admin/orders/${number}`)
  const c = o.customer
  holder.innerHTML = `
    <section class="admin-detail" aria-label="Order ${o.number}">
      <h2>${o.number} <span class="status status-${o.status}">${LABEL[o.status] ?? o.status}</span></h2>
      <div class="order-facts">
        <div><h3>Ship to</h3><p>${[c.name, c.line1, c.line2, c.landmark && `Near ${c.landmark}`, `${c.city}, ${c.state} ${c.pin}`].filter(Boolean).map((l) => escapeHtml(l as string)).join('<br>')}</p></div>
        <div><h3>Contact</h3><p><a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a><br><a href="tel:+91${escapeHtml(c.phone)}">+91 ${escapeHtml(c.phone)}</a>${c.gstin ? `<br>GSTIN ${escapeHtml(c.gstin)}` : ''}</p></div>
        <div><h3>Payment</h3><p>${formatRupees(o.total)}${o.paidAt ? ` · ${formatDate(o.paidAt)}` : ''}<br><span class="muted">${escapeHtml(o.paymentId ?? 'not paid')}</span>${o.invoiceNo ? `<br>Invoice ${escapeHtml(o.invoiceNo)}` : ''}</p></div>
      </div>
      <p>${o.items.map((i) => `${escapeHtml(i.product)} ${escapeHtml(i.edition)} × ${i.qty} (${formatRupees(i.price)} each)`).join('<br>')}</p>
      <p><a href="${escapeHtml(link)}" target="_blank" rel="noopener">Open the customer's order page${o.invoiceNo ? ' and invoice' : ''}</a></p>
      ${shippingPanel(o)}
      <h3>History</h3>
      <ul class="admin-events">${events.map((e) => `<li><span class="muted">${new Date(e.at * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span> ${escapeHtml(e.type.replace(/_/g, ' '))}${e.detail ? ` · ${escapeHtml(e.detail)}` : ''}</li>`).join('')}</ul>
    </section>`
  wireShipping(holder, o)
  if (scroll) holder.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function wireShipping(holder: HTMLElement, o: Order): void {
  const controls = () => holder.querySelectorAll<HTMLButtonElement>('[data-act], [data-simulate]')
  const say = (text: string, bad = false) => {
    const alert = root.querySelector('#ship-alert')
    if (alert) alert.innerHTML = `<p class="${bad ? 'account-alert' : 'account-fine'}" role="${bad ? 'alert' : 'status'}">${escapeHtml(text)}</p>`
  }
  /** Redraws the list and this order, then shows the note under the buttons. */
  const redraw = async (note: string) => {
    await list()
    await detail(o.number, false)
    say(note)
  }
  const run = (button: HTMLButtonElement, work: () => Promise<void>) => {
    const label = button.textContent
    controls().forEach((b) => { b.disabled = true })
    button.textContent = 'Working…'
    work().catch((error: unknown) => say(error instanceof Error ? error.message : String(error), true)).finally(() => {
      // When the panel was redrawn these buttons are gone; otherwise switch them back on.
      controls().forEach((b) => { b.disabled = false })
      button.textContent = label
    })
  }
  const base = `/admin/orders/${o.number}`
  const handlers: Record<string, () => Promise<void>> = {
    ship: async () => {
      const { awb } = await action<{ awb: string }>(`${base}/ship`)
      await redraw(`Booked with Shadowfax, AWB ${awb}. Print the label and stick it on the box.`)
    },
    label: async () => {
      const tab = window.open('', '_blank') // opened before the wait, so it is not blocked as a pop-up
      try {
        const { url } = await action<{ url: string }>(`${base}/label`)
        if (tab) tab.location.href = url
        else location.href = url
      } catch (error) { tab?.close(); throw error }
    },
    'cancel-shipment': async () => {
      if (!confirm(`Cancel the Shadowfax pickup for ${o.number}? The order goes back to "To pack".`)) return
      await action(`${base}/cancel-shipment`)
      await redraw('Shipment cancelled. The order is back in "To pack".')
    },
    'refresh-tracking': async () => {
      await action(`${base}/refresh-tracking`)
      await redraw('Tracking updated from Shadowfax.')
    },
  }
  holder.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', () => {
    const handler = handlers[b.dataset.act ?? '']
    if (handler) run(b, handler)
  }))
  holder.querySelectorAll<HTMLButtonElement>('[data-simulate]').forEach((b) => b.addEventListener('click', () => run(b, async () => {
    await action(`${base}/simulate-shipment`, { event: b.dataset.simulate })
    await redraw(`Simulated: ${b.textContent ?? ''}.`)
  })))
}

void list()
