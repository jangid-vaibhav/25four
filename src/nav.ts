import { showAdminLinks, updateBagBadges } from './shop/core'

// Shared header: Shop, account and bag sit in the bar on every screen size,
// as on the Kaman page, so there is no separate phone menu.

// Item count on the bag icon, on every page that has this header.
updateBagBadges()

// Orders link for admin accounts.
showAdminLinks()

// Sticky header: slims down once the page has scrolled.
const header = document.querySelector<HTMLElement>('.legal-header')
if (header) {
  let stuck = false
  const update = () => {
    const now = window.scrollY > 8
    if (now !== stuck) { stuck = now; header.classList.toggle('is-stuck', now) }
  }
  update()
  window.addEventListener('scroll', update, { passive: true })
}
