// What one of the player's stations makes, lacks, builds and earns. fleet.mjs shows it.
const short = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1})
export const money = n => (n < 0 ? '−' : '') + short.format(Math.abs(n))
export const rate = n => (n > 0 ? '+' : '') + money(n) + ' Cr/h'
export const units = n => n.toLocaleString('en-US')
const plural = (n, one, many = one + 's') => units(n) + ' ' + (n === 1 ? one : many)
const sum = list => list.reduce((a, b) => a + b, 0)

export const TABS = ['Overview', 'Profit', 'Ships', 'Build']
const BIG = 14  // More wares than this need the compact chart.
const DOTS = 10  // More lines than this are only counted.
const SCARCE = .25  // Below this share of its target, a stalled ware soon stops the lines that use it.

/** The wares of a station as a graph: where each stands, what flows between them, and what holds up production. */
export function analyse(station) {
  const made = new Map(), listed = new Map(station.wares.map(w => [w.id, w]))
  for (const line of station.lines) for (const id of line.makes) {
    if (!made.has(id)) made.set(id, {lines: {run: 0, wait: 0, full: 0, paused: 0, other: 0}, uses: new Set(), missing: new Set()})
    const m = made.get(id)
    m.lines[line.state] += line.count
    for (const ware of line.uses) if (ware !== id) m.uses.add(ware)
    for (const ware of line.missing) if (ware !== id) m.missing.add(ware)
  }
  const ids = [...new Set([...listed.keys(), ...[...made].flatMap(([id, m]) => [id, ...m.uses])])]
  const edges = [...made].flatMap(([to, m]) => [...m.uses].map(from => ({from, to, late: m.missing.has(from)})))
  const depths = new Map()
  const depth = (id, path = []) => {
    if (depths.has(id)) return depths.get(id)
    if (!made.has(id)) return listed.get(id)?.made ? 1 : 0
    if (path.includes(id)) return 0  // Two wares can be made from each other.
    const found = 1 + Math.max(0, ...[...made.get(id).uses].map(from => depth(from, [...path, id])))
    if (!path.length) depths.set(id, found)
    return found
  }
  const used = new Set(edges.map(e => e.from)), produced = id => made.has(id) || !!listed.get(id)?.made
  const big = ids.length > BIG, staged = big || edges.some(e => produced(e.from) && used.has(e.to))
  const wares = ids.map(id => {
    const {name = id, stock = 0, target = 0, incoming = 0} = listed.get(id) ?? {}, lines = made.get(id)?.lines ?? null
    return {id, name, stock, target, incoming, lines, made: produced(id), late: lines ? lines.wait > 0 : edges.some(e => e.late && e.from === id),
      column: staged ? depth(id) : !produced(id) ? 0 : used.has(id) ? 1 : 2}
  }).sort((a, b) => a.name.localeCompare(b.name))
  const columns = [...new Set(wares.map(w => w.column))].sort((a, b) => a - b)
    .map(column => ({column, title: !column ? 'Resources' : staged ? 'Stage ' + column : column === 1 ? 'Made and used here' : 'Products'}))
  const byId = new Map(wares.map(w => [w.id, w]))
  const total = sum(station.lines.map(l => l.count)), running = sum(station.lines.filter(l => l.state === 'run').map(l => l.count))
  // A missing ware whose own lines do not wait is where the trouble starts.
  const roots = wares.filter(w => edges.some(e => e.late && e.from === w.id) && !w.lines?.wait).map(ware => {
    const held = new Set(), follow = id => { for (const e of edges) if (e.late && e.from === id && !held.has(e.to)) { held.add(e.to); follow(e.to) } }
    follow(ware.id)
    return {ware, held: [...held].map(id => byId.get(id)), waiting: sum(station.lines.filter(l => l.state === 'wait' && l.makes.some(id => held.has(id))).map(l => l.count))}
  }).sort((a, b) => b.waiting - a.waiting)
  return {wares, edges, columns, big, staged, total, running, roots}
}

