// Emails we send through Resend, in one shared layout that follows the site:
// white page, neutral text, a serif heading and terracotta for actions.

import { HttpError, type Env } from './http'

const BUSINESS_ADDRESS = '54, Vikas Nagar-B, Heerapura, Ajmer Road, Jaipur, Rajasthan 302021, India'
// The site's fonts, served from 25four.com. Apple Mail, iPhone Mail and some
// others load them; Gmail and Outlook ignore web fonts and use the fallbacks.
const SANS = "Mulish,ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
const SERIF = "Platypi,ui-serif,'New York',Georgia,'Times New Roman',serif"

// Dark mode. Apple Mail, iPhone Mail and Outlook for Mac read the media query
// below and switch to these colours. Gmail ignores it and darkens the email
// itself, but leaves images alone. The logo (mark and logotype) is one
// terracotta image, which reads on light and dark backgrounds alike and keeps
// the real Space Grotesk letters in every inbox.
const DARK_CSS =
  '@media (prefers-color-scheme:dark){' +
  '.bg{background:#161617!important}' +
  '.h,.code{color:#f5f5f7!important}' +
  '.p{color:#d2d2d7!important}' +
  '.muted{color:#98989d!important}' +
  '.line{border-color:#3a3a3c!important}' +
  '.btn{background:#cd6349!important;color:#ffffff!important}' +
  '.lnk{color:#e8957f!important}}'

const headStyles = (origin: string) =>
  `<style>@font-face{font-family:'Platypi';font-style:normal;font-weight:300 800;src:url('${origin}/email/fonts/platypi.woff2') format('woff2')}` +
  `@font-face{font-family:'Mulish';font-style:normal;font-weight:200 1000;src:url('${origin}/email/fonts/mulish.woff2') format('woff2')}` +
    `${DARK_CSS}</style>`

