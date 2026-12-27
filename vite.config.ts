import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// On the staging copy (staging.25four.com), every page carries a banner so it
// is never mistaken for the real shop, and search engines are asked to skip it.
const staging = process.env.VITE_SITE_ENV === 'staging'
const stagingBanner = {
  name: 'staging-banner',
  transformIndexHtml(html: string) {
    if (!staging) return html
    return html
      .replace('</head>', '<meta name="robots" content="noindex, nofollow"></head>')
      .replace(/<body([^>]*)>/, '<body$1><div style="position:fixed;bottom:12px;left:12px;z-index:9999;padding:6px 12px;border-radius:999px;background:#5c4100;color:#fff;font:600 12px/1.2 system-ui,sans-serif;letter-spacing:.04em;pointer-events:none">STAGING · test copy</div>')
  },
}

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), stagingBanner],
  build: {
    rollupOptions: {
      input: {
        main: page('./index.html'),
        privacy: page('./privacy/index.html'),
        terms: page('./terms/index.html'),
        shippingReturns: page('./shipping-returns/index.html'),
        warrantyCare: page('./warranty-care/index.html'), account: page('./account/index.html'),
        bag: page('./bag/index.html'),
        shop: page('./shop/index.html'),
        shopKaman: page('./shop/kaman/index.html'),
        checkout: page('./checkout/index.html'),
        order: page('./order/index.html'),
        admin: page('./admin/index.html'),
        contact: page('./contact/index.html'),
      },
    },
  },
})
