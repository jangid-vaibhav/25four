import { showAdminLinks, updateBagBadges } from './shop/core'

// Shared header: Shop, account and bag sit in the bar on every screen size,
// as on the Kaman page, so there is no separate phone menu.

// Item count on the bag icon, on every page that has this header.
updateBagBadges()

// Orders link for admin accounts.
showAdminLinks()
