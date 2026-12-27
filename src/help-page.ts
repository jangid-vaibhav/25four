// /help/: questions and the "Write to us" form.
import './legal.css'
import './nav'
import './account.css'
import { renderHelp } from './help'

renderHelp(document.getElementById('help') as HTMLElement, { heading: 'h2' })
