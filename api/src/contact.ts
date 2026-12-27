// POST /contact: the "Write to us" form. Emails the message to support@
// (CONTACT_TO), with the customer's address as reply-to, so answering is a
// normal reply from the support inbox. Nothing is stored.
//
// Spam: a hidden field that people never fill in, 5 messages per connection
// per hour and 200 a day overall. The form never emails the address typed
// in, so it cannot be used to send mail to other people.

import { HttpError, assertSameSitePost, clientIp, json, readJson, type Env } from './http'
import { contactEmail, sendEmail } from './mail'
import { keys, normaliseEmail, rateLimit } from './store'

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, max) : '')

export async function contactMessage(env: Env, request: Request): Promise<Response> {
  assertSameSitePost(env, request)
  const body = await readJson<Record<string, unknown>>(request)
  // Filled in only by bots: answer as if it worked, send nothing.
  if (text(body.website, 200)) return json({ ok: true })

  const name = text(body.name, 80).replace(/\s+/g, ' ')
  const message = text(body.message, 2000)
  const order = text(body.order, 20).toUpperCase()
  const page = text(body.page, 100)
  if (!name) throw new HttpError(400, 'missing_contact_name')
  const email = normaliseEmail(body.email)
  if (message.length < 10) throw new HttpError(400, 'message_too_short')
  if (order && !/^25F\d{5,9}$/.test(order)) throw new HttpError(400, 'invalid_order_number')

  const k = await keys(env)
  await rateLimit(env, `contact:${await k.index(clientIp(request))}`, 5, 3600)
  await rateLimit(env, 'contact:all', 200, 86400)

  await sendEmail(env, env.CONTACT_TO || 'support@25four.com', contactEmail(env, { name, email, order, message, page: page.startsWith('/') ? page : '/' }), { replyTo: email })
  return json({ ok: true })
}
