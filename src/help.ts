// The FAQ and "Write to us" form, shown under the Kaman buying page and on
// /help/. Answers follow the policy pages word for word in substance: change
// them together. The form posts to the API, which emails support@25four.com
// with the customer's address as reply-to.
import { API, ApiError, api, errorMessage, escapeHtml } from './shop/core'

const FAQ: Array<[string, string]> = [
  ['Where do you deliver, and how long does it take?',
    'We deliver across India with Shadowfax. Each Kaman is made by hand in Jaipur and ships in 3–5 working days. Enter your PIN code at checkout to check that we deliver to you. When your order ships, we email you the tracking number.'],
  ['Do you ship outside India?', "Not yet. We only deliver within India for now."],
  ['How can I pay?',
    'Online, through Razorpay: UPI, cards, net banking and wallets. Cash on delivery is not available yet.'],
  ['Where is my order?',
    'Your order page shows its progress and tracking, and the link is in your confirmation email. If you sign in with the email you ordered with, your account lists all your orders.'],
  ['Can I cancel my order?',
    'Yes, any time until it ships, from your order page. You get a full refund, including the delivery charge.'],
  ['Can I return it?',
    'Yes, within 14 days of delivery, if it is unused and in its original packaging. Your first change-of-mind return is free: we book the pickup. Write to us with your order number to start. <a href="/shipping-returns/">Shipping and returns</a> has the details.'],
  ['What if it arrives damaged?',
    'Tell us within 48 hours of delivery, with photos of the box, the packaging and the damage. We replace it or refund you, at no cost to you.'],
  ['What does the warranty cover?',
    'Manufacturing defects: 12 months for the light and electrical parts and for the printed shade and base, 6 months for the cable and plug. <a href="/warranty-care/">Warranty and care</a> explains what is covered.'],
  ['How is Kaman made, and how do I look after it?',
    'Each lamp is 3D printed, finished and checked by hand in Jaipur. It runs on Indian mains (220–240 V AC). Keep it away from heaters, stoves and long hours of strong sun, and dust it with a soft dry cloth.'],
]

const field = (id: string, label: string, input: string, hint = '') =>
  `<div class="help-field"><label for="${id}">${label}${hint ? ` <span>${hint}</span>` : ''}</label>${input}</div>`

export function renderHelp(root: HTMLElement, { heading = 'h2' } = {}): void {
  root.innerHTML = `
    <div class="help-faq">
      <${heading} class="help-title">Questions</${heading}>
      ${FAQ.map(([q, a]) => `<details class="help-item"><summary>${q}</summary><p>${a}</p></details>`).join('')}
    </div>
    <div class="help-contact" id="contact">
      <h2 class="help-title">Write to us</h2>
      <p class="help-lede">Didn't find your answer? Send us a message and we'll reply by email.</p>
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
