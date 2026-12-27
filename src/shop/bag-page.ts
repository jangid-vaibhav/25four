// /bag/: everything in the bag, with quantities, totals and the way to checkout.
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { MAX_QTY_PER_LINE } from '../../shared/catalogue'
import { artwork, escapeHtml, formatRupees, priceBag, priceHtml, removeFromBag, setQty } from './core'

const root = document.getElementById('bag') as HTMLElement

function render(): void {
  const { lines, subtotal, shipping, total } = priceBag()
  if (!lines.length) {
    root.innerHTML = `
      <p class="lead">Your bag is empty.</p>
      <p><a class="btn-primary btn-inline" href="/shop/kaman/">Shop Kaman</a></p>`
    return
  }
  root.innerHTML = `
    <div class="shop-columns">
      <ul class="bag-lines">${lines.map((l) => `
        <li class="bag-line" data-sku="${l.sku}">
          <a href="/shop/${l.product.id}/?edition=${l.edition.id}" tabindex="-1" aria-hidden="true">${artwork(l.edition, 'shop-art-thumb')}</a>
          <div class="bag-line-body">
            <p class="bag-line-name"><a href="/shop/${l.product.id}/?edition=${l.edition.id}">${escapeHtml(l.product.name)} <b>${escapeHtml(l.edition.name)}</b></a></p>
            <p class="bag-line-meta">${priceHtml(l.edition)} each</p>
            <div class="bag-line-controls">
              <div class="stepper" role="group" aria-label="Quantity of ${escapeHtml(l.edition.name)}">
                <button type="button" data-step="-1" aria-label="One fewer" ${l.qty <= 1 ? 'disabled' : ''}>−</button>
                <span aria-live="polite">${l.qty}</span>
                <button type="button" data-step="1" aria-label="One more" ${l.qty >= MAX_QTY_PER_LINE ? 'disabled' : ''}>+</button>
              </div>
              <button type="button" class="link-button" data-remove>Remove</button>
            </div>
          </div>
          <p class="bag-line-total">${formatRupees(l.lineTotal)}</p>
        </li>`).join('')}
      </ul>
      <aside class="order-summary" aria-label="Order summary">
        <dl>
          <div><dt>Subtotal</dt><dd>${formatRupees(subtotal)}</dd></div>
          <div><dt>Delivery</dt><dd>${shipping ? formatRupees(shipping) : 'Free'}</dd></div>
          <div class="order-summary-total"><dt>Total <small>incl. all taxes</small></dt><dd>${formatRupees(total)}</dd></div>
        </dl>
        <a class="btn-primary" href="/checkout/">Check out</a>
        <p class="account-fine">Lamps ship in batches. We email you when yours is on its way.</p>
      </aside>
    </div>`

  root.querySelectorAll<HTMLElement>('.bag-line').forEach((li) => {
    const sku = li.dataset.sku as string
    const qty = Number(li.querySelector('.stepper span')?.textContent)
    li.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => b.addEventListener('click', () => {
      setQty(sku, qty + Number(b.dataset.step))
      root.querySelector<HTMLButtonElement>(`.bag-line[data-sku="${sku}"] [data-step="${b.dataset.step}"]`)?.focus()
    }))
    li.querySelector('[data-remove]')?.addEventListener('click', () => removeFromBag(sku))
  })
}

window.addEventListener('bag:change', render)
render()
