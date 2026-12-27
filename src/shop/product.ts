// /shop/kaman/: the buying page. Choose an edition and quantity, then add to
// the bag (a panel slides in) or buy now (straight to checkout).
import '../legal.css'
import '../nav'
import '../account.css'
import './shop.css'
import { MAX_QTY_PER_LINE, OFFER_LABEL, SHIPPING, kaman, onOffer, type Edition } from '../../shared/catalogue'
import { createEditionTheme } from '../editionTheme'
import { renderContact } from '../contact'
import { PAYMENTS_TEST_MODE, addToBag, artwork, escapeHtml, fetchStock, formatRupees, priceBag, priceHtml, type StockStatus } from './core'

const root = document.getElementById('product') as HTMLElement
const product = kaman
const onSale = product.editions.filter((e) => e.onSale)
const requested = new URLSearchParams(location.search).get('edition')
let edition: Edition = onSale.find((e) => e.id === requested) ?? onSale[0]

const deliveryNote = SHIPPING.flat === 0
  ? 'Free delivery across India.'
  : SHIPPING.freeAbove > 0 ? `Free delivery on orders over ${formatRupees(SHIPPING.freeAbove)}.` : `Delivery ${formatRupees(SHIPPING.flat)}.`

function render(): void {
  document.title = `Buy Kaman ${edition.name} | 25.four`
  // The header takes the chosen edition's ink, as on the Kaman page.
  document.documentElement.style.setProperty('--header-ink', createEditionTheme(edition.color).ink)
  root.innerHTML = `
    <div class="product-media">${artwork(edition, 'shop-art-large')}</div>
    <div class="product-info">
      <p class="product-eyebrow">Table lamp</p>
      <h1>${escapeHtml(product.name)} <span>${escapeHtml(edition.name)}</span></h1>
      <p class="product-price">${priceHtml(edition)} <small>incl. all taxes</small></p>${onOffer(edition) && OFFER_LABEL ? `<p class="product-offer">${OFFER_LABEL} · save ${formatRupees(edition.mrp - edition.price)}</p>` : ''}
      ${PAYMENTS_TEST_MODE ? '<p class="test-mode-note"><strong>Test mode.</strong> The shop is not open yet, and no real orders are taken.</p>' : ''}
      <p class="product-summary">${escapeHtml(product.summary)}</p>
      <p class="stock-note" aria-live="polite"></p>

      ${onSale.length > 1 ? `<fieldset class="edition-picker">
        <legend>Edition <span>${escapeHtml(edition.name)}</span></legend>
        <div>${onSale.map((e) => `
          <label class="swatch" style="--ink:${e.color}" title="${escapeHtml(e.name)}">
            <input type="radio" name="edition" value="${e.id}" ${e.id === edition.id ? 'checked' : ''} />
            <span class="visually-hidden">${escapeHtml(e.name)}</span>
          </label>`).join('')}
        </div>
      </fieldset>` : ''}

      <div class="product-qty">
        <label for="qty">Quantity</label>
        <select id="qty">${Array.from({ length: MAX_QTY_PER_LINE }, (_, i) => `<option>${i + 1}</option>`).join('')}</select>
      </div>

      <div class="product-actions">
        <button type="button" class="btn-primary" id="buy-now">Buy now</button>
        <button type="button" class="btn-secondary" id="add-to-bag">Add to bag</button>
      </div>
      <ul class="product-promises">
        <li>${deliveryNote}</li>
        <li>Made by hand in Jaipur. Lamps ship in batches: we email you when yours is on its way, and you can cancel for a full refund until then.</li>
        <li><a href="/shipping-returns/">Shipping &amp; returns</a> · <a href="/warranty-care/">Warranty</a></li>
      </ul>

      <h2>Specifications</h2>
      <dl class="product-specs">${product.specs.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
    </div>`

  root.querySelectorAll<HTMLInputElement>('input[name="edition"]').forEach((input) => input.addEventListener('change', () => {
    const qty = (root.querySelector('#qty') as HTMLSelectElement).value
    edition = onSale.find((e) => e.id === input.value) ?? edition
    history.replaceState(null, '', `?edition=${edition.id}`)
    render()
    ;(root.querySelector('#qty') as HTMLSelectElement).value = qty
    root.querySelector<HTMLInputElement>(`input[value="${edition.id}"]`)?.focus()
  }))
  const qty = () => Number((root.querySelector('#qty') as HTMLSelectElement).value)
  root.querySelector('#add-to-bag')?.addEventListener('click', () => {
    const inBag = addToBag(edition.sku, qty())
    openPanel(edition, inBag)
  })
  root.querySelector('#buy-now')?.addEventListener('click', () => {
    addToBag(edition.sku, qty())
    location.href = '/checkout/'
  })
  applyStock()
}

