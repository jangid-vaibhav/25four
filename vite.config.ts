import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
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
      },
    },
  },
})
