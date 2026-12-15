// Inventory, kept in a Google Sheet (see the shop plan):
//   Products    you: SKU, on sale, low-stock level
//   Production  you: one row per batch made
//   Movements   this Worker: one row per unit sold, cancelled or returned
//   Stock       formulas: made − sold + back in stock = Available
//
// The Worker reads the Stock tab (cached for a minute), holds units in D1
// while a customer pays, and adds a Movements row for every paid order.
// Until INVENTORY_SHEET_ID and GOOGLE_SA_JSON are set, stock is not tracked
// and every edition on sale can be ordered.
import { HttpError, now, type Env } from './http'
import { fromBase64Url, toBase64Url } from './crypto'
import { sendEmail, teamNoticeEmail } from './mail'

const CACHE_SECONDS = 60
const LOW_STOCK_TO = 'support@25four.com'

export interface StockLine { sku: string; onSale: boolean; available: number; lowLevel: number }

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

let stockCache: { at: number; sheet: string; lines: Map<string, StockLine> } | null = null
let tokenCache: { value: string; expires: number; email: string } | null = null

export function inventoryEnabled(env: Env): boolean {
  return Boolean(env.INVENTORY_SHEET_ID && env.GOOGLE_SA_JSON)
}

function googleBase(env: Env): { sheets: string; token: string | null } {
  if (env.DEV_MODE === '1' && env.GOOGLE_API) return { sheets: env.GOOGLE_API, token: `${env.GOOGLE_API}/token` }
  return { sheets: 'https://sheets.googleapis.com', token: null }
}

function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  return fromBase64Url(body.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
}

/** OAuth access token for the service account (JWT bearer grant), cached until near expiry. */
async function accessToken(env: Env): Promise<string> {
  const sa = JSON.parse(env.GOOGLE_SA_JSON as string) as ServiceAccount
  const t = now()
  if (tokenCache && tokenCache.email === sa.client_email && tokenCache.expires > t + 60) return tokenCache.value
  const tokenUrl = googleBase(env).token ?? sa.token_uri ?? 'https://oauth2.googleapis.com/token'
  const enc = new TextEncoder()
  const header = toBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
  const claims = toBase64Url(enc.encode(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: tokenUrl, iat: t, exp: t + 3600,
  })))
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = toBase64Url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claims}`)))
  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${signature}` }),
  })
  if (!response.ok) throw new Error(`Google token ${response.status}: ${await response.text()}`)
  const { access_token, expires_in } = await response.json<{ access_token: string; expires_in: number }>()
  tokenCache = { value: access_token, expires: t + expires_in, email: sa.client_email }
  return access_token
}