/** The station's construction, or null while nothing is being built or planned. */
export function building(station) {
  const b = station.build
  if (!b) return null
  const count = state => sum(b.parts.filter(p => p.state === state).map(p => p.count))
  const built = count('built'), now = count('now'), total = built + now + count('plan')
  if (built === total && !b.needs.length) return null
  const needs = b.needs.map(n => {
    const have = Math.min(n.total, Math.max(n.total - n.missing, Math.min(n.stock, n.total)))
    return {...n, have, short: Math.max(0, n.total - have - n.incoming)}
  }).sort((x, y) => (y.short > 0) - (x.short > 0) || (x.have >= x.total) - (y.have >= y.total) || x.name.localeCompare(y.name))
  const open = needs.filter(n => n.have < n.total)
  return {...b, built, now, total, needs, open, started: now > 0 || b.wait !== 'start'}
}

const joined = names => names.length < 3 ? names.join(' and ') : names[0] + ' and ' + (names.length - 1) + ' other wares'

/** What needs attention, as [headline, explanation]. Empty when all is well. */
export function troubles(station, ships) {
  const {wares, edges, roots, total, running} = analyse(station), found = []
  const coming = w => w.incoming ? units(w.incoming) + ' on the way.' : w.made ? '' : 'Nothing is on the way.'
  for (const {ware, held, waiting} of roots) {
    const [first] = held, all = sum(Object.values(first.lines))
    found.push(held.length > 1 ? [held.length + ' wares wait for ' + ware.name + '.', plural(waiting, 'line waits', 'lines wait') + ' for it, directly or further down the chain. ' + coming(ware)]
      : [first.name + (first.lines.run ? ' slowed down.' : ' stopped.'), first.lines.wait + ' of ' + plural(all, 'line') + (first.lines.wait === 1 ? ' waits' : ' wait') + ' for ' + ware.name + '. ' + coming(ware)])
  }
  const explained = new Set(roots.flatMap(r => r.held.map(w => w.id)))
  for (const w of wares) if (w.lines?.wait && !explained.has(w.id)) found.push([w.name + (w.lines.run ? ' slowed down.' : ' stopped.'), plural(w.lines.wait, 'line waits', 'lines wait') + ' for input.'])
  const scarce = new Set(wares.filter(w => w.lines?.wait && w.stock < SCARCE * w.target).map(w => w.id))
  const next = wares.filter(w => w.lines?.run && !w.lines.wait && edges.some(e => e.to === w.id && scarce.has(e.from)))
  if (next.length) found.push([joined(next.map(w => w.name)) + ' could stop next.', joined([...new Set(edges.filter(e => next.some(w => w.id === e.to) && scarce.has(e.from)).map(e => wares.find(w => w.id === e.from)))]
    .map(w => w.name + ' stock is at ' + Math.round(100 * w.stock / w.target) + '% of its target')) + '.'])
  const full = wares.filter(w => w.lines?.full)
  if (total && !running && full.length) found.push(['Storage is full.', joined(full.map(w => w.name)) + ' cannot be made until some is sold.' + (ships ? '' : ' No ship works for this station.')])
  const paused = sum(station.lines.filter(l => l.state === 'paused').map(l => l.count))
  if (paused) found.push([plural(paused, 'line') + ' paused.', 'Someone paused ' + (paused === 1 ? 'it' : 'them') + ' by hand.'])
  const b = building(station)
  if (b?.wait === 'resources') found.push(['Building is on hold.', holds(b)])
  if (b?.wait === 'builder') found.push(['Building is on hold.', 'It waits for a construction ship.'])
  return found
}
const holds = b => {
  const lacking = b.needs.filter(n => n.short), [first, ...rest] = lacking.length ? lacking : b.open
  if (!first) return 'It waits for resources.'
  return 'It needs ' + units(first.total - first.have) + ' more ' + first.name + (rest.length ? ' and ' + plural(rest.length, 'other ware') : '') + '.' + (lacking.length ? '' : ' Everything is on the way.')
}

