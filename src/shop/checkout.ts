// /checkout/: contact and delivery details on our own page, then Razorpay's
// popup only for the payment. The server prices the order; this page never
// sends a price. After paying, the server checks the payment with Razorpay
// before the order counts as paid.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { PAYMENTS_TEST_MODE } from '../../shared/catalogue'
import { ApiError, api, artwork, clearBag, errorMessage, escapeHtml, formatRupees, priceBag, readBag } from './core'

const root = document.getElementById('checkout') as HTMLElement
const DETAILS_KEY = '25four.details'

const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal']

/** Which field to point at for each error the server can return. */
const FIELD_FOR: Record<string, string> = {
  invalid_email: 'email', invalid_phone: 'phone', missing_name: 'name', invalid_name: 'name', missing_line1: 'line1', invalid_line1: 'line1',
  invalid_line2: 'line2', invalid_landmark: 'landmark', missing_city: 'city', invalid_city: 'city', missing_state: 'state', invalid_state: 'state',
  invalid_pin: 'pin', pin_not_serviceable: 'pin', invalid_gstin: 'gstin',
}

interface Details { email: string; phone: string; name: string; line1: string; line2: string; landmark: string; city: string; state: string; pin: string; gstin: string }
interface Started {
  number: string
  token: string
  total: number
  razorpay: { key: string; orderId: string; amount: number; currency: string; prefill: Record<string, string> }
}

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open(): void; on(event: string, fn: (r: unknown) => void): void } }
}

function savedDetails(): Partial<Details> {
  try { return JSON.parse(localStorage.getItem(DETAILS_KEY) ?? '{}') as Partial<Details> } catch { return {} }
}

const field = (id: keyof Details, label: string, attrs: string, value: string, hint = '') => `
  <div class="field field-${id}">
    <label for="${id}">${label}</label>
    <input id="${id}" name="${id}" ${attrs} value="${escapeHtml(value)}" />
    ${hint ? `<p class="field-hint">${hint}</p>` : ''}
  </div>`

