// Daily check against the Cloudflare free plan's limits. Cloudflare has no
// built-in alert for this (its usage alerts only cover paid usage), so the
// daily job reads yesterday's numbers from Cloudflare's analytics and emails
// the team when anything passes half of its free daily allowance.
//
// Needs CF_ANALYTICS_TOKEN, a Cloudflare API token that can only read account
// analytics, saved as a secret. Without it the check is skipped.

import { type Env } from './http'
import { sendEmail, teamNoticeEmail } from './mail'

const FREE_LIMITS = {
  requests: { limit: 100_000, label: 'requests to api.25four.com' },
  rowsRead: { limit: 5_000_000, label: 'database rows read' },
  rowsWritten: { limit: 100_000, label: 'database rows written' },
} as const
const WARN_AT = 0.5
const ALERT_TO = 'support@25four.com'

const QUERY = `query($a: String!, $s: Time!, $e: Time!, $d: Date!) { viewer { accounts(filter: {accountTag: $a}) {
  workersInvocationsAdaptive(limit: 100, filter: {datetime_geq: $s, datetime_lt: $e}) { sum { requests } }
  d1AnalyticsAdaptiveGroups(limit: 10, filter: {date: $d}) { sum { rowsRead rowsWritten } }
} } }`

interface UsageResponse {
  data?: { viewer?: { accounts?: Array<{
    workersInvocationsAdaptive?: Array<{ sum: { requests: number } }>
    d1AnalyticsAdaptiveGroups?: Array<{ sum: { rowsRead: number; rowsWritten: number } }>
  }> } }
  errors?: Array<{ message: string }> | null
}

/** Yesterday's usage (a UTC day, which is how Cloudflare resets free limits). */
export async function yesterdaysUsage(env: Env, now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const start = new Date(end.getTime() - 86_400_000)
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { a: env.CF_ACCOUNT_ID, s: start.toISOString(), e: end.toISOString(), d: start.toISOString().slice(0, 10) } }),
  })
  const result = (await response.json()) as UsageResponse
  const account = result.data?.viewer?.accounts?.[0]
  if (!response.ok || result.errors?.length || !account) {
    throw new Error(`analytics query failed: ${response.status} ${result.errors?.map((e) => e.message).join('; ') ?? ''}`)
  }
  const sum = <T>(rows: T[] | undefined, pick: (row: T) => number) => (rows ?? []).reduce((total, row) => total + pick(row), 0)
  return {
    day: start.toISOString().slice(0, 10),
    requests: sum(account.workersInvocationsAdaptive, (r) => r.sum.requests),
    rowsRead: sum(account.d1AnalyticsAdaptiveGroups, (r) => r.sum.rowsRead),
    rowsWritten: sum(account.d1AnalyticsAdaptiveGroups, (r) => r.sum.rowsWritten),
  }
}

export async function checkUsage(env: Env): Promise<void> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return
  const usage = await yesterdaysUsage(env)
  const over = (Object.keys(FREE_LIMITS) as Array<keyof typeof FREE_LIMITS>)
    .filter((key) => usage[key] >= FREE_LIMITS[key].limit * WARN_AT)
    .map((key) => {
      const { limit, label } = FREE_LIMITS[key]
      return `${usage[key].toLocaleString('en-IN')} ${label}: ${Math.round((usage[key] / limit) * 100)}% of the free ${limit.toLocaleString('en-IN')} a day.`
    })
  console.log('Usage', JSON.stringify(usage))
  if (over.length === 0) return
  await sendEmail(env, ALERT_TO, teamNoticeEmail(env, 'Usage alert: past half of the Cloudflare free plan', [
    `On ${usage.day} (UTC), the site used more than half of a free daily allowance:`,
    ...over,
    'Nothing is broken yet. If usage reaches 100%, extra requests are refused until midnight UTC. To remove the limits, upgrade to Workers Paid ($5 a month) in the Cloudflare dashboard under Workers & Pages, Plans.',
  ]))
}
