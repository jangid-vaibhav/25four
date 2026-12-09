// Entry for the policy pages: loads the brand fonts and styles.
import './legal.css'
import './nav'

// On phones the tables stack into one block per row. Copy each column's
// heading onto its cells so the stacked values keep their labels.
for (const table of document.querySelectorAll('.legal-main table')) {
  const labels = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '')
  for (const row of table.querySelectorAll('tbody tr')) {
    row.querySelectorAll('td').forEach((td, i) => { if (labels[i]) td.dataset.label = labels[i] })
  }
}