function render(): void {
  const bag = priceBag()
  if (!bag.lines.length) {
    root.innerHTML = `<p class="lead">Your bag is empty.</p><p><a class="btn-primary btn-inline" href="/shop/">Shop Kaman</a></p>`
    return
  }
  const d = savedDetails()
  root.innerHTML = `
    <div class="shop-columns">
      <form class="checkout-form account-form" novalidate>
        <div id="checkout-alert"></div>
        ${PAYMENTS_TEST_MODE ? '<p class="test-mode-note"><strong>Test mode.</strong> The shop is not open yet. No real money is taken: pay with a Razorpay test card, and no lamp is sent.</p>' : ''}
        <h2>Contact</h2>
        <div class="field-row">
          ${field('email', 'Email', 'type="email" autocomplete="email" required maxlength="254"', d.email ?? '', 'For your receipt and delivery updates.')}
          ${field('phone', 'Mobile number', 'type="tel" autocomplete="tel-national" inputmode="numeric" required maxlength="14" placeholder="10 digits"', d.phone ?? '', 'The courier calls this number.')}
        </div>
        <h2>Delivery address</h2>
        ${field('name', 'Full name', 'autocomplete="name" required maxlength="80"', d.name ?? '')}
        ${field('line1', 'House or flat, building, street', 'autocomplete="address-line1" required maxlength="120"', d.line1 ?? '')}
        ${field('line2', 'Area or locality <span>(optional)</span>', 'autocomplete="address-line2" maxlength="120"', d.line2 ?? '')}
        ${field('landmark', 'Landmark <span>(optional)</span>', 'maxlength="80"', d.landmark ?? '')}
        <div class="field-row field-row-3">
          ${field('pin', 'PIN code', 'autocomplete="postal-code" inputmode="numeric" required maxlength="6" pattern="[1-9][0-9]{5}"', d.pin ?? '')}
          ${field('city', 'City', 'autocomplete="address-level2" required maxlength="60"', d.city ?? '')}
          <div class="field field-state">
            <label for="state">State</label>
            <select id="state" name="state" autocomplete="address-level1" required>
              <option value="">Choose</option>
              ${STATES.map((s) => `<option ${s === d.state ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <p class="pin-status" id="pin-status" aria-live="polite"></p>
        <details class="gst-box" ${d.gstin ? 'open' : ''}>
          <summary>Add a GSTIN for a business invoice</summary>
          ${field('gstin', 'GSTIN', 'maxlength="15" autocapitalize="characters" spellcheck="false"', d.gstin ?? '')}
        </details>
        <label class="account-check account-check-signin"><input type="checkbox" id="remember" ${localStorage.getItem(DETAILS_KEY) !== null || !Object.keys(d).length ? 'checked' : ''} /><span>Remember these details on this device</span></label>
        <button type="submit" class="btn-primary pay-button">Pay ${formatRupees(bag.total)}</button>
        <p class="account-fine">Payment by UPI, card, netbanking or wallet, handled securely by Razorpay. By paying you agree to our <a href="/terms/">terms</a> and <a href="/shipping-returns/">returns policy</a>.</p>
      </form>
      <aside class="order-summary" aria-label="Order summary">
        <h2>Your order</h2>
        <ul class="summary-lines">${bag.lines.map((l) => `
          <li>${artwork(l.edition, 'shop-art-thumb')}<span><b>${escapeHtml(l.product.name)} ${escapeHtml(l.edition.name)}</b>${l.qty > 1 ? ` × ${l.qty}` : ''}</span><span>${formatRupees(l.lineTotal)}</span></li>`).join('')}
        </ul>
        <dl>
          <div><dt>Subtotal</dt><dd>${formatRupees(bag.subtotal)}</dd></div>
          <div><dt>Delivery</dt><dd>${bag.shipping ? formatRupees(bag.shipping) : 'Free'}</dd></div>
          <div class="order-summary-total"><dt>Total <small>incl. all taxes</small></dt><dd>${formatRupees(bag.total)}</dd></div>
        </dl>
        <a class="link-button" href="/bag/">Edit bag</a>
      </aside>
    </div>`

  const form = root.querySelector('form') as HTMLFormElement
  form.addEventListener('submit', (e) => { e.preventDefault(); void pay(form) })
  const pinInput = form.querySelector('#pin') as HTMLInputElement
  pinInput.addEventListener('input', () => void checkPin(form))
  if (pinInput.value) void checkPin(form)
  if (!d.email) void prefillFromAccount(form)
}

async function prefillFromAccount(form: HTMLFormElement): Promise<void> {
  try {
    const { user } = await api<{ user: { email: string; name: string | null } }>('/me')
    const email = form.querySelector<HTMLInputElement>('#email')
    const name = form.querySelector<HTMLInputElement>('#name')
    if (email && !email.value) email.value = user.email
    if (name && !name.value && user.name) name.value = user.name
  } catch { /* signed out: nothing to fill */ }
}

function showError(form: HTMLFormElement, code: string): void {
  const alert = form.querySelector('#checkout-alert') as HTMLElement
  alert.innerHTML = `<p class="account-alert" role="alert">${escapeHtml(errorMessage(code))}</p>`
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'))
  const target = FIELD_FOR[code] ? form.querySelector<HTMLElement>(`#${FIELD_FOR[code]}`) : null
  if (target) {
    target.setAttribute('aria-invalid', 'true')
    if (code === 'invalid_gstin') (form.querySelector('.gst-box') as HTMLDetailsElement).open = true
    target.focus()
  } else alert.scrollIntoView({ block: 'center' })
}

function readForm(form: HTMLFormElement): Details {
  const v = (id: string) => (form.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.value ?? '').trim()
  return { email: v('email'), phone: v('phone'), name: v('name'), line1: v('line1'), line2: v('line2'), landmark: v('landmark'), city: v('city'), state: v('state'), pin: v('pin'), gstin: v('gstin') }
}

/** Quick checks in the browser, so common slips are caught before a round trip. The server checks everything again. */
function localProblem(d: Details): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return 'invalid_email'
  if (!/^[6-9]\d{9}$/.test(d.phone.replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, ''))) return 'invalid_phone'
  if (!d.name) return 'missing_name'
  if (!d.line1) return 'missing_line1'
  if (!/^[1-9]\d{5}$/.test(d.pin)) return 'invalid_pin'
  if (!d.city) return 'missing_city'
  if (!d.state) return 'missing_state'
  return null
}

/** Whether Shadowfax delivers to each PIN asked about: true, false, or null when the check could not run. */
const pinAnswers = new Map<string, Promise<boolean | null>>()

function deliverable(pin: string): Promise<boolean | null> {
  let answer = pinAnswers.get(pin)
  if (!answer) {
    answer = api<{ deliverable: boolean | null }>(`/shop/pincode/${pin}`).then((r) => r.deliverable, () => null)
    pinAnswers.set(pin, answer)
  }
  return answer
}

