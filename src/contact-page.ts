// /contact/: the "Write to us" form.
import './legal.css'
import './nav'
import './account.css'
import { renderContact } from './contact'

renderContact(document.getElementById('contact') as HTMLElement, { title: false })