/** The short lines below a station's name in the list, as [tone, text]. */
export function status(station) {
  const {roots, total, running, wares} = analyse(station), b = building(station), lines = []
  const waiting = sum(station.lines.filter(l => l.state === 'wait').map(l => l.count))
  if (roots.length) lines.push(['low', 'Waiting for ' + roots[0].ware.name + (roots.length > 1 ? ' and ' + (roots.length - 1) + ' more' : '')])
  else if (waiting) lines.push(['low', plural(waiting, 'line waits', 'lines wait') + ' for input'])
  else if (total && !running) lines.push(['low', wares.some(w => w.lines?.full) ? 'Storage full' : 'No line is running'])
  if (b) {
    const lacking = b.needs.find(n => n.short) ?? (b.wait === 'resources' ? b.open[0] : null)
    lines.push(['build', !b.started ? plural(b.total - b.built, 'module') + ' planned' : 'Building ' + Math.min(b.total, b.built + 1) + ' of ' + b.total +
      (b.wait === 'builder' ? ', waits for a builder' : lacking ? ', needs ' + lacking.name : '')])
  }
  return lines.length ? lines : total ? [['', running === total ? 'All lines running' : running + ' of ' + total + ' lines running']] : []
}

/** Every ware and flow that feeds a ware or is fed by it. */
export function chain(edges, id) {
  const wares = new Set([id]), flows = new Set()
  for (const [near, far] of [['from', 'to'], ['to', 'from']]) {
    const go = at => { for (const e of edges) if (e[near] === at && !flows.has(e)) { flows.add(e); wares.add(e[far]); go(e[far]) } }
    go(id)
  }
  return {wares, flows}
}