async function sheets(env: Env, method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${googleBase(env).sheets}/v4/spreadsheets/${env.INVENTORY_SHEET_ID}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken(env)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Google Sheets ${method} ${response.status}: ${await response.text()}`)
  return response.json()
}

/** The Stock tab, one line per SKU. Cached for a minute unless `fresh`. */
export interface StockSnapshot { lines: Map<string, StockLine>; at: number }

/**
 * The Stock tab, one line per SKU, with the time it was read. Cached for a
 * minute unless `fresh`.
 */
export async function readStock(env: Env, fresh = false): Promise<StockSnapshot> {
  const t = now()
  const sheet = env.INVENTORY_SHEET_ID as string
  if (!fresh && stockCache && stockCache.sheet === sheet && stockCache.at > t - CACHE_SECONDS) return { lines: stockCache.lines, at: stockCache.at }
  const data = await sheets(env, 'GET', `/values/${encodeURIComponent('Stock!A2:I')}?valueRenderOption=UNFORMATTED_VALUE`) as { values?: unknown[][] }
  const lines = new Map<string, StockLine>()
  for (const row of data.values ?? []) {
    const sku = typeof row[0] === 'string' ? row[0].trim() : ''
    if (!sku) continue
    const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0)
    lines.set(sku, {
      sku,
      onSale: String(row[3] ?? '').trim().toLowerCase() === 'yes',
      available: Math.max(0, number(row[7])),
      lowLevel: Math.max(0, number(row[8])),
    })
  }
  stockCache = { at: t, sheet, lines }
  return { lines, at: t }
}

// A hold counts against a sheet figure unless its sale was already in the
// sheet when that figure was read (settled at or before the read).
const COUNTS = 'expires_at > ?1 AND (settled_at IS NULL OR settled_at > ?2)'

async function activeHolds(env: Env, snapshotAt: number): Promise<Map<string, number>> {
  const { results } = await env.DB.prepare(
    `SELECT sku, SUM(qty) AS qty FROM stock_holds WHERE ${COUNTS} GROUP BY sku`,
  ).bind(now(), snapshotAt).all<{ sku: string; qty: number }>()
  return new Map(results.map((r) => [r.sku, r.qty]))
}

export type StockStatus = { status: 'in_stock' } | { status: 'low'; left: number } | { status: 'sold_out' } | { status: 'off' }

/** GET /shop/stock: what the shop shows for each SKU. Exact counts only when low. */
export async function stockStatus(env: Env): Promise<Response> {
  if (!inventoryEnabled(env)) return publicJson({ tracked: false, items: {} })
  const { lines, at } = await readStock(env)
  const holds = await activeHolds(env, at)
  const items: Record<string, StockStatus> = {}
  for (const line of lines.values()) {
    const left = line.available - (holds.get(line.sku) ?? 0)
    items[line.sku] = !line.onSale ? { status: 'off' }
      : left <= 0 ? { status: 'sold_out' }
      : left <= line.lowLevel ? { status: 'low', left }
      : { status: 'in_stock' }
  }
  return publicJson({ tracked: true, items })
}

function publicJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30' },
  })
}

/**
 * Holds the order's units until `expiresAt`, or refuses the order. Each insert
 * only succeeds if the units still free cover it; D1 runs the batch as one
 * transaction, so two buyers of the last lamp cannot both get a hold.
 */
export async function reserveStock(env: Env, number: string, items: { sku: string; qty: number }[], expiresAt: number): Promise<void> {
  if (!inventoryEnabled(env)) return
  const { lines, at } = await readStock(env, true)
  for (const item of items) {
    const line = lines.get(item.sku)
    if (!line || !line.onSale) throw new HttpError(400, 'unavailable_item')
  }
  const t = now()
  const statements = items.map((item) => env.DB.prepare(
    `INSERT INTO stock_holds (number, sku, qty, expires_at)
     SELECT ?1, ?2, ?3, ?4
     WHERE COALESCE((SELECT SUM(qty) FROM stock_holds
                     WHERE sku = ?2 AND expires_at > ?5 AND (settled_at IS NULL OR settled_at > ?7)), 0) + ?3 <= ?6`,
  ).bind(number, item.sku, item.qty, expiresAt, t, (lines.get(item.sku) as StockLine).available, at))
  const results = await env.DB.batch(statements)
  if (results.some((r) => !r.meta.changes)) {
    await releaseStock(env, number)
    throw new HttpError(409, 'out_of_stock')
  }
}

export async function releaseStock(env: Env, number: string): Promise<void> {
  await env.DB.prepare('DELETE FROM stock_holds WHERE number = ? AND paid = 0').bind(number).run()
}

/**
 * Statements to run with the step that marks an order paid: keep its hold
 * (now open-ended) and queue one Movements row per SKU.
 */
export function paidStatements(env: Env, number: string, items: { sku: string; qty: number }[], t: number): D1PreparedStatement[] {
  if (!inventoryEnabled(env)) return []
  const forever = t + 365 * 24 * 60 * 60
  return [
    // A late payment can arrive after the hold ran out: hold the units again.
    env.DB.prepare('DELETE FROM stock_holds WHERE number = ?').bind(number),
    ...items.map((item) => env.DB.prepare('INSERT INTO stock_holds (number, sku, qty, expires_at, paid) VALUES (?, ?, ?, ?, 1)').bind(number, item.sku, item.qty, forever)),
    ...items.map((item) => env.DB.prepare('INSERT INTO sheet_outbox (number, sku, change, reason, at) VALUES (?, ?, ?, ?, ?)').bind(number, item.sku, -item.qty, 'sale', t)),
  ]
}

function istTime(seconds: number): string {
  return new Date((seconds + 19800) * 1000).toISOString().slice(0, 16).replace('T', ' ')
}

/** Sends queued Movements rows to the sheet, then emails if an edition ran low. */
export async function flushOutbox(env: Env): Promise<void> {
  if (!inventoryEnabled(env)) return
  const t = now()
  const { results: rows } = await env.DB.prepare(
    `UPDATE sheet_outbox SET claimed_at = ?1
     WHERE id IN (SELECT id FROM sheet_outbox WHERE claimed_at IS NULL OR claimed_at < ?2 ORDER BY id LIMIT 50)
     RETURNING id, number, sku, change, reason, at`,
  ).bind(t, t - 300).all<{ id: number; number: string; sku: string; change: number; reason: string; at: number }>()
  if (!rows.length) return
  rows.sort((a, b) => a.id - b.id)

  const before = (await readStock(env).catch(() => null))?.lines
  try {
    await sheets(env, 'POST', `/values/${encodeURIComponent('Movements!A:F')}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
      values: rows.map((r) => [istTime(r.at), r.sku, r.change, r.reason, r.number, '']),
    })
  } catch (error) {
    await env.DB.prepare(`UPDATE sheet_outbox SET claimed_at = NULL WHERE id IN (${rows.map(() => '?').join(',')})`).bind(...rows.map((r) => r.id)).run()
    throw error
  }
  const numbers = [...new Set(rows.map((r) => r.number))]
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sheet_outbox WHERE id IN (${rows.map(() => '?').join(',')})`).bind(...rows.map((r) => r.id)),
    // The sale is in the sheet now: figures read from here on include it.
    // Settled holds are kept a day (for the record), then dropped.
    env.DB.prepare(`UPDATE stock_holds SET settled_at = ?, expires_at = ? WHERE paid = 1 AND number IN (${numbers.map(() => '?').join(',')})`).bind(t, t + 86400, ...numbers),
  ])

  const after = (await readStock(env, true)).lines
  const low: string[] = []
  for (const sku of new Set(rows.map((r) => r.sku))) {
    const now_ = after.get(sku)
    const was = before?.get(sku)
    const crossedLow = now_ && now_.available <= now_.lowLevel && (!was || was.available > now_.lowLevel)
    const soldOut = now_ && now_.available === 0 && (!was || was.available > 0)
    if (now_ && now_.onSale && (crossedLow || soldOut)) {
      low.push(now_.available === 0 ? `${sku}: sold out.` : `${sku}: ${now_.available} left (low-stock level ${now_.lowLevel}).`)
    }
  }
  if (low.length) {
    await sendEmail(env, LOW_STOCK_TO, teamNoticeEmail(env, 'Low stock', [
      'These editions reached their low-stock level after the latest sales:',
      ...low,
      'Add a row on the Production tab of the inventory sheet when the next batch is ready.',
    ]))
  }
}

/** Daily: drop old holds and retry anything the sheet refused. */
export async function inventoryHousekeeping(env: Env): Promise<void> {
  await env.DB.prepare('DELETE FROM stock_holds WHERE expires_at <= ?').bind(now() - 3600).run()
  await flushOutbox(env)
}
