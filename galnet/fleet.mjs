// The player's stations, fleets and ships with their health and current action. Read-only.
import {loadIcons} from './icons.mjs'
import {TABS, building, rate, stationPage, status} from './station.mjs'

const GROUPS = ['No group', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']
const LOW = 75, CRITICAL = 35  // Hull percent.
const ATTACK = 15  // Seconds in game time for which a hit counts as an attack in progress.
const CALM = 60  // Seconds without a hit that end an attack, so a pause in a fight does not raise a new alarm.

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

/** Ids of everything under attack and of all its leaders, so that a warning shows at every level of the fleet. */
export function endangered(items) {
  const byId = new Map(items.map(i => [i.id, i])), ids = new Set()
  for (let item of items.filter(attacked)) for (; item && !ids.has(item.id); item = byId.get(item.leader)) ids.add(item.id)
  return ids
}

export const label = e => e.ships.length && e.head.fleet || e.head.name

/** Entries under attack, fleets first. `fresh` has those whose attack is new to `known`, a set of ids that this keeps up to date. */
export function raids(items, known) {
  const entries = arrange(items).sections.flatMap(([, list]) => list), all = e => [e.head, ...e.ships]
  const rank = e => e.head.size === 'station' ? 2 : e.ships.length ? 0 : 1
  const now = entries.filter(e => all(e).some(attacked)).sort((a, b) => rank(a) - rank(b))
  const fresh = now.filter(e => !known.has(e.head.id))
  const recent = new Set(entries.filter(e => all(e).some(i => i.hit != null && i.hit <= CALM)).map(e => e.head.id))
  for (const id of known) if (!recent.has(id)) known.delete(id)
  for (const e of now) known.add(e.head.id)
  return {now, fresh}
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
  const entries = items.filter(i => i.size === 'station' || !byId.has(i.leader))
    .map(head => ({head, ships: everyone(head.id)}))
    .sort((a, b) => label(a).localeCompare(label(b), 'en', {numeric: true}) || a.head.id.localeCompare(b.head.id))
  return {below, sections: [
    ['Stations & Subordinates', entries.filter(e => e.head.size === 'station')],
    ['Fleets', entries.filter(e => e.head.size !== 'station' && e.ships.length)],
    ['Unassigned Ships', entries.filter(e => e.head.size !== 'station' && !e.ships.length)]
  ].filter(([, list]) => list.length)}
}

/** Defence platforms by their English default name. Stands in until the game has told the kind of each station. */
export const fortresses = items => new Set(items.filter(i => i.size === 'station' && /defen[cs]e platform/i.test(i.name)).map(i => i.id))

/** Entries without the unwanted stations, except those under attack. They stay when there is nothing else to show. */
export function civil(entries, unwanted) {
  const kept = entries.filter(e => !unwanted.has(e.head.id) || [e.head, ...e.ships].some(attacked))
  return kept.length ? kept : entries
}

/** The stored selection of fleets. Anything unreadable counts as none. */
export function remembered(text) {
  try {
    const {many, picked, picks} = JSON.parse(text)
    return {many: many === true, picked: picked ?? null, picks: Array.isArray(picks) ? picks : []}
  } catch {
    return {many: false, picked: null, picks: []}
  }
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
  const PIXELS = 64  // Sharp at the largest size on a dense screen.
  let game = null
  // The game's icon for the ship's class or the station's kind. Without the game's artwork, simple shapes stay.
  const icon = i => {
    const name = game?.of(i.size === 'station' ? {name: i.name, kind: fortresses([i]).size ? 'defence' : 'factory', ...kinds?.get(i.id)} : {...i, kind: 'ship'})
    if (!name) return shape(i)
    const node = el('canvas', 'size')
    node.width = node.height = PIXELS
    node.setAttribute('aria-hidden', 'true')
    node.getContext('2d').drawImage(game.tinted(name, YOU, PIXELS), 0, 0)
    return node
  }
  const YOU = getComputedStyle(document.documentElement).getPropertyValue('--you').trim()
  loadIcons().then(found => { game = found; draw() })
  const shape = i => drawing(['trade', 'mine'].includes(i.role) ? SHAPES.cargo : SHAPES[i.size === 'xl' ? 'l' : i.size], 'size')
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
  const DENSE = 'galnet.fleet.compact', CARDS = 'galnet.fleet.cards', CIVIL = 'galnet.fleet.civil', MOBILE = 'galnet.fleet.mobile', KINDS = 'galnet.fleet.kinds', PICKS = 'galnet.fleet.picks'
  const keep = (key, on) => { try { localStorage.setItem(key, on ? '1' : '') } catch { /* Lasts until the page closes. */ } }
  let cards = true, filtered = true, mobile = true, kinds = null, mapped = false, place = location.hash === '#stations' ? '#stations' : '#ships'
  let closed = new Set(), danger = new Set(), picked = null, frame = null, sites = null, held = false, failures = 0, polls = 0
  let many = false, added = null  // Several fleets share the pane; `added` is scrolled into view once.
  const picks = new Set()
  // What the reader chose on the open station. Another station starts at its overview.
  let tab = TABS[0], view = {}, shown = ''
  const open = id => {
    picked = id
    tab = TABS[0]
    view = {}
    $('ships').scrollTop = $('body').scrollTop = 0
  }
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
  const page = stationPage({el, act})
  function shipRow(ship) {
    return el('div', 'ship' + (attacked(ship) ? ' raid' : ''), icon(ship),
      el('div', 'name ' + tone(ship.hull), title(ship), attacked(ship) ? el('small', 'bad', 'Under attack') : null), orders(ship),
      el('div', '', bar('Shield', ship.shield, 'var(--shield)'), bar('Hull', ship.hull, hullColor(ship.hull))))
  }
  // Code, health, place and order of one ship. The full name is the tooltip.
  function shipCard(ship) {
    const line = (label, value, color) => {
      const node = el('div', 'gauge', fill(value, color), el('small', '', value == null ? '–' : value + '%'))
      node.setAttribute('role', 'img')
      node.setAttribute('aria-label', label + ' ' + (value == null ? 'unknown' : value + '%'))
      return node
    }
    const node = el('div', 'tile' + (attacked(ship) ? ' raid' : ''),
      el('div', 'tag', icon(ship), el('b', tone(ship.hull), ship.id), orders(ship)),
      line('Shield', ship.shield, 'var(--shield)'), line('Hull', ship.hull, hullColor(ship.hull)),
      el('div', 'spot', el('span', '', ship.sector), attacked(ship) ? warning() : null))
    node.title = title(ship) + ' · ' + doing(ship)
    return node
  }
  const warning = () => {
    const node = el('span', 'siren', drawing('M12 2 23 21H1zM11 9v6h2V9zM11 17v2h2v-2z'))
    node.title = 'Under attack'
    node.setAttribute('role', 'img')
    node.setAttribute('aria-label', 'Under attack')
    return node
  }
  // Switches the ships of the open entry between rows and cards.
  function views() {
    return el('div', 'seg views', [[false, 'List', 'M3 5h18v3H3zM3 10.500h18v3H3zM3 16h18v3H3z'], [true, 'Cards', 'M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z']].map(([on, name, d]) => {
      const node = act('v' + name, el('button', '', drawing(d)), () => {
        cards = on
        keep(CARDS, on)
      })
      node.title = name
      node.setAttribute('aria-label', name)
      node.setAttribute('aria-pressed', cards === on)
      return node
    }))
  }
  const deck = list => el('div', 'tiles', list.map(shipCard))
  function siteRow({head, ships: crew}, reading) {
    const all = [head, ...crew], hurt = crew.filter(i => i.hull < LOW).length, small = (cls, text) => el('small', cls, text)
    return el('button', 'item site ' + (all.some(attacked) ? 'raid' : tone(head.hull)), icon(head),
      el('span', 'name', title(head), all.some(attacked) ? small('bad', 'Under attack') : null, head.hull < LOW ? small(tone(head.hull), 'Hull ' + head.hull + '%') : null,
        hurt ? small('low', hurt === 1 ? '1 ship damaged' : hurt + ' ships damaged') : null, status(reading).map(([cls, text]) => small(cls, text))),
      el('span', 'side', el('span', 'gain', reading.profit.rate == null ? '' : rate(reading.profit.rate)), el('span', 'muted', head.sector + ' · ' + (crew.length ? ships(crew.length) : 'No ships'))))
  }
  // Rebuilds the open tab only when it would look different, so that scrolling and taps survive the polls.
  function drawTab(entry, reading) {
    const {time, ...content} = reading ?? {}, now = JSON.stringify([entry.head.id, tab, view, content, entry.ships.length, sites?.covered, innerWidth])
    if (now === shown) return
    shown = now
    const result = !reading ? {nodes: [el('p', 'muted', 'Waiting for the first reading of this station. It takes up to half a minute of game time.')]}
      : tab === 'Overview' ? page.overview(reading, view, entry.ships.length) : {nodes: tab === 'Profit' ? page.profit(reading, sites) : page.build(reading, view)}
    $('body').replaceChildren(...result.nodes)
    result.connect?.()
  }
  function drawTabs(entry, reading, site) {
    const b = reading && building(reading)
    $('tabs').hidden = !site
    $('body').hidden = !site || tab === 'Ships'
    $('ships').hidden = site && tab !== 'Ships'
    if (!site) return
    $('tabs').replaceChildren(...TABS.map(name => {
      const node = act('t' + name, el('button', '', name, name === 'Build' && b ? el('em', '', b.built + ' of ' + b.total) : null), () => {
        tab = name
        $('body').scrollTop = $('body').scrollLeft = 0
      })
      if (name === tab) node.setAttribute('aria-current', 'page')
      return node
    }))
    if (tab !== 'Ships') drawTab(entry, reading)
  }
  // The groups under one leader, and below each ship the groups that it leads in turn.
  function groups(leader, below, path = new Set()) {
    if (path.has(leader.id)) return []
    path = new Set(path).add(leader.id)
    return groupsOf(below.get(leader.id) ?? []).flatMap(g => {
      const key = leader.id + '/' + g.number, open = !closed.has(key)
      const head = act('g' + key, el('button', 'group' + (g.ships.some(i => danger.has(i.id)) ? ' raid' : ''), drawing('M8 4l8 8-8 8'),
        el('span', '', el('strong', '', g.name), el('span', 'muted', [ships(g.ships.length), g.job].filter(Boolean).join(' · '))), el('span', 'side', g.ships.some(i => i.hull < LOW || attacked(i)) ? state(g.ships) : null), duo(g.ships)), () => fold(key))
      head.setAttribute('aria-expanded', open)
      return [head, ...(open ? [el('div', 'members', cards ? [deck(g.ships), ...g.ships.flatMap(ship => groups(ship, below, path))] : g.ships.flatMap(ship => [shipRow(ship), ...groups(ship, below, path)]))] : [])]
    })
  }
  // Saved only when the reader chooses, so a fleet that is missing for now is found again later.
  const remember = () => {
    if (place !== '#ships') return
    try { localStorage.setItem(PICKS, JSON.stringify({many, picked, picks: [...picks]})) } catch { /* Lasts until the page closes. */ }
  }
  // Adds a fleet to the pane or takes it out. The last one stays.
  function toggle(id) {
    tab = TABS[0]
    view = {}
    if (!picks.has(id)) {
      picks.add(id)
      picked = added = id
    } else if (picks.size > 1) {
      picks.delete(id)
      if (picked === id) picked = [...picks].at(-1)
    }
  }
  // One of several open fleets, under a heading that folds it. A single ship needs no heading.
  function part({head, ships: crew}, below) {
    if (!crew.length) return el('section', 'part', shipRow(head))
    const all = [head, ...crew], fit = head.size === 'station' && !attacked(head) && head.hull >= LOW ? crew : all, key = 'fleet/' + head.id, open = !closed.has(key)
    const node = act('p' + head.id, el('button', 'group' + (all.some(attacked) ? ' raid' : ''), drawing('M8 4l8 8-8 8'),
      el('span', '', el('strong', '', head.fleet || title(head)), el('span', 'muted', ships(head.size === 'station' ? crew.length : all.length) + ' · ' + head.sector)),
      el('span', 'side', all.some(i => i.hull < LOW || attacked(i)) ? state(fit) : null), duo(fit)), () => fold(key))
    node.setAttribute('aria-expanded', open)
    return el('section', 'part', node, open ? [shipRow(head), ...groups(head, below)] : [])
  }
  const fold = key => {
    if (!closed.delete(key)) closed.add(key)
    try { localStorage.setItem(KEY, JSON.stringify([...closed])) } catch { /* Lasts until the page closes. */ }
  }
  function draw() {
    const items = frame?.fleet?.items ?? [], bases = place === '#stations'
    const platforms = kinds ? new Set([...kinds].filter(([, s]) => s.kind === 'defence').map(([id]) => id)) : fortresses(items)
    const {below, sections: every} = arrange(items), mine = ([, list]) => !bases || list[0].head.size === 'station'
    // Both pages can leave out the defence platforms, the Fleet page also all stations.
    const owned = every.filter(mine).flatMap(([, list]) => list), bare = !bases && mobile, hiding = bare || filtered
    const entries = hiding ? civil(owned, bare ? new Set(items.filter(i => i.size === 'station').map(i => i.id)) : platforms) : owned
    const sections = every.map(([name, list]) => [name, list.filter(e => entries.includes(e))]).filter(([, list]) => list.length)
    const alarm = every.filter(section => !mine(section)).some(([, list]) => list.some(e => [e.head, ...e.ships].some(attacked)))
    document.title = 'GalNet News · ' + (bases ? 'Stations' : 'Fleet')
    for (const link of document.querySelectorAll('nav a[href^="/fleet#"]')) {
      if (link.hash === place) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
      link.classList.toggle('alert', alarm && link.hash !== place)
    }
    $('main').hidden = !entries.length
    $('notice').textContent = entries.length ? '' : failures ? 'GalNet News does not answer. Is X4 running?'
      : !frame ? 'No game data. Start X4 and load a save.' : !frame.fleet ? 'Waiting for the first reading of your ships.' : bases ? 'You own no stations yet.' : 'You own no ships or stations yet.'
    $('source').textContent = failures ? 'Offline' : frame ? 'Live' : 'Waiting'
    $('source').className = !failures && frame ? 'live' : ''
    $('time').textContent = frame ? clock(frame.time) : ''
    if (!entries.length) return
    const focus = document.activeElement?.dataset?.key
    danger = endangered(items)
    const several = many && !bases && innerWidth > 900, crowd = several ? entries.filter(e => picks.has(e.head.id)) : []
    const last = entries.find(e => e.head.id === picked), entry = crowd.includes(last) ? last : crowd[0] ?? last ?? entries[0]
    if (!crowd.length) crowd.push(entry)
    if (entry.head.id !== picked) $('main').classList.remove('open')
    $('list').classList.toggle('many', several)
    const button = (key, name, path, on, click) => {
      const node = act(key, el('button', '', drawing(path)), click)
      node.title = name
      node.setAttribute('aria-label', name)
      node.setAttribute('aria-pressed', on)
      return node
    }
    const buttons = () => {
      const hidden = owned.length - entries.length, sited = owned.some(e => e.head.size === 'station')
      const note = !hiding ? '' : hidden ? hidden + (bare ? ' station' : ' platform') + (hidden === 1 ? '' : 's') + ' hidden' : kinds || bare || !sited ? '' : 'Station types load once the game runs'
      return el('span', 'filter', note && el('small', '', note),
        sited && !bare ? button('civil', 'Hide defence platforms', 'M12 3l7 2.500v6c0 4.500-3 7.500-7 9.500-4-2-7-5-7-9.500v-6zM3 3l18 18', filtered, () => keep(CIVIL, filtered = !filtered)) : null,
        sited && !bases ? button('mobile', 'Hide stations', 'M12 2l9 5v10l-9 5-9-5V7zM3 3l18 18', mobile, () => keep(MOBILE, mobile = !mobile)) : null,
        bases ? null : button('many', 'Select several', 'M3 6.500l2.500 2.500L10 4M3 16.500l2.500 2.500L10 14M13 7h8M13 17h8', many, () => {
          many = !many
          picks.clear()
          picks.add(entry.head.id)
          picked = entry.head.id
          remember()
        }))
    }
    $('list').replaceChildren(...sections.flatMap(([name, list], n) => [el('h3', '', name, n ? null : buttons()), ...list.map(e => {
      const {head} = e, station = head.size === 'station', all = [head, ...e.ships], fleet = !station && e.ships.length
      const reading = station && sites?.stations[head.id]
      const node = act('i' + head.id, reading ? siteRow(e, reading) : el('button', 'item ' + (all.some(attacked) ? 'raid' : tone(worst(all))), icon(head),
        el('span', 'name', fleet && head.fleet ? el('small', '', head.fleet) : null, title(head)), orders(head),
        el('span', 'side', el('span', '', head.sector), station && !e.ships.length && !attacked(head) && head.hull >= LOW ? el('span', 'muted', 'No ships') : state(station && e.ships.length && !attacked(head) && head.hull >= LOW ? e.ships : all)),
        duo(station ? e.ships : all)), () => {
        if (several) {
          // Fleets that no longer exist must not count as the last one.
          for (const id of picks) if (!entries.some(e => e.head.id === id)) picks.delete(id)
          if (!picks.size) picks.add(entry.head.id)
          toggle(head.id)
        } else open(head.id)
        remember()
        $('main').classList.add('open')
      })
      node.setAttribute('aria-pressed', crowd.includes(e))
      return node
    })]))
    const {head} = entry, group = crowd.length > 1, station = !group && head.size === 'station', counted = crowd.flatMap(e => e.head.size === 'station' ? e.ships : [e.head, ...e.ships])
    const figure = (value, label) => el('div', '', el('strong', '', value), el('span', 'muted', label))
    const percent = (list, key) => { const v = average(list, key); return v == null ? '–' : v + '%' }
    const named = !station && entry.ships.length && head.fleet, reading = station && sites?.stations[head.id] || null
    // On a narrow screen the open pane covers the list and its warnings.
    const away = entries.some(e => !crowd.includes(e) && [e.head, ...e.ships].some(attacked))
    $('top').replaceChildren(
      act('back', Object.assign(el('button', away ? 'bad' : '', (bases ? '‹ All stations' : '‹ Fleet') + (away ? ' · Under attack' : '')), {id: 'back'}), () => $('main').classList.remove('open')),
      el('h2', '', group ? crowd.length + ' selected' : named ? head.fleet : title(head)),
      el('p', 'muted', group ? crowd.map(e => e.head.fleet || e.head.id).join(', ') : (named ? 'Led by ' + title(head) + ', ' : '') + head.sector),
      reading ? page.summary(reading, entry.ships.length, frame.time - reading.time) : counted.length > 1 ? el('div', 'sum', figure(percent(counted, 'shield'), 'Average shield'), figure(percent(counted, 'hull'), 'Average hull'),
        figure(counted.filter(i => i.hull < 100).length + ' of ' + counted.length, 'Ships below full hull')) : '')
    if (crowd.some(e => e.ships.length) && (!station || tab === 'Ships')) $('top').querySelector('.sum')?.append(views())
    $('ships').replaceChildren(...(group ? crowd.map(e => part(e, below)) : [shipRow(head), ...groups(head, below)]),
      ...(station && !entry.ships.length ? [el('p', 'empty', 'No ships are assigned to this station.')] : []),
      ...(frame.fleet.truncated ? [el('p', 'empty', 'You own more ships than one reading can hold. Some are missing.')] : []))
    drawTabs(entry, reading, station)
    if (group && added) $('ships').children[crowd.findIndex(e => e.head.id === added)]?.scrollIntoView({block: 'nearest'})
    added = null
    if (focus) document.querySelector('[data-key="' + CSS.escape(focus) + '"]')?.focus({preventScroll: true})
  }
  const compact = on => {
    document.documentElement.classList.toggle('compact', on)
    $('dense').setAttribute('aria-pressed', on)
    shown = ''
  }
  try { compact(localStorage.getItem(DENSE) === '1') } catch { /* Storage can be off. */ }
  try { cards = localStorage.getItem(CARDS) !== '' } catch { /* Storage can be off. */ }
  try {
    filtered = localStorage.getItem(CIVIL) !== ''
    mobile = localStorage.getItem(MOBILE) !== ''
    const known = JSON.parse(localStorage.getItem(KINDS))
    if (known) kinds = new Map(known)
  } catch { /* Storage can be off. */ }
  $('dense').addEventListener('click', () => {
    const on = $('dense').getAttribute('aria-pressed') !== 'true'
    compact(on)
    keep(DENSE, on)
    draw()
  })
  // Fleet and Stations are two views of this page, each with its own open entry.
  const chosen = {}
  try {
    const saved = remembered(localStorage.getItem(PICKS))
    many = saved.many
    for (const id of saved.picks) picks.add(id)
    chosen['#ships'] = saved.picked
    if (place === '#ships') picked = saved.picked
  } catch { /* Storage can be off. */ }
  addEventListener('hashchange', () => {
    chosen[place] = picked
    place = location.hash === '#stations' ? '#stations' : '#ships'
    open(chosen[place] ?? null)
    $('main').classList.remove('open')
    draw()
  })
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
        // The map knows what kind of station each one is. That answer is large and rarely changes.
        // After a save loads it lists no stations until the game has run for a while. Until then the last known kinds stay.
        if (mapped ? (place === '#stations' || !mobile) && polls % 30 === 0 : polls % 3 === 0) {
          const map = await fetch('/map/live', {cache: 'no-store', signal: AbortSignal.timeout(8000)}).then(reply => reply.json()).catch(() => null)
          if (map?.stations?.length) {
            mapped = true
            kinds = new Map(map.stations.filter(s => s.stance === 'own').map(({id, kind, icon, group, hq}) => [id, {kind, icon, group, hq}]))
            try { localStorage.setItem(KINDS, JSON.stringify([...kinds])) } catch { /* Lasts until the page closes. */ }
          }
        }
        // A station is read every 15 seconds, so asking less often loses nothing.
        if (!sites || polls % 3 === 0) sites = await fetch('/fleet/stations', {cache: 'no-store', signal: AbortSignal.timeout(8000)}).then(reply => reply.json()).catch(() => sites)
        polls++
      } catch {
        failures++
      }
      if (!held) draw()
    }
    setTimeout(poll, 2000)
  }
  addEventListener('visibilitychange', () => { if (!document.hidden) draw() })
  addEventListener('resize', draw)
  document.fonts.ready.then(() => { shown = ''; draw() })
  poll()
}
// Other pages use only the functions above.
if (globalThis.document?.getElementById('ships')) start()
