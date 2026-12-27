// /shop/: every edition on sale, as a grid of cards, then those coming soon.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { products } from '../../shared/catalogue'
import { artwork, escapeHtml, fetchStock, priceHtml } from './core'

const grid = document.getElementById('shop-grid') as HTMLElement
grid.innerHTML = products.flatMap((product) => [
  ...product.editions.filter((e) => e.onSale).map((edition) => `
    <a class="shop-card" data-sku="${edition.sku}" href="/shop/${product.id}/?edition=${edition.id}">
      ${artwork(edition)}
      <span class="shop-card-text">
        <span class="shop-card-name">${escapeHtml(product.name)} <b>${escapeHtml(edition.name)}</b></span>
        <span class="shop-card-price">${priceHtml(edition)}</span>
      </span>
    </a>`),
  // Coming soon: greyed out and blurred, not a link. Each will be its own
  // piece rather than a colour of this one, so no colour or price is shown.
  ...product.editions.filter((e) => !e.onSale && e.comingSoon).map((edition) => `
    <div class="shop-card is-coming" aria-label="${escapeHtml(edition.name)}, coming soon">
      <div class="shop-card-veil" aria-hidden="true">${artwork(edition)}</div>
      <span class="shop-card-text">
        <span class="shop-card-name"><b>${escapeHtml(edition.name)}</b></span>
        <span class="shop-card-soon">Coming soon</span>
      </span>
    </div>`),
]).join('')

// Sold-out editions stay listed, marked.
void fetchStock().then((stock) => {
  if (!stock) return
  grid.querySelectorAll<HTMLElement>('a.shop-card').forEach((card) => {
    const s = stock[card.dataset.sku ?? '']
    const label = s?.status === 'sold_out' || s?.status === 'off' ? 'Sold out' : s?.status === 'low' ? `Only ${s.left} left` : ''
    if (!label) return
    const tag = document.createElement('span')
    tag.className = `shop-card-stock${s?.status === 'low' ? ' is-low' : ''}`
    tag.textContent = label
    card.querySelector('.shop-card-text')?.after(tag)
  })
})