async function checkPin(form: HTMLFormElement): Promise<boolean | null> {
  const status = form.querySelector('#pin-status') as HTMLElement
  const input = form.querySelector('#pin') as HTMLInputElement
  const pin = input.value.trim()
  if (!/^[1-9]\d{5}$/.test(pin)) { status.textContent = ''; status.className = 'pin-status'; return null }
  const answer = await deliverable(pin)
  if (input.value.trim() !== pin) return answer // the customer has typed on
  if (answer === false) {
    status.textContent = errorMessage('pin_not_serviceable')
    status.className = 'pin-status pin-status-no'
    input.setAttribute('aria-invalid', 'true')
  } else {
    status.textContent = answer ? 'We deliver to this PIN code.' : ''
    status.className = answer ? 'pin-status pin-status-yes' : 'pin-status'
    input.removeAttribute('aria-invalid')
  }
  return answer
}

let started: { key: string; at: number; order: Started } | null = null

async function pay(form: HTMLFormElement): Promise<void> {
  const details = readForm(form)
  const problem = localProblem(details)
  if (problem) return showError(form, problem)
  if ((await checkPin(form)) === false) return showError(form, 'pin_not_serviceable')

  const remember = (form.querySelector('#remember') as HTMLInputElement).checked
  try {
    if (remember) localStorage.setItem(DETAILS_KEY, JSON.stringify(details))
    else localStorage.removeItem(DETAILS_KEY)
  } catch { /* storage unavailable */ }

  const button = form.querySelector('.pay-button') as HTMLButtonElement
  const label = button.textContent
  button.disabled = true
  button.textContent = 'Opening payment…'
  const items = readBag()
  const request = { items, contact: { email: details.email, phone: details.phone }, address: { name: details.name, line1: details.line1, line2: details.line2, landmark: details.landmark, city: details.city, state: details.state, pin: details.pin }, gstin: details.gstin }
  const key = JSON.stringify(request)

  try {
    // Reuse the same order if the customer closed the popup and nothing changed (within 15 minutes).
    if (!started || started.key !== key || Date.now() - started.at > 15 * 60_000) {
      started = { key, at: Date.now(), order: await api<Started>('/shop/orders', request) }
    }
    await loadRazorpay()
    openPayment(form, started.order)
  } catch (error) {
    showError(form, error instanceof ApiError ? error.message : 'network')
  } finally {
    button.disabled = false
    button.textContent = label
  }
}

let razorpayScript: Promise<void> | null = null
function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve()
  razorpayScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => resolve()
    script.onerror = () => { razorpayScript = null; reject(new ApiError('payment_provider_error', 0)) }
    document.head.append(script)
  })
  return razorpayScript
}

function openPayment(form: HTMLFormElement, order: Started): void {
  const Razorpay = window.Razorpay
  if (!Razorpay) return showError(form, 'payment_provider_error')
  const alert = form.querySelector('#checkout-alert') as HTMLElement
  alert.innerHTML = ''
  const checkout = new Razorpay({
    key: order.razorpay.key,
    order_id: order.razorpay.orderId,
    amount: order.razorpay.amount,
    currency: order.razorpay.currency,
    name: '25.four',
    description: `Order ${order.number}`,
    image: 'https://25four.com/email/avatar.png',
    prefill: order.razorpay.prefill,
    notes: { order: order.number },
    theme: { color: '#cd6349' },
    modal: {
      ondismiss: () => {
        alert.innerHTML = `<p class="account-alert" role="alert">Payment not completed. Nothing has been charged. Press Pay to try again.</p>`
      },
    },
    handler: (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
      void confirm(order, response)
    },
  })
  checkout.open()
}

async function confirm(order: Started, response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }): Promise<void> {
  root.innerHTML = `<p class="lead">Confirming your payment…</p><p class="account-fine">Please keep this page open. It takes a few seconds.</p>`
  try {
    await api('/shop/orders/verify', {
      number: order.number,
      token: order.token,
      orderId: response.razorpay_order_id,
      paymentId: response.razorpay_payment_id,
      signature: response.razorpay_signature,
    })
    clearBag()
  } catch {
    // The order page keeps checking: Razorpay's own report (webhook) can still confirm it.
  }
  location.href = `/order/?n=${encodeURIComponent(order.number)}&t=${encodeURIComponent(order.token)}`
}

render()
