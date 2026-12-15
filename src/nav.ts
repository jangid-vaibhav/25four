import { showAdminLinks, updateBagBadges } from './shop/core'

// Phone menu: the button in the header opens the links as a full-screen list.
// While it is open the page behind is inert and does not scroll; Escape,
// a link or widening the window closes it.
const header = document.querySelector<HTMLElement>('.legal-header')
const toggle = header?.querySelector<HTMLButtonElement>('.menu-toggle')
const menu = header?.querySelector<HTMLElement>('#site-menu')

if (header && toggle && menu) {
  const behind = [...document.querySelectorAll<HTMLElement>('body > main, body > footer')]
  const phone = window.matchMedia('(max-width: 650px)')

  const setOpen = (open: boolean, returnFocus = false) => {
    header.classList.toggle('menu-open', open)
    document.documentElement.classList.toggle('menu-locked', open)
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu')
    for (const el of behind) el.inert = open
    if (open) menu.querySelector('a')?.focus()
    else if (returnFocus) toggle.focus()
  }

  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'))
  menu.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) setOpen(false) })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && header.classList.contains('menu-open')) setOpen(false, true)
  })
  phone.addEventListener('change', () => setOpen(false))
}

// Item count on the bag icon, on every page that has this header.
updateBagBadges()

// Orders link for admin accounts.
showAdminLinks()
