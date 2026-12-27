// Account page: sign in with Google or an emailed code, then show the account.
import './legal.css'
import './nav'
import './account.css'
import { setAdminHint } from './shop/core'

const API = (import.meta.env.VITE_API_ORIGIN as string | undefined) ?? 'https://api.25four.com'
const root = document.getElementById('account') as HTMLElement
const heading = document.querySelector('.account h1') as HTMLElement

interface User { email: string; name: string | null; marketing?: boolean; admin?: boolean }

const MESSAGES: Record<string, string> = {
  invalid_email: 'Please enter a valid email address.',
  invalid_code: 'That code is not right. Please check it and try again.',
  code_expired: 'That code has expired. Please ask for a new one.',
  too_many_attempts: 'Too many wrong codes. Please ask for a new one.',
  too_many_codes: 'You have asked for several codes. Please wait 15 minutes and try again.',
  rate_limited: 'Too many tries from this connection. Please wait a while and try again.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_state: 'Google sign-in took too long or was interrupted. Please try again.',
  google_token: 'We could not complete Google sign-in. Please try again.',
  google_claims: 'Your Google account needs a verified email address to sign in.',
  email_failed: 'We could not send the email just now. Please try again in a minute.',
  email_not_configured: 'Email sign-in is not switched on yet. Please use Google for now.',
  google_not_configured: 'Google sign-in is not switched on yet. Please try again later.',
  network: 'We could not reach 25.four. Check your connection and try again.',
}
const message = (code: string) => MESSAGES[code] ?? 'Something went wrong. Please try again.'

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

async function api<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('network')
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok && response.status !== 401) throw new Error(data.error ?? 'server_error')
  return data
}

function alertBox(code: string | null): string {
  return code ? `<p class="account-alert" role="alert">${escape(message(code))}</p>` : ''
}

