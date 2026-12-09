// Stops a build that would publish a policy page with details still to fill in.
import { readFileSync } from 'node:fs'

const pages = ['privacy/index.html', 'terms/index.html', 'shipping-returns/index.html', 'warranty-care/index.html']
const missing = pages.flatMap((page) =>
  [...readFileSync(new URL(`../${page}`, import.meta.url), 'utf8').matchAll(/\[TODO: ([^\]]+)\]/g)]
    .map((match) => `  ${page}: ${match[1]}`),
)

if (missing.length) {
  console.error(`Legal pages still have ${missing.length} details to fill in:\n${missing.join('\n')}`)
  process.exit(1)
}
