// Entry for the policy pages: loads the brand fonts and styles, and shows a
// hairline under the sticky header once the page has scrolled.
import './legal.css'

const header = document.querySelector('.legal-header')
if (header) {
  const update = () => header.classList.toggle('is-stuck', window.scrollY > 4)
  update()
  window.addEventListener('scroll', update, { passive: true })
}
