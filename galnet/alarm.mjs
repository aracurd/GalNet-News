// Warns on the news and the map while the player's property is under attack, and leads to the fleet page.
import {label, raids} from './fleet.mjs'

const known = new Set(), dismissed = new Set()
const box = document.createElement('div'), link = document.createElement('a'), title = document.createElement('b'), text = document.createElement('span')
const close = document.createElement('button')
box.id = 'alarm'
box.hidden = true
box.setAttribute('role', 'alert')
link.append(title, text)
close.textContent = '×'
close.setAttribute('aria-label', 'Dismiss until the next attack')
box.append(link, close)
document.body.append(box)

let shown = []
close.onclick = () => {
  for (const entry of shown) dismissed.add(entry.head.id)
  box.hidden = true
}
const put = (node, words) => { if (node.textContent !== words) node.textContent = words }

async function poll() {
  if (!document.hidden) {
    try {
      const answer = await fetch('/fleet/live', {cache: 'no-store', signal: AbortSignal.timeout(8000)})
      if (!answer.ok) throw new Error(answer.status)
      const {now, fresh} = raids((await answer.json())?.fleet?.items ?? [], known)
      for (const entry of fresh) dismissed.delete(entry.head.id)
      shown = now.filter(entry => !dismissed.has(entry.head.id))
      if (shown.length) {
        const [{head, ships}] = shown
        link.href = head.size === 'station' ? '/fleet#stations' : '/fleet'
        put(title, label(shown[0]) + ' under attack')
        put(text, 'Lowest hull ' + Math.min(...[head, ...ships].map(ship => ship.hull)) + '% · ' + head.sector + (shown.length > 1 ? ' · and ' + (shown.length - 1) + ' more' : ''))
      }
      box.hidden = !shown.length
    } catch {
      box.hidden = true  // An old warning would mislead.
    }
  }
  setTimeout(poll, 3000)
}
poll()
