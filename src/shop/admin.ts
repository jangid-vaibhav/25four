// /admin/: the orders list for 25.four. Open only to the emails in the
// Worker's ADMIN_EMAILS setting, signed in the usual way on /account/.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { ApiError, api, errorMessage, escapeHtml, formatDate, formatRupees, setAdminHint } from './core'

const root = document.getElementById('admin') as HTMLElement

interface Customer { email: string; phone: string; name: string; line1: string; line2: string; landmark: string; city: string; state: string; pin: string; gstin: string }
interface Order {
  number: string; status: string; total: number; createdAt: number; paidAt: number | null; invoiceNo: string | null; paymentId: string | null
  items: { product: string; edition: string; qty: number; price: number }[]; customer: Customer
}

const LABEL: Record<string, string> = { awaiting_payment: 'Awaiting payment', paid: 'Paid · to pack', expired: 'Not paid', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' }
const FILTERS: [string, string][] = [['', 'All'], ['paid', 'To pack'], ['awaiting_payment', 'Awaiting payment'], ['expired', 'Not paid']]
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

async function detail(number: string): Promise<void> {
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
      <h3>History</h3>
      <ul class="admin-events">${events.map((e) => `<li><span class="muted">${new Date(e.at * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span> ${escapeHtml(e.type.replace(/_/g, ' '))}${e.detail ? ` · ${escapeHtml(e.detail)}` : ''}</li>`).join('')}</ul>
    </section>`
  holder.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

void list()