const GOOGLE_LOGO = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`

// The news box on the sign-in screen starts ticked; the customer can untick it.
// It only sets the choice for a new account (the server ignores it otherwise).
let wantsNews = true
const googleUrl = () => `${API}/auth/google/start?return=/account/&news=${wantsNews ? '1' : '0'}`

function showSignIn(error: string | null = null, email = ''): void {
  heading.textContent = 'Sign in'
  root.innerHTML = `
    <p class="lead">Sign in to see your orders, follow deliveries and get help with anything you bought from us.</p>
    ${alertBox(error)}
    <a class="btn-google" id="google" href="${googleUrl()}">${GOOGLE_LOGO}<span>Continue with Google</span></a>
    <p class="account-or"><span>or</span></p>
    <form class="account-form" id="email-form" novalidate>
      <label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="email" inputmode="email" required value="${escape(email)}" />
      <button class="btn-primary" type="submit">Email me a sign-in code</button>
    </form>
    <label class="account-check account-check-signin">
      <input type="checkbox" id="news" ${wantsNews ? 'checked' : ''} />
      <span>Email me about new editions and stories from 25.four. Unsubscribe anytime.</span>
    </label>
    <p class="account-fine">No password needed. By continuing you agree to our <a href="/terms/">terms</a> and <a href="/privacy/">privacy policy</a>.</p>`
  const newsBox = document.getElementById('news') as HTMLInputElement
  newsBox.addEventListener('change', () => {
    wantsNews = newsBox.checked
    ;(document.getElementById('google') as HTMLAnchorElement).href = googleUrl()
  })
  const form = document.getElementById('email-form') as HTMLFormElement
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = (form.elements.namedItem('email') as HTMLInputElement).value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return showSignIn('invalid_email', value)
    setBusy(form, true)
    try {
      await api('/auth/email/start', { email: value })
      showCode(value)
    } catch (e) {
      showSignIn((e as Error).message, value)
    }
  })
}

function showCode(email: string, error: string | null = null): void {
  heading.textContent = 'Check your email'
  root.innerHTML = `
    <p class="lead">We sent a 6-digit code to <strong>${escape(email)}</strong>. It expires in 10 minutes.</p>
    ${alertBox(error)}
    <form class="account-form" id="code-form" novalidate>
      <label for="code">Sign-in code</label>
      <input id="code" name="code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required />
      <button class="btn-primary" type="submit">Sign in</button>
    </form>
    <p class="account-fine">Can't find it? Check your spam folder, or
      <button class="link-button" type="button" id="resend">send a new code</button> ·
      <button class="link-button" type="button" id="change">use a different email</button></p>`
  const form = document.getElementById('code-form') as HTMLFormElement
  const input = form.elements.namedItem('code') as HTMLInputElement
  input.focus()
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 6)
    if (input.value.length === 6) form.requestSubmit()
  })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!/^\d{6}$/.test(input.value)) return showCode(email, 'invalid_code')
    setBusy(form, true)
    try {
      const { user } = await api<{ user: User }>('/auth/email/verify', { email, code: input.value, news: wantsNews })
      showAccount(user)
    } catch (e) {
      showCode(email, (e as Error).message)
    }
  })
  document.getElementById('change')?.addEventListener('click', () => showSignIn(null, email))
  document.getElementById('resend')?.addEventListener('click', async () => {
    try {
      await api('/auth/email/start', { email })
      showCode(email)
    } catch (e) {
      showCode(email, (e as Error).message)
    }
  })
}

function showAccount(user: User): void {
  setAdminHint(user.admin === true)
  heading.textContent = user.name ? `Hello, ${user.name.split(' ')[0]}` : 'Your account'
  root.innerHTML = `
    <p class="lead">You're signed in to 25.four.</p>
    <dl class="account-details">
      ${user.name ? `<div><dt>Name</dt><dd>${escape(user.name)}</dd></div>` : ''}
      <div><dt>Email</dt><dd>${escape(user.email)}</dd></div>
    </dl>
    ${user.admin ? '<p class="account-admin"><a class="btn-primary btn-inline" href="/admin/">Manage orders</a></p>' : ''}
    <h2>Orders</h2>
    <div id="my-orders"><p class="account-loading">Loading your orders&hellip;</p></div>
    <h2>Emails from us</h2>
    <p>We email you about your account and orders. News is optional:</p>
    <label class="account-check">
      <input type="checkbox" id="marketing" ${user.marketing ? 'checked' : ''} />
      <span>Email me about new editions and stories from 25.four.</span>
    </label>
    <p class="account-fine" id="marketing-status" aria-live="polite">Occasional emails. You can stop them here or with the link in any of them.</p>
    <h2>Help</h2>
    <p>Questions about an order, a return or your data? Write to <a href="mailto:support@25four.com">support@25four.com</a>.</p>
    <p><button class="btn-secondary" type="button" id="sign-out">Sign out</button></p>`
  void showOrders()
  const marketing = document.getElementById('marketing') as HTMLInputElement
  const status = document.getElementById('marketing-status') as HTMLElement
  marketing.addEventListener('change', async () => {
    const optIn = marketing.checked
    marketing.disabled = true
    try {
      await api('/me/marketing', { optIn })
      status.textContent = optIn ? 'Done. We will email you about new editions.' : 'Done. We will not send you news emails.'
    } catch (e) {
      marketing.checked = !optIn
      status.textContent = message((e as Error).message)
    } finally {
      marketing.disabled = false
    }
  })
  document.getElementById('sign-out')?.addEventListener('click', async () => {
    try {
      await api('/auth/logout', {})
    } finally {
      setAdminHint(false)
      showSignIn()
    }
  })
}

const ORDER_STATUS: Record<string, string> = { paid: 'Confirmed', packed: 'Packed', ready_to_ship: 'Packed', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', returning: 'Being returned', returned: 'Returned', lost: 'Delayed', cancelled: 'Cancelled', refunded: 'Refunded' }

/** Orders placed while signed in, or as a guest with the same email. */
async function showOrders(): Promise<void> {
  const holder = document.getElementById('my-orders')
  if (!holder) return
  try {
    const { orders } = await api<{ orders: { number: string; status: string; total: number; createdAt: number; items: { edition: string; qty: number }[] }[] }>('/me/orders')
    holder.innerHTML = orders.length
      ? `<ul class="account-orders">${orders.map((o) => `<li><a href="/order/?n=${o.number}">
          <span><b>${o.number}</b> · ${new Date(o.createdAt * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          <span>${o.items.map((i) => `Kaman ${escape(i.edition)}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join(', ')}</span>
          <span>₹${o.total.toLocaleString('en-IN')} · ${ORDER_STATUS[o.status] ?? o.status}</span></a></li>`).join('')}</ul>`
      : `<p>You haven't placed any orders yet. <a href="/shop/kaman/">Shop Kaman</a>.</p>`
  } catch {
    holder.innerHTML = '<p>We could not load your orders just now. Please refresh the page.</p>'
  }
}

function setBusy(form: HTMLFormElement, busy: boolean): void {
  const button = form.querySelector('button[type="submit"]') as HTMLButtonElement
  button.disabled = busy
  button.dataset.label ??= button.textContent ?? ''
  button.textContent = busy ? 'Please wait…' : button.dataset.label
}

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search)
  const error = params.get('error')
  if (error) history.replaceState(null, '', location.pathname)
  try {
    const { user } = await api<{ user: User | null }>('/me')
    if (user) showAccount(user)
    else { setAdminHint(false); showSignIn(error) }
  } catch (e) {
    showSignIn((e as Error).message)
  }
}

void start()
