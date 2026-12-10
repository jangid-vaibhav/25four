// /shop/: every edition on sale, as a grid of cards.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { products } from '../../shared/catalogue'
import { artwork, escapeHtml, priceHtml } from './core'

const grid = document.getElementById('shop-grid') as HTMLElement
grid.innerHTML = products.flatMap((product) =>
  product.editions.filter((e) => e.onSale).map((edition) => `
    <a class="shop-card" href="/shop/${product.id}/?edition=${edition.id}">
      ${artwork(edition)}
      <span class="shop-card-text">
        <span class="shop-card-name">${escapeHtml(product.name)} <b>${escapeHtml(edition.name)}</b></span>
        <span class="shop-card-price">${priceHtml(edition)}</span>
      </span>
    </a>`),
).join('')
