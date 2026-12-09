# Razorpay Webstore brand kit

Brand values taken from the site (`src/index.css`, `public/favicon.svg`,
`public/og-image.jpg`) and the assets in this folder, ready to enter in the
Razorpay Dashboard.

## Colours

| Role | Hex | Where it comes from |
|------|-----|---------------------|
| **Theme colour** (buttons, links, highlights) | `#02144C` | Site ink / indigo, `--theme-ink` |
| Logo colour | `#CD6349` | Terracotta, favicon and OG logo |
| Background | `#FFFFFF` | Site paper, `--paper` |

Use indigo for the theme colour, not terracotta. Razorpay puts white text on
the theme colour: white on `#02144C` has a contrast ratio of about 17:1, while
white on `#CD6349` is about 3.8:1, below the 4.5:1 that small button text
needs. Terracotta stays in the logo, as on the site.

## Logo

| File | Use |
|------|-----|
| `logo-square-terracotta.png` (1024 × 1024) | **Upload this** as the brand logo. Same look as the favicon and app icon. |
| `logo-square-indigo.png` | Alternative if you prefer the logo to match the theme colour. |
| `logo-square-white.png` | Terracotta mark on white, for places with a dark surround. |
| `wordmark-*.png` (1600 × 400, transparent) | Full "25.four" lockup for a store header, if the store offers a wide-logo slot. |
| `banner-indigo-1920x640.png` | Store cover / hero banner. |

For **Title style**, pick **Logo & Text** (the option meant for square logos)
and set the brand name to `25.four`.

## Font

The 25.four brand uses two fonts: Space Grotesk (body, headings and the
"25.four" wordmark) and Platypi (serif). Unbounded appears on the site only
for one product line and is not a brand font. Razorpay applies one
font to all text, so match the body font. Pick the first of these that the
**Font** dropdown offers:

1. Space Grotesk (exact match)
2. DM Sans
3. Manrope
4. Inter
5. Poppins

DM Sans and Manrope are the nearest geometric grotesques to Space Grotesk;
Inter and Poppins are fallbacks.

## Dashboard steps

These settings are shared: they also restyle Checkout, Payment Links, Payment
Pages, Payment Button and Invoices.

1. Log in to the Razorpay Dashboard.
2. **Account & Settings → Branding** (under Checkout settings):
   - Theme Color: `#02144C`
   - Upload `logo-square-terracotta.png`
   - Save.
3. **Checkout Styling** (also under Account & Settings):
   - Brand name and logo: **Logo & Text**, name `25.four`
   - Font: see the list above
   - Background colour: `#FFFFFF`
   - Save.
4. **Webstore**: create the store, add products (Kaman editions), and upload
   `banner-indigo-1920x640.png` as the cover if the store theme has a banner.
5. Once the store has a URL, point the site's **Shop now** link at it
   (`src/App.tsx`, the `header-link` anchor, currently `#details`).

Menu labels vary by account and country, so they may differ slightly from the
names above.

## Regenerating the images

The PNGs are rendered from `public/studio-mark.svg` and the Space Grotesk
variable font (weights 300 for "25." and 700 for "four", as in the site's
wordmark).