/** Draws the tabs of a station. `view` keeps the reader's choices: ware, only, built. `act` makes a control that redraws. */
export function stationPage({el, act}) {
  const note = text => el('p', 'note', text)
  const meter = (stock, incoming, target) => {
    const bar = el('span', 'stock', el('b'), el('b')), full = target || Math.max(1, stock + incoming), at = Math.min(100, 100 * stock / full)
    bar.firstChild.style.width = at + '%'
    Object.assign(bar.lastChild.style, {left: at + '%', width: Math.min(100 - at, 100 * incoming / full) + '%'})
    return bar
  }
  const figure = (value, label, cls) => el('div', '', el('strong', cls ?? '', value), el('span', 'muted', label))
  const gauges = (entries, peak, cls) => entries.length ? entries.map(([name, n]) => {
    const fill = el('i', cls)
    fill.style.width = 100 * n / peak + '%'
    return el('div', 'line', el('span', '', name), el('span', 'track', fill), el('b', '', money(n)))
  }) : [el('p', 'muted', 'None')]

  function summary(station, ships, age) {
    const {total, running} = analyse(station), share = (a, b) => b ? Math.round(100 * a / b) + '%' : '–'
    return el('div', 'sum', figure(station.profit.rate == null ? 'Measuring' : rate(station.profit.rate), 'Profit'),
      total ? figure(running + ' of ' + total, 'Lines running') : null, station.needed ? figure(share(Math.min(station.workers, station.needed), station.needed), 'Workforce') : null,
      figure(share(station.capacity - station.free, station.capacity), 'Storage used'), figure(money(station.money) + ' Cr', 'Account'), figure(String(ships), 'Ships'),
      el('span', 'age', 'Read ' + Math.max(0, Math.round(age)) + ' s ago'))
  }

  function card(w) {
    const {run = 0, wait = 0, full = 0, paused = 0, other = 0} = w.lines ?? {}, all = run + wait + full + paused + other
    const words = [run && run + ' running', wait && wait + ' waiting', full && full + ' full', paused && paused + ' paused', other && other + ' idle'].filter(Boolean)
    const dots = all && all <= DOTS ? el('span', 'dots', [['', run], ['w', wait], ['f', full + paused + other]].flatMap(([cls, n]) => Array.from({length: n}, () => el('i', cls)))) : null
    const why = w.lines ? el('span', wait ? 'low' : '', dots, wait ? wait + ' waiting' : full && !run ? 'Storage full' : words[0] ?? '')
      : el('span', w.late && !w.incoming ? 'low' : '', w.incoming ? '+' + units(w.incoming) + ' on the way' : w.late ? 'Nothing on the way' : w.made ? 'Made here' : 'Bought or mined')
    if (w.lines) why.title = words.join(', ')
    return el('button', 'ware ' + (w.late ? 'late' : run ? 'run' : ''), el('span', 'head', w.name, el('span', '', w.target ? Math.round(100 * w.stock / w.target) + '%' : '')),
      meter(w.stock, w.incoming, w.target), el('small', '', why, el('span', '', units(w.stock) + (w.target ? ' / ' + units(w.target) : ''))))
  }

  function overview(station, view, ships) {
    const found = analyse(station), {big} = found, stops = troubles(station, ships)
    const bad = new Set(found.wares.filter(w => w.late).map(w => w.id)), only = big && view.only && bad.size > 0
    const wares = only ? found.wares.filter(w => bad.has(w.id)) : found.wares, edges = found.edges.filter(e => !only || bad.has(e.from) && bad.has(e.to))
    const choice = (key, label, value) => {
      const node = act('only' + key, el('button', '', label), () => Object.assign(view, {only: value, ware: ''}))
      node.setAttribute('aria-pressed', only === value)
      return node
    }
    if (!wares.some(w => w.id === view.ware)) view.ware = ''
    const picked = view.ware ? chain(edges, view.ware) : null
    const columns = found.columns.filter(c => wares.some(w => w.column === c.column))
    const flow = el('div', 'flow' + (big ? ' big' : '') + (picked ? ' picked' : ''), ...columns.map(({column, title}) => el('div', 'col', el('h4', '', title), wares.filter(w => w.column === column).map(w => {
      const node = act('w' + w.id, card(w), () => { view.ware = view.ware === w.id ? '' : w.id })
      node.dataset.ware = w.id
      node.setAttribute('aria-pressed', view.ware === w.id)
      if (picked?.wares.has(w.id)) node.classList.add('on')
      return node
    }))))
    flow.style.gridTemplateColumns = `repeat(${columns.length},minmax(${big ? '11.2rem' : '0'},1fr))`
    const mark = (cls, text) => el('span', '', el('span', 'dots', el('i', cls)), text)
    return {nodes: [
      stops.length ? el('div', 'stops', stops.map(([head, text]) => el('p', '', el('b', '', head), text))) : null,
      big ? el('div', 'tools', bad.size ? el('span', 'seg', choice('0', 'All ' + found.wares.length + ' wares', false), choice('1', 'Only problems', true)) : null, el('span', 'muted', 'Tap a ware to see its chain')) : null,
      wares.length ? flow : el('p', 'muted', 'This station makes and trades no wares.'),
      found.total ? el('p', 'legend', mark('', 'Line running'), mark('w', 'Waiting for input'), mark('f', 'Storage full or paused'), el('span', '', 'Striped bar: on the way'),
        big ? el('span', '', 'Connections: only for problems and the ware you tap') : el('span', '', 'Tap a ware to see what it depends on')) : null].filter(Boolean),
      connect: wares.length ? () => connect(flow, edges, picked, big) : null}
  }

  // Runs once the cards have their place on the screen.
  function connect(flow, edges, picked, big) {
    const SVG = 'http://www.w3.org/2000/svg', svg = document.createElementNS(SVG, 'svg'), home = flow.getBoundingClientRect()
    const box = id => flow.querySelector('[data-ware="' + CSS.escape(id) + '"]').getBoundingClientRect(), bend = big ? 38 : 64
    svg.setAttribute('aria-hidden', 'true')
    for (const e of edges) {
      const on = picked?.flows.has(e)
      if (big && !e.late && !on) continue
      const a = box(e.from), b = box(e.to), into = edges.filter(x => x.to === e.to), path = document.createElementNS(SVG, 'path')
      const x = a.right - home.left, y = a.top + a.height / 2 - home.top, end = b.left - home.left, to = b.top - home.top + b.height * (into.indexOf(e) + 1) / (into.length + 1)
      path.setAttribute('d', `M${x} ${y}C${x + bend / 2} ${y} ${x + bend / 2} ${to} ${x + bend} ${to}L${end} ${to}`)
      path.setAttribute('class', (e.late ? 'late' : '') + (on ? ' on' : ''))
      svg.append(path)
    }
    flow.prepend(svg)
  }

  function profit(station, {covered, hours}) {
    const p = station.profit, peak = Math.max(1, ...[...p.sold, ...p.bought].map(([, n]) => n)), minutes = Math.floor(covered / 60)
    const time = minutes >= hours * 60 ? 'last ' + hours + ' h' : 'last ' + plural(minutes, 'minute')
    if (!covered) return [el('p', 'muted', 'Your trade has not been recorded yet.')]
    return [el('div', 'sum', figure(money(p.sales) + ' Cr', 'Sales, ' + time), figure(money(p.purchases) + ' Cr', 'Purchases'), figure(money(p.profit) + ' Cr', 'Profit'),
        p.supplied ? figure('~' + money(p.supplied) + ' Cr', 'Supplied to your own stations') : null, p.building ? figure(money(p.building) + ' Cr', 'Building material') : null),
      el('div', 'two', el('div', '', el('h4', '', 'Sold, Cr'), gauges(p.sold, peak, 'in')), el('div', '', el('h4', '', 'Bought, Cr'), gauges(p.bought, peak, 'out'))),
      note('Includes the traders and miners that work for this station. Building material and supplies to your own stations are not part of the profit. Supplies are valued at average prices.'),
      minutes < hours * 60 ? note('GalNet News has recorded your trade for ' + plural(minutes, 'minute') + (p.rate == null ? '. The profit per hour appears after 10 minutes.' : '.')) : null].filter(Boolean)
  }

  function build(station, view) {
    const b = building(station)
    if (!b) return [el('p', 'muted', 'Nothing is being built or planned here.')]
    const WAITS = {resources: 'Waiting for resources', builder: 'Waiting for a construction ship', storage: 'Waiting for storage', start: 'Not started'}
    const part = p => el('li', p.state, el('i'), el('span', '', (p.count > 1 ? p.count + ' × ' : '') + p.name),
      el('span', p.state === 'now' && b.wait ? 'low' : 'muted', p.state === 'built' ? 'Built' : p.state === 'plan' ? 'Planned' : WAITS[b.wait] ?? b.progress + '% done'))
    const built = b.parts.filter(p => p.state === 'built')
    const fold = b.built ? act('built', el('button', '', el('i'), el('span', '', plural(b.built, 'module') + ' built'), el('span', 'muted', view.built ? 'Hide' : 'Show')), () => { view.built = !view.built }) : null
    fold?.setAttribute('aria-expanded', !!view.built)
    const missing = b.wanted - b.money
    return [
      b.wait === 'resources' ? el('div', 'stops', el('p', '', el('b', '', 'Waiting for resources.'), holds(b))) : null,
      el('h4', '', 'Modules'), el('ul', 'mods', fold && el('li', 'built', fold), view.built ? built.map(part) : null, b.parts.filter(p => p.state === 'now').map(part), b.parts.filter(p => p.state === 'plan').map(part)),
      b.builder ? el('p', 'muted', 'Builder: ' + b.builder + (b.placed ? ', in place' : ', on its way')) : b.started ? el('p', 'muted', 'No builder assigned') : null,
      b.needs.length ? el('section', 'needs', el('h4', '', 'Resources still needed for the current build'), b.needs.map(n => el('div', 'need' + (n.short ? ' late' : ''), el('b', '', n.name), meter(n.have, n.incoming, n.total),
        el('span', 'r', n.have >= n.total ? 'Ready' : units(n.have) + ' / ' + units(n.total)),
        n.have >= n.total ? null : el('small', '', [n.incoming ? units(n.incoming) + ' on the way' : '', n.short ? units(n.short) + ' not ordered yet' : ''].filter(Boolean).join(' · '))))) : null,
      el('p', 'money', el('b', '', 'Building account ' + money(b.money) + ' Cr'), el('span', 'muted', missing > 0 ? 'About ' + money(missing) + ' Cr more covers everything still missing' : 'Enough for everything still missing'))].filter(Boolean)
  }

  return {summary, overview, profit, build}
}
