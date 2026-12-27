// The "Write to us" form, shown under the Kaman buying page and on /contact/.
// It posts to the API, which emails support@25four.com with the customer's
// address as reply-to.
import { API, ApiError, api, errorMessage, escapeHtml } from './shop/core'

const field = (id: string, label: string, input: string, hint = '') =>
  `<div class="help-field"><label for="${id}">${label}${hint ? ` <span>${hint}</span>` : ''}</label>${input}</div>`

export function renderContact(root: HTMLElement, { title = true } = {}): void {
  root.innerHTML = `
    <div class="help-contact">
      ${title ? '<h2 class="help-title">Write to us</h2>' : ''}
      <p class="help-lede">Questions about Kaman or an order? Send us a message and we'll reply by email.</p>
      <form class="help-form" novalidate>
        ${field('help-name', 'Name', '<input id="help-name" name="name" autocomplete="name" maxlength="80" required>')}
        ${field('help-email', 'Email', '<input id="help-email" name="email" type="email" autocomplete="email" maxlength="254" required>')}
        ${field('help-order', 'Order number', '<input id="help-order" name="order" maxlength="12" placeholder="25F…" autocapitalize="characters">', 'optional')}
        ${field('help-message', 'Message', '<textarea id="help-message" name="message" rows="5" maxlength="2000" required></textarea>')}
        <div class="help-trap" aria-hidden="true"><label for="help-website">Leave this empty</label><input id="help-website" name="website" tabindex="-1" autocomplete="off"></div>
        <p class="help-error" role="alert" hidden></p>
        <button class="btn-primary help-send" type="submit">Send message</button>
        <p class="help-alt">Or email <a href="mailto:support@25four.com">support@25four.com</a></p>
      </form>
    </div>`

  const form = root.querySelector('form') as HTMLFormElement
  const error = form.querySelector('.help-error') as HTMLElement
  const send = form.querySelector('.help-send') as HTMLButtonElement
  const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value.trim()
  const fail = (message: string, focus?: string) => {
    error.textContent = message; error.hidden = false
    if (focus) (form.elements.namedItem(focus) as HTMLElement).focus()
  }

  // Signed in: fill in name and email.
  fetch(`${API}/me`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).then((data) => {
    const user = data?.user as { email: string; name: string | null } | undefined
    if (!user) return
    const set = (name: string, v: string | null) => { const el = form.elements.namedItem(name) as HTMLInputElement; if (v && !el.value) el.value = v }
    set('name', user.name); set('email', user.email)
  }).catch(() => {})

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    error.hidden = true
    const name = value('name'), email = value('email'), message = value('message'), order = value('order').toUpperCase()
    if (!name) return fail('Please enter your name.', 'name')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(errorMessage('invalid_email'), 'email')
    if (order && !/^25F\d{5,9}$/.test(order)) return fail(MESSAGES.invalid_order_number, 'order')
    if (message.length < 10) return fail(MESSAGES.message_too_short, 'message')
    send.disabled = true; send.textContent = 'Sending…'
    try {
      await api('/contact', { name, email, order, message, website: value('website'), page: location.pathname })
      const done = document.createElement('div')
      done.className = 'help-done'; done.setAttribute('role', 'status'); done.tabIndex = -1
      done.innerHTML = `<p><strong>Thank you, ${escapeHtml(name.split(' ')[0])}.</strong></p><p>Your message has reached us. We'll reply to ${escapeHtml(email)}.</p>`
      form.replaceWith(done); done.focus()
    } catch (e) {
      const code = e instanceof ApiError ? e.message : 'network'
      fail(MESSAGES[code] ?? errorMessage(code))
      send.disabled = false; send.textContent = 'Send message'
    }
  })
}

const MESSAGES: Record<string, string> = {
  missing_contact_name: 'Please enter your name.',
  message_too_short: 'Please write a little more, so we can help.',
  invalid_order_number: 'Order numbers look like 25F00012. Please check it, or leave it empty.',
  rate_limited: 'You have sent several messages already. Please wait a while, or email support@25four.com.',
  email_failed: "We couldn't send your message just now. Please email support@25four.com.",
  email_not_configured: "We couldn't send your message just now. Please email support@25four.com.",
}
