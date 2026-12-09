// News emails: the sign-in screen has a box, ticked unless the customer
// unticks it, that sets the choice for a new account. After that it changes
// only from the account page or the unsubscribe link. Our database holds each customer's choice
// and a dated record of every change (store.setMarketing). Resend holds the
// subscriber list that newsletters are sent to: we add people when they opt
// in and mark them unsubscribed when they opt out. Resend's own unsubscribe
// link in each newsletter updates Resend directly; the daily job copies those
// unsubscribes back here so the account page shows the same choice.
//
// Syncing needs RESEND_MARKETING_KEY (a Resend key with full access) and,
// optionally, RESEND_SEGMENT_ID (the newsletter segment). Without the key the
// choice is still saved here and can be synced later.

import { HttpError, assertSameSitePost, json, readJson, type Env } from './http'
import { currentUser, keys, rateLimit, setMarketing, type PublicUser } from './store'

const RESEND = 'https://api.resend.com'

async function resend(env: Env, method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${RESEND}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.RESEND_MARKETING_KEY}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

/** Adds or updates a contact in Resend. Errors are logged, never shown to the customer. */
export async function syncContact(env: Env, email: string, subscribed: boolean): Promise<void> {
  if (!env.RESEND_MARKETING_KEY) return
  const id = encodeURIComponent(email)
  let response = await resend(env, 'PATCH', `/contacts/${id}`, { unsubscribed: !subscribed })
  if (response.status === 404) {
    if (!subscribed) return
    response = await resend(env, 'POST', '/contacts', { email, unsubscribed: false })
  }
  if (!response.ok) {
    console.error('Resend contact sync failed', response.status, await response.text())
    return
  }
  if (subscribed && env.RESEND_SEGMENT_ID) {
    const added = await resend(env, 'POST', `/contacts/${id}/segments/${encodeURIComponent(env.RESEND_SEGMENT_ID)}`)
    if (!added.ok && added.status !== 409) console.error('Resend segment add failed', added.status, await added.text())
  }
}

/**
 * Applies the sign-in box to a newly created account. Returning customers
 * keep the choice they already made, so signing in again never re-subscribes
 * someone who unsubscribed.
 */
export async function applySignInChoice(env: Env, ctx: ExecutionContext, user: PublicUser, news: boolean | undefined): Promise<void> {
  if (!user.isNew || news === undefined) return
  await setMarketing(env, user.id, news, 'sign_in_box')
  user.marketing = news
  if (news) ctx.waitUntil(syncContact(env, user.email, true).catch((error) => console.error('Resend contact sync failed', error)))
}

/** POST /me/marketing { optIn: boolean } from the account page. */
export async function updateMarketing(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  assertSameSitePost(env, request)
  const user = await currentUser(env, request)
  if (!user) throw new HttpError(401, 'signed_out')
  const body = await readJson<{ optIn?: unknown }>(request)
  if (typeof body.optIn !== 'boolean') throw new HttpError(400, 'bad_request')
  await rateLimit(env, `marketing:${user.id}`, 20, 3600)
  if (body.optIn !== user.marketing) {
    await setMarketing(env, user.id, body.optIn, 'account_page')
    ctx.waitUntil(syncContact(env, user.email, body.optIn).catch((error) => console.error('Resend contact sync failed', error)))
  }
  return json({ marketing: body.optIn })
}

interface ResendContact { email?: string; unsubscribed?: boolean }
interface ResendContactList { data?: ResendContact[]; has_more?: boolean }

/**
 * Daily: copies unsubscribes made with the link in a newsletter back into our
 * database. Resend already stops sending to them; this keeps the account page
 * and our consent records in step.
 */
export async function reconcileUnsubscribes(env: Env): Promise<void> {
  if (!env.RESEND_MARKETING_KEY) return
  const k = await keys(env)
  let after: string | undefined
  for (let page = 0; page < 200; page++) {
    const query = new URLSearchParams({ limit: '100' })
    if (after) query.set('after', after)
    const response = await resend(env, 'GET', `/contacts?${query}`)
    if (!response.ok) {
      console.error('Resend contact list failed', response.status, await response.text())
      return
    }
    const list = await response.json<ResendContactList>()
    const contacts = list.data ?? []
    for (const contact of contacts) {
      if (!contact.unsubscribed || !contact.email) continue
      const emailIdx = await k.index(`email:${contact.email.trim().toLowerCase()}`)
      const row = await env.DB.prepare('SELECT id FROM users WHERE email_idx = ? AND marketing_opt_in = 1')
        .bind(emailIdx).first<{ id: string }>()
      if (row) await setMarketing(env, row.id, false, 'unsubscribe_link')
    }
    const last = contacts.at(-1) as (ResendContact & { id?: string }) | undefined
    if (!list.has_more || !last?.id) return
    after = last.id
  }
}