export interface Email {
  subject: string
  /** Shown after the subject in most inboxes. */
  preview: string
  html: string
  text: string
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

function layout(env: Env, preview: string, body: string, footerNote: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>25.four</title>${headStyles(env.SITE_ORIGIN)}</head>
<body class="bg" style="margin:0;padding:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preview)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table class="bg" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center" style="padding:40px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 0 40px"><a href="${env.SITE_ORIGIN}/" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${env.SITE_ORIGIN}/email/lockup.png" width="128" height="15" alt="25.four" style="display:block;border:0;width:128px;height:15px;font-family:${SANS};font-size:16px;color:#cd6349"></td>
</tr></table></a></td></tr>
${body}
<tr><td style="height:40px;line-height:40px;font-size:0">&nbsp;</td></tr>
<tr><td class="line" style="border-top:1px solid #e3e3e6;height:24px;line-height:24px;font-size:0">&nbsp;</td></tr>
<tr><td class="muted" style="font-family:${SANS};font-size:12px;line-height:1.6;color:#6e6e73">
<p style="margin:0 0 8px">${footerNote}</p>
<p style="margin:0">25.four &middot; ${escapeHtml(BUSINESS_ADDRESS)}</p>
</td></tr>
</table></td></tr></table>
</body></html>`
}

const heading = (text: string) =>
  `<tr><td class="h" style="font-family:${SERIF};font-size:30px;line-height:1.2;font-weight:300;color:#1d1d1f;padding:0 0 20px">${text}</td></tr>`
const paragraph = (html: string, bottom = 16) =>
  `<tr><td class="p" style="font-family:${SANS};font-size:16px;line-height:1.6;color:#424245;padding:0 0 ${bottom}px">${html}</td></tr>`
const button = (href: string, label: string) =>
  `<tr><td style="padding:8px 0 28px"><a class="btn" href="${href}" style="display:inline-block;background:#ad4f39;color:#ffffff;font-family:${SANS};font-size:14px;font-weight:600;line-height:1;text-decoration:none;padding:12px 22px;border-radius:999px">${label}</a></td></tr>`

export function signInCodeEmail(env: Env, code: string): Email {
  const preview = 'It expires in 10 minutes.'
  const body = [
    heading('Your sign-in code'),
    `<tr><td class="code" style="font-family:${SANS};font-size:36px;letter-spacing:10px;font-weight:600;color:#1d1d1f;padding:4px 0 24px">${code}</td></tr>`,
    paragraph('Enter it on 25four.com to sign in. It expires in 10 minutes.'),
    paragraph('If you did not ask for this code, you can ignore this email. Nobody can sign in without it.', 0),
  ].join('\n')
  return {
    subject: `${code} is your 25.four sign-in code`,
    preview,
    html: layout(env, preview, body, 'You received this email because someone asked to sign in to 25four.com with this address.'),
    text: [
      `Your 25.four sign-in code is ${code}`,
      '',
      'Enter it on 25four.com to sign in. It expires in 10 minutes.',
      'If you did not ask for this code, you can ignore this email. Nobody can sign in without it.',
      '',
      `25.four · ${BUSINESS_ADDRESS}`,
    ].join('\n'),
  }
}

export function welcomeEmail(env: Env, name: string | null): Email {
  const firstName = name?.trim().split(/\s+/)[0]
  const greeting = firstName ? `Hello ${escapeHtml(firstName)},` : 'Hello,'
  const account = `${env.SITE_ORIGIN}/account/`
  const preview = 'Your account is ready.'
  const body = [
    heading('Welcome to 25.four'),
    paragraph(greeting),
    paragraph('Thank you for creating an account. We make lamps in Jaipur, each edition inspired by a craft of Rajasthan.'),
    paragraph('Your account is where you can follow your orders, arrange a return and find your warranty.'),
    button(account, 'Go to your account'),
    paragraph(`Questions about anything? Just reply to this email. It reaches our support team at <a class="lnk" href="mailto:support@25four.com" style="color:#ad4f39">support@25four.com</a>.`, 0),
  ].join('\n')
  return {
    subject: 'Welcome to 25.four',
    preview,
    html: layout(env, preview, body, 'You received this email because you created an account at 25four.com.'),
    text: [
      firstName ? `Hello ${firstName},` : 'Hello,',
      '',
      'Thank you for creating an account. We make lamps in Jaipur, each edition inspired by a craft of Rajasthan.',
      '',
      'Your account is where you can follow your orders, arrange a return and find your warranty:',
      account,
      '',
      'Questions about anything? Just reply to this email. It reaches our support team at support@25four.com.',
      '',
      `25.four · ${BUSINESS_ADDRESS}`,
    ].join('\n'),
  }
}

export interface ConfirmationDetails {
  number: string
  name: string
  items: { product: string; edition: string; qty: number; price: number }[]
  subtotal: number
  shipping: number
  total: number
  link: string
}

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`

export function orderConfirmationEmail(env: Env, order: ConfirmationDetails): Email {
  const firstName = order.name.trim().split(/\s+/)[0]
  const preview = `Order ${order.number} · ${rupees(order.total)}. We'll email you when it ships.`
  const row = (label: string, value: string, strong = false) =>
    `<tr><td class="p" style="font-family:${SANS};font-size:15px;line-height:1.5;color:#424245;padding:6px 0;${strong ? 'font-weight:700;color:#1d1d1f' : ''}">${label}</td>` +
    `<td class="p" align="right" style="font-family:${SANS};font-size:15px;line-height:1.5;color:#424245;padding:6px 0;white-space:nowrap;${strong ? 'font-weight:700;color:#1d1d1f' : ''}">${value}</td></tr>`
  const lines = order.items.map((item) =>
    row(`${escapeHtml(item.product)} · ${escapeHtml(item.edition)}${item.qty > 1 ? ` × ${item.qty}` : ''}`, rupees(item.price * item.qty)))
  const summary =
    `<tr><td style="padding:0 0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
    lines.join('') +
    `<tr><td colspan="2" class="line" style="border-top:1px solid #e3e3e6;height:8px;line-height:8px;font-size:0">&nbsp;</td></tr>` +
    row('Subtotal', rupees(order.subtotal)) +
    row('Shipping', order.shipping ? rupees(order.shipping) : 'Free') +
    row('Total (incl. all taxes)', rupees(order.total), true) +
    `</table></td></tr>`
  const body = [
    heading('Thank you for your order'),
    paragraph(`Hello ${escapeHtml(firstName)},`),
    paragraph(`We have received your payment for order <strong style="color:#1d1d1f">${order.number}</strong>. Each lamp is made by hand in Jaipur; we'll email you again when yours ships.`),
    summary,
    button(order.link, 'View your order'),
    paragraph(`Your invoice is on the order page. Questions? Reply to this email or write to <a class="lnk" href="mailto:support@25four.com" style="color:#ad4f39">support@25four.com</a>.`, 0),
  ].join('\n')
  return {
    subject: `Your 25.four order ${order.number}`,
    preview,
    html: layout(env, preview, body, 'You received this email because you placed an order at 25four.com.'),
    text: [
      `Hello ${firstName},`,
      '',
      `We have received your payment for order ${order.number}. We'll email you again when it ships.`,
      '',
      ...order.items.map((item) => `${item.product} · ${item.edition}${item.qty > 1 ? ` × ${item.qty}` : ''}: ${rupees(item.price * item.qty)}`),
      `Subtotal: ${rupees(order.subtotal)}`,
      `Shipping: ${order.shipping ? rupees(order.shipping) : 'Free'}`,
      `Total (incl. all taxes): ${rupees(order.total)}`,
      '',
      `View your order and invoice: ${order.link}`,
      '',
      'Questions? Reply to this email or write to support@25four.com.',
      '',
      `25.four · ${BUSINESS_ADDRESS}`,
    ].join('\n'),
  }
}

export type ShipmentStage = 'shipped' | 'out_for_delivery' | 'delivered'

/** "Your lamp has shipped / is out for delivery / was delivered", with the tracking number. */
export function shipmentEmail(env: Env, stage: ShipmentStage, order: { number: string; name: string; awb: string; link: string }): Email {
  const firstName = order.name.trim().split(/\s+/)[0]
  const copy = {
    shipped: {
      subject: `Your 25.four order ${order.number} has shipped`,
      title: 'Your lamp is on its way',
      line: `Order <strong style="color:#1d1d1f">${order.number}</strong> has left our studio in Jaipur with our delivery partner, Shadowfax.`,
      plain: `Order ${order.number} has left our studio in Jaipur with our delivery partner, Shadowfax.`,
    },
    out_for_delivery: {
      subject: `Your 25.four order ${order.number} is out for delivery`,
      title: 'Arriving today',
      line: `Order <strong style="color:#1d1d1f">${order.number}</strong> is out for delivery. The Shadowfax rider may call the phone number you gave us.`,
      plain: `Order ${order.number} is out for delivery. The Shadowfax rider may call the phone number you gave us.`,
    },
    delivered: {
      subject: `Your 25.four order ${order.number} was delivered`,
      title: 'Delivered',
      line: `Order <strong style="color:#1d1d1f">${order.number}</strong> was delivered. We hope it brings warm light to your space. Care and warranty details are on our website.`,
      plain: `Order ${order.number} was delivered. We hope it brings warm light to your space. Care and warranty details are on our website.`,
    },
  }[stage]
  const preview = copy.plain
  const body = [
    heading(copy.title),
    paragraph(`Hello ${escapeHtml(firstName)},`),
    paragraph(copy.line),
    paragraph(`Shadowfax tracking number: <strong style="color:#1d1d1f">${escapeHtml(order.awb)}</strong>`),
    button(order.link, 'View your order'),
    paragraph(`Questions? Reply to this email or write to <a class="lnk" href="mailto:support@25four.com" style="color:#ad4f39">support@25four.com</a>.`, 0),
  ].join('\n')
  return {
    subject: copy.subject,
    preview,
    html: layout(env, preview, body, 'You received this email because you placed an order at 25four.com.'),
    text: [
      `Hello ${firstName},`, '', copy.plain, '', `Shadowfax tracking number: ${order.awb}`, '',
      `View your order: ${order.link}`, '', 'Questions? Reply to this email or write to support@25four.com.', '', `25.four · ${BUSINESS_ADDRESS}`,
    ].join('\n'),
  }
}

/** Sends one email through Resend. In local development without a key it is logged instead. */
export async function sendEmail(env: Env, to: string, email: Email, options: { replyTo?: string } = {}): Promise<void> {
  if (env.SITE_ENV === 'staging') email = { ...email, subject: `[Staging] ${email.subject}` }
  if (!env.RESEND_API_KEY) {
    if (env.DEV_MODE === '1') {
      console.log(`[dev] email to ${to}: ${email.subject}\n${email.text}`)
      return
    }
    throw new HttpError(503, 'email_not_configured')
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      // Replies to automatic emails reach a person at support@, not the sending address.
      ...(options.replyTo ? { reply_to: options.replyTo } : env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO } : {}),
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  })
  if (!response.ok) {
    console.error('Resend error', response.status, await response.text())
    throw new HttpError(502, 'email_failed')
  }
}

