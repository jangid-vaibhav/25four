// The product catalogue: one file read by both the website (to show products)
// and the Worker (to charge for them). The Worker never trusts a price sent by
// the browser; it always recalculates the order from this file.
//
// Prices are whole rupees, GST included. `price` is what the customer pays;
// `mrp` is the maximum retail price, shown struck through while `price` is lower.

export interface Edition {
  /** Stock-keeping unit, used in the bag, orders and the inventory sheet. */
  sku: string
  id: string
  name: string
  /** Ink colour of the edition, used for swatches and placeholder artwork. */
  color: string
  /** One or two plain lines about this edition: shown on the home page and the product page. */
  note: string
  /** Selling price: whole rupees, GST included. This is what is charged. */
  price: number
  /** Maximum retail price, GST included. Shown struck through when above `price`. */
  mrp: number
  /** Shown in the shop. Set false to hide an edition from sale. */
  onSale: boolean
}

export interface Product {
  id: string
  name: string
  model: string
  summary: string
  /** GST rate included in the prices, in percent (for invoices). */
  gstRate: number
  /** HSN code for invoices. */
  hsn: string
  /** Packed weight in grams and box size in mm, for shipping. */
  shipping: { weightG: number; lengthMm: number; widthMm: number; heightMm: number }
  specs: [string, string][]
  editions: Edition[]
}

export const kaman: Product = {
  id: 'kaman',
  name: 'Kaman',
  model: '25F-KAM-01',
  summary: 'Four arches around a single light. Sized for a bedside or a desk.',
  gstRate: 18,
  hsn: '9405',
  shipping: { weightG: 1000, lengthMm: 203, widthMm: 203, heightMm: 203 },
  specs: [
    ['Model', '25F-KAM-01'],
    ['Size', '160 mm high, 200 mm wide'],
    ['Material', 'PLA, a plant-based plastic'],
    ['Made', '3D printed in Jaipur, India'],
    ['Light', 'Warm white, 3000K'],
    ['Power', '220–240V AC, 50Hz'],
  ],
  editions: [
    { sku: 'KAM-01-BAGRU', id: 'bagru', name: 'Bagru', color: '#02144c', note: 'Deep indigo and white, the colours of Bagru block printing.', price: 1599, mrp: 1999, onSale: true },
    { sku: 'KAM-01-PIPAR', id: 'pipar', name: 'Pipar', color: '#376886', note: 'A softer blue. Named after Pipar, where cloth is block printed and dyed in indigo.', price: 1599, mrp: 1999, onSale: true },
    { sku: 'KAM-01-KOTA', id: 'kota', name: 'Kota', color: '#647991', note: 'Slate blue. Named after Kota, home of the blue-grey stone that carries its name.', price: 1599, mrp: 1999, onSale: true },
    { sku: 'KAM-01-SIKAR', id: 'sikar', name: 'Sikar', color: '#4f725f', note: 'Muted green. Named after Sikar, in the painted-haveli country of Shekhawati.', price: 1599, mrp: 1999, onSale: true },
    { sku: 'KAM-01-BARMER', id: 'barmer', name: 'Barmer', color: '#b78b42', note: 'Desert ochre. Named after Barmer, in the Thar.', price: 1599, mrp: 1999, onSale: true },
    { sku: 'KAM-01-SANGANER', id: 'sanganer', name: 'Sanganer', color: '#b46548', note: 'Terracotta. Named after Sanganer, known for its fine floral block prints.', price: 1599, mrp: 1999, onSale: true },
  ],
}

export const products: Product[] = [kaman]

/**
 * True while Razorpay uses test keys: the shop shows a notice that no real
 * money is taken. Set false when the Worker switches to rzp_live_ keys.
 */
export const PAYMENTS_TEST_MODE = true

/** Label shown next to a price below the MRP. Set '' to hide it. */
export const OFFER_LABEL = 'Introductory price'

/** True when an edition is selling below its MRP. */
export function onOffer(edition: Edition): boolean {
  return edition.mrp > edition.price
}

/** Shipping rule, in whole rupees. PLACEHOLDER: free shipping on every order. */
export const SHIPPING = { flat: 0, freeAbove: 0 }

/** Most of one item a single order can hold. */
export const MAX_QTY_PER_LINE = 5

export interface CatalogueLine { product: Product; edition: Edition }

export function findSku(sku: string): CatalogueLine | null {
  for (const product of products) {
    const edition = product.editions.find((e) => e.sku === sku)
    if (edition) return { product, edition }
  }
  return null
}

export function shippingFor(subtotal: number): number {
  if (subtotal <= 0) return 0
  if (SHIPPING.freeAbove > 0 && subtotal >= SHIPPING.freeAbove) return 0
  return SHIPPING.flat
}

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`
}
