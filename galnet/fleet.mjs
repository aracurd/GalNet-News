// The player's stations, fleets and ships with their health and current action. Read-only.
const GROUPS = ['No group', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']
const LOW = 75, CRITICAL = 35  // Hull percent.
const ATTACK = 15  // Seconds in game time for which a hit counts as an attack in progress.

export const tone = hull => hull < CRITICAL ? 'bad' : hull < LOW ? 'low' : ''
export const attacked = item => item.hit != null && item.hit <= ATTACK
export const average = (items, key) => {
  const known = items.filter(i => i[key] != null)
  return known.length ? Math.floor(known.reduce((sum, i) => sum + i[key], 0) / known.length) : null
}
export function doing(item) {
  const parts = [item.command, item.action].filter(Boolean)
  return parts.join(' · ') || (item.docked ? 'Docked' : item.size === 'station' ? '' : 'No orders')
}

/** The order icons of a ship as [icon, tone], in the game's own order: behaviour, current order, docked. */
export function signs(item) {
  const {order, behaviour, docked} = item, list = []
  if (behaviour && behaviour !== order && behaviour !== 'wait') list.push([behaviour, 'auto'])
  if (order) list.push([order, item.failed ? 'failed' : item.passing || order === behaviour ? 'auto' : ''])
  if (docked && order !== 'dockat') list.push(['dockat', ''])
  return list
}

// Each entry of the list has the object at its head and every ship below it, however deep.
export function arrange(items) {
  const byId = new Map(items.map(i => [i.id, i])), below = new Map()
  for (const item of items) {
    if (!byId.has(item.leader)) continue
    if (!below.has(item.leader)) below.set(item.leader, [])
    below.get(item.leader).push(item)
  }
  const everyone = (id, seen = new Set([id])) => (below.get(id) ?? []).flatMap(i => seen.has(i.id) ? [] : (seen.add(i.id), [i, ...everyone(i.id, seen)]))
  const label = e => e.ships.length && e.head.fleet || e.head.name
  const entries = items.filter(i => i.size === 'station' || !byId.has(i.leader))
    .map(head => ({head, ships: everyone(head.id)}))
    .sort((a, b) => label(a).localeCompare(label(b), 'en', {numeric: true}) || a.head.id.localeCompare(b.head.id))
  return {below, sections: [
    ['Stations & Subordinates', entries.filter(e => e.head.size === 'station')],
    ['Fleets', entries.filter(e => e.head.size !== 'station' && e.ships.length)],
    ['Unassigned Ships', entries.filter(e => e.head.size !== 'station' && !e.ships.length)]
  ].filter(([, list]) => list.length)}
}

export function groupsOf(ships) {
  const groups = new Map()
  for (const ship of ships) {
    if (!groups.has(ship.group)) groups.set(ship.group, [])
    groups.get(ship.group).push(ship)
  }
  return [...groups].sort(([a], [b]) => (a || 99) - (b || 99)).map(([number, list]) => ({
    number, name: GROUPS[number] ?? 'Group ' + number, job: list[0].job,
    ships: list.sort((a, b) => a.hull - b.hull || (a.shield ?? 100) - (b.shield ?? 100) || a.id.localeCompare(b.id))}))
}

export const clock = seconds => [seconds / 3600, seconds / 60 % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':')

function start() {
  const $ = id => document.getElementById(id)
  const el = (tag, cls, ...children) => {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    node.append(...children.flat().filter(c => c != null && c !== ''))
    return node
  }
  const SVG = 'http://www.w3.org/2000/svg'
  const drawing = (d, cls) => {
    const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    if (cls) svg.setAttribute('class', cls)
    path.setAttribute('d', d)
    path.setAttribute('fill-rule', 'evenodd')
    svg.append(path)
    return svg
  }
  const SHAPES = {s: 'M12 5 21 19H3z', m: 'M12 3 20 13H4zM4 15h16v4H4z', l: 'M12 1 19 9H5zM5 11h14l2 4H3zM3 17h18v4H3z',
    station: 'M12 1 22 6.5V17.5L12 23 2 17.5V6.5zM12 6 6.5 9v6L12 18l5.5-3V9z', cargo: 'M4 4h16v16l-8-4-8 4z'}
  const icon = i => drawing(['trade', 'mine'].includes(i.role) ? SHAPES.cargo : SHAPES[i.size === 'xl' ? 'l' : i.size], 'size')
  const fill = (value, color) => {
    const track = el('i', ''), bar = el('b', '')
    bar.style.width = (value ?? 0) + '%'
    bar.style.background = color
    track.append(bar)
    return track
  }
  const hullColor = hull => ({bad: 'var(--bad)', low: 'var(--low)'})[tone(hull)] ?? 'var(--hull)'
  const bar = (label, value, color) => el('div', 'level', el('span', '', label), fill(value, color), el('span', '', value == null ? '–' : value + '%'))
  const worst = list => Math.min(100, ...list.map(i => i.hull))
  const duo = list => list.length ? el('span', 'duo', fill(average(list, 'shield'), 'var(--shield)'), fill(average(list, 'hull'), hullColor(worst(list)))) : el('span', 'duo')
  const title = i => i.name + ' (' + i.id + ')'
  const ships = n => n === 1 ? '1 ship' : n + ' ships'
  const state = list => {
    const hurt = list.filter(i => i.hull < LOW).length
    if (list.some(attacked)) return el('span', 'bad', 'Under attack' + (hurt ? ', ' + hurt + ' damaged' : ''))
    return hurt ? el('span', tone(worst(list)), list.length === 1 ? 'Hull ' + list[0].hull + '%' : hurt + ' of ' + list.length + ' damaged')
      : el('span', 'muted', list.length === 1 ? '' : ships(list.length))
  }

  const SIGN = 28  // Pixels.
  let art = null
  const picture = new Image()
  picture.src = '/orders.png'
  Promise.all([fetch('/orders.json').then(answer => answer.json()), picture.decode()])
    .then(([index]) => { art = {...index, width: picture.naturalWidth}; draw() }, () => { /* Without the game's artwork the words stay. */ })
  const KEY = 'galnet.fleet.closed'
  let closed = new Set(), picked = null, frame = null, held = false, failures = 0
  try { closed = new Set(JSON.parse(localStorage.getItem(KEY)) ?? []) } catch { /* Storage can be off. */ }

  const act = (key, node, click) => {
    node.dataset.key = key
    node.addEventListener('click', () => { click(); draw() })
    return node
  }
  // Shows what a ship does. The words stay as the tooltip and for screen readers, and stand in for a missing icon.
  function orders(ship) {
    const text = doing(ship), list = signs(ship)
    if (!text) return el('span', 'orders')
    if (!art || !list.length || !list.every(([name]) => art.icons['order_' + name])) return el('span', 'orders ' + (ship.failed ? 'failed' : ''), text)
    const node = el('span', 'orders', list.map(([name, look]) => {
      const sign = el('i', look), [x, y] = art.icons['order_' + name], scale = SIGN / art.side
      sign.style.webkitMask = `url(/orders.png) ${-x * scale}px ${-y * scale}px / ${art.width * scale}px auto no-repeat`
      return sign
    }))
    node.title = text
    node.setAttribute('role', 'img')
    node.setAttribute('aria-label', text)
    return node
  }
  function shipRow(ship) {
    return el('div', 'ship', icon(ship),
      el('div', 'name ' + tone(ship.hull), title(ship), attacked(ship) ? el('small', 'bad', 'Under attack') : null), orders(ship),
      el('div', '', bar('Shield', ship.shield, 'var(--shield)'), bar('Hull', ship.hull, hullColor(ship.hull))))
  }
  // The groups under one leader, and below each ship the groups that it leads in turn.
  function groups(leader, below, path = new Set()) {
    if (path.has(leader.id)) return []
    path = new Set(path).add(leader.id)
    return groupsOf(below.get(leader.id) ?? []).flatMap(g => {
      const key = leader.id + '/' + g.number, open = !closed.has(key)
      const head = act('g' + key, el('button', 'group', drawing('M8 4l8 8-8 8'),
        el('span', '', el('strong', '', g.name), el('span', 'muted', g.job)), el('span', 'side', state(g.ships).textContent ? state(g.ships) : el('span', 'muted', '1 ship')), duo(g.ships)), () => {
        if (!closed.delete(key)) closed.add(key)
        try { localStorage.setItem(KEY, JSON.stringify([...closed])) } catch { /* Lasts until the page closes. */ }
      })
      head.setAttribute('aria-expanded', open)
      return [head, ...(open ? [el('div', 'members', g.ships.flatMap(ship => [shipRow(ship), ...groups(ship, below, path)]))] : [])]
    })
  }
  function draw() {
    const items = frame?.fleet?.items
    $('main').hidden = !items?.length
    $('notice').textContent = items?.length ? '' : failures ? 'GalNet News does not answer. Is X4 running?'
      : !frame ? 'No game data. Start X4 and load a save.' : !frame.fleet ? 'Waiting for the first reading of your ships.' : 'You own no ships or stations yet.'
    $('source').textContent = failures ? 'Offline' : frame ? 'Live' : 'Waiting'
    $('source').className = !failures && frame ? 'live' : ''
    $('time').textContent = frame ? clock(frame.time) : ''
    if (!items?.length) return
    const focus = document.activeElement?.dataset?.key
    const {below, sections} = arrange(items), entries = sections.flatMap(([, list]) => list)
    const entry = entries.find(e => e.head.id === picked) ?? entries.find(e => e.head.size !== 'station' && e.ships.length) ?? entries[0]
    if (entry.head.id !== picked) $('main').classList.remove('open')
    $('list').replaceChildren(...sections.flatMap(([name, list]) => [el('h3', '', name), ...list.map(e => {
      const {head} = e, station = head.size === 'station', all = [head, ...e.ships], fleet = !station && e.ships.length
      const node = act('i' + head.id, el('button', 'item ' + (all.some(attacked) ? 'bad' : tone(worst(all))), icon(head),
        el('span', 'name', fleet && head.fleet ? el('small', '', head.fleet) : null, title(head)), orders(head),
        el('span', 'side', el('span', '', head.sector), station && !e.ships.length && !attacked(head) && head.hull >= LOW ? el('span', 'muted', 'No ships') : state(station && e.ships.length && !attacked(head) && head.hull >= LOW ? e.ships : all)),
        duo(station ? e.ships : all)), () => {
        picked = head.id
        $('main').classList.add('open')
        $('ships').scrollTop = 0
      })
      node.setAttribute('aria-pressed', e === entry)
      return node
    })]))
    const {head} = entry, station = head.size === 'station', counted = station ? entry.ships : [head, ...entry.ships]
    const figure = (value, label) => el('div', '', el('strong', '', value), el('span', 'muted', label))
    const percent = (list, key) => { const v = average(list, key); return v == null ? '–' : v + '%' }
    const named = !station && entry.ships.length && head.fleet
    $('top').replaceChildren(
      act('back', Object.assign(el('button', '', '‹ All property'), {id: 'back'}), () => $('main').classList.remove('open')),
      el('h2', '', named ? head.fleet : title(head)),
      el('p', 'muted', (named ? 'Led by ' + title(head) + ', ' : '') + head.sector),
      counted.length > 1 ? el('div', 'sum', figure(percent(counted, 'shield'), 'Average shield'), figure(percent(counted, 'hull'), 'Average hull'),
        figure(counted.filter(i => i.hull < 100).length + ' of ' + counted.length, 'Ships below full hull')) : '')
    $('ships').replaceChildren(shipRow(head), ...groups(head, below),
      ...(station && !entry.ships.length ? [el('p', 'empty', 'No ships are assigned to this station.')] : []),
      ...(frame.fleet.truncated ? [el('p', 'empty', 'You own more ships than one reading can hold. Some are missing.')] : []))
    if (focus) document.querySelector('[data-key="' + CSS.escape(focus) + '"]')?.focus({preventScroll: true})
  }
  // A redraw between press and release would swallow the tap.
  addEventListener('pointerdown', () => { held = true })
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => { held = false })

  async function poll() {
    if (!document.hidden) {
      try {
        const answer = await fetch('/fleet/live', {cache: 'no-store', signal: AbortSignal.timeout(8000)})
        if (!answer.ok) throw new Error(answer.status)
        frame = await answer.json()
        failures = 0
      } catch {
        failures++
      }
      if (!held) draw()
    }
    setTimeout(poll, 2000)
  }
  addEventListener('visibilitychange', () => { if (!document.hidden) draw() })
  poll()
}
if (globalThis.document) start()