/** Sends the welcome email once, after the sign-in that created the account. Never fails the sign-in. */
export function welcomeIfNew(env: Env, ctx: ExecutionContext, user: { email: string; name: string | null; isNew?: boolean }): void {
  if (!user.isNew) return
  ctx.waitUntil(sendEmail(env, user.email, welcomeEmail(env, user.name)).catch((error) => console.error('Welcome email failed', error)))
}

/** A short notice for the 25.four team (not customers), e.g. the usage alert. */
export function teamNoticeEmail(env: Env, subject: string, lines: string[]): Email {
  const body = [heading(escapeHtml(subject)), ...lines.map((line, i) => paragraph(escapeHtml(line), i === lines.length - 1 ? 0 : 16))].join('\n')
  return {
    subject,
    preview: lines[0] ?? subject,
    html: layout(env, lines[0] ?? subject, body, 'Sent automatically by the 25.four sign-in service.'),
    text: [subject, '', ...lines].join('\n'),
  }
}

/** A message sent from the site's "Write to us" form, for support@. Reply goes to the customer. */
export function contactEmail(env: Env, m: { name: string; email: string; order: string; message: string; page: string }): Email {
  const subject = `Website message from ${m.name}`
  const facts = [`From: ${m.name} <${m.email}>`, ...(m.order ? [`Order: ${m.order}`] : []), `Sent from: ${env.SITE_ORIGIN}${m.page}`]
  const body = [
    heading(escapeHtml(subject)),
    paragraph(facts.map(escapeHtml).join('<br>')),
    paragraph(escapeHtml(m.message).replace(/\n/g, '<br>'), 0),
  ].join('\n')
  return {
    subject,
    preview: m.message.slice(0, 120),
    html: layout(env, m.message.slice(0, 120), body, 'Sent from the "Write to us" form on 25four.com. Reply to this email to answer the customer.'),
    text: [subject, '', ...facts, '', m.message].join('\n'),
  }
}