// ---------- stock from the inventory sheet ----------

let stock: Record<string, StockStatus> | null = null

function applyStock(): void {
  const s = stock?.[edition.sku]
  const note = root.querySelector('.stock-note') as HTMLElement
  const select = root.querySelector('#qty') as HTMLSelectElement
  const buttons = root.querySelectorAll<HTMLButtonElement>('#buy-now, #add-to-bag')
  root.querySelectorAll<HTMLElement>('.swatch').forEach((label) => {
    const input = label.querySelector('input') as HTMLInputElement
    const sku = onSale.find((e) => e.id === input.value)?.sku ?? ''
    label.classList.toggle('swatch-out', stock?.[sku]?.status === 'sold_out' || stock?.[sku]?.status === 'off')
  })
  if (!s) return
  if (s.status === 'sold_out' || s.status === 'off') {
    note.textContent = 'Sold out. Each lamp is made by hand; this edition will be back soon.'
    note.classList.add('stock-out')
    buttons.forEach((b) => { b.disabled = true })
    select.disabled = true
    return
  }
  if (s.status === 'low') {
    note.textContent = s.left === 1 ? 'Only 1 left.' : `Only ${s.left} left.`
    for (const option of [...select.options]) if (Number(option.value) > s.left) option.remove()
  }
}

void fetchStock().then((s) => {
  stock = s
  if (s) applyStock()
})

// ---------- the panel that slides in after "Add to bag" ----------

let panel: HTMLDialogElement | null = null

function openPanel(added: Edition, inBag: number): void {
  panel?.remove()
  const { total, lines } = priceBag()
  const count = lines.reduce((s, l) => s + l.qty, 0)
  panel = document.createElement('dialog')
  panel.className = 'bag-panel'
  panel.setAttribute('aria-label', 'Added to your bag')
  panel.innerHTML = `
    <div class="bag-panel-head">
      <p class="bag-panel-title">Added to your bag</p>
      <button type="button" class="bag-panel-close" aria-label="Close"><svg viewBox="0 0 256 256" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M204.24,195.76a6,6,0,1,1-8.48,8.48L128,136.49,60.24,204.24a6,6,0,0,1-8.48-8.48L119.51,128,51.76,60.24a6,6,0,0,1,8.48-8.48L128,119.51l67.76-67.75a6,6,0,0,1,8.48,8.48L136.49,128Z"/></svg></button>
    </div>
    <div class="bag-panel-item">
      ${artwork(added, 'shop-art-thumb')}
      <div><p class="bag-line-name">${escapeHtml(product.name)} <b>${escapeHtml(added.name)}</b></p>
      <p class="bag-line-meta">In your bag: ${inBag} · ${formatRupees(added.price)} each</p></div>
    </div>
    <p class="bag-panel-total"><span>${count} item${count === 1 ? '' : 's'}</span><span>${formatRupees(total)}</span></p>
    <a class="btn-primary" href="/checkout/">Check out</a>
    <a class="btn-secondary" href="/bag/">View bag</a>
    <button type="button" class="link-button bag-panel-continue">Continue shopping</button>`
  document.body.append(panel)
  const close = () => { panel?.close(); panel?.remove(); panel = null; (root.querySelector('#add-to-bag') as HTMLElement | null)?.focus() }
  panel.querySelector('.bag-panel-close')?.addEventListener('click', close)
  panel.querySelector('.bag-panel-continue')?.addEventListener('click', close)
  panel.addEventListener('click', (e) => { if (e.target === panel) close() })
  panel.addEventListener('cancel', (e) => { e.preventDefault(); close() })
  panel.showModal()
  ;(panel.querySelector('.btn-primary') as HTMLElement).focus()
}

render()

renderContact(document.getElementById('contact') as HTMLElement)
