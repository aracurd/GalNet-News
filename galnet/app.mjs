import './alarm.mjs'
import {waiting, waitingFor, blocs, relations, clock, edition, validFrame, articleNote, exactFigures, plain, color, fullName, shortName, code,
  kind, storyColor, sectorsOf, nearbyReports, involved, worth, figure, forces, campaignStats, stance, relationSummary, span, lossSummary, lossStories, lossSegments,
  footing, footingSummary, toll, compact, amount, withoutIntel, performanceNote, coverage, sectorTally} from './feed.mjs'
import {placeReports, splitters} from './split.mjs'
import {chooser, kit, writer} from './table.mjs'

// Details move between two places, and leave the page while a list is rebuilt. Keep every node that was found once.
const nodes = new Map()
const $ = id => {
  if (!nodes.has(id)) {
    const node = document.getElementById(id)
    if (!node) return null
    nodes.set(id, node)
  }
  return nodes.get(id)
}
// Both URLs start this module. Fetch the other layout once, keeping each view's
// DOM, scroll positions and handlers alive for the lifetime of the tab.
async function layout(path, id) {
  if ($(id)) return $(id)
  const response = await fetch(path, {signal: AbortSignal.timeout(5000)})
  if (!response.ok) throw Error('Cannot load ' + path)
  const page = new DOMParser().parseFromString(await response.text(), 'text/html')
  const node = page.getElementById(id)
  if (!node) throw Error('Missing ' + id)
  return node
}
const newsView = await layout('/', 'newsView')
newsView.hidden = location.pathname === '/map'
if (newsView.ownerDocument !== document) document.body.append(newsView)
splitters(newsView)
const mapView = document.createElement('div')
mapView.id = 'mapView'
mapView.hidden = true
document.body.append(mapView)
const mapRoot = mapView.attachShadow({mode: 'open'})
let fullMap, loadingMap, lastMapPath, lastContext, newsScroll = 0
function loadMap() {
  return loadingMap ??= (async () => {
    const template = await layout('/map', 'mapLayout')
    mapRoot.replaceChildren(template.content.cloneNode(true))
    mapNav()
    splitters(mapRoot)
    fullMap = await import('./map.mjs')
    return fullMap
  })().catch(error => { loadingMap = null; throw error })
}
function el(tag, cls, ...children) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children.filter(child => child != null))
  return node
}
function button(cls, action, ...children) {
  const node = el('button', cls, ...children)
  node.onclick = action
  return node
}
// Explanations wait behind a small button. It stays open while the figures around it refresh.
const explained = new Set()
function about(key, ...texts) {
  const lines = texts.filter(Boolean)
  if (!lines.length) return null
  const mark = el('summary', '', 'i')
  mark.title = 'About these figures'
  mark.setAttribute('aria-label', mark.title)
  mark.dataset.about = key
  const node = el('details', 'about', mark, ...lines.map(text => el('p', '', text)))
  node.open = explained.has(key)
  node.ontoggle = () => node.open ? explained.add(key) : explained.delete(key)
  if (document.activeElement?.dataset.about === key) queueMicrotask(() => mark.focus({preventScroll: true}))
  return node
}
function draw(tag, attributes, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
  node.append(...children)
  return node
}

// One column below this width. The details then open below the row that was picked.
const narrow = matchMedia('(max-width:900px)')
let data = waiting()
let galaxy = null
// A null id follows the top story. An open mission replaces the story, not the list.
const state = {channel: '', view: 'front', hours: '2', sector: '', id: null, mission: false, layer: 'reports',
  metric: 'credits', split: 'sector', lossSector: '', exchange: false, tie: null,
  riskView: 'sector', riskRank: 'risk', riskSector: '', planView: 'operations', planSector: '',
  views: {}, pageSector: '', pageRank: 'short', factoryRank: 'total', factoryInput: null, allWars: false,
  // The open row of each table.
  picks: {},
  // What narrows the shortages, and whether its menus are open.
  trade: {search: '', ware: '', owner: '', credits: 0, units: 0, calm: false}, menus: false,
  // The directory and the profiles cover the page below. The trail leads back through them.
  directory: false, search: '', profile: null, trail: []}
const NO_TRADE = state.trade
const overlaid = () => !!state.profile || state.directory
const LAYERS = {reports: 'News', wars: 'Wars', plans: 'Invasions', strength: 'Fleets', losses: 'Losses', territory: 'Territory', relations: 'Relations',
  supply: 'Wares', economies: 'Factories', balance: 'Trade balance', trade: 'Trade risk', empire: 'Property', profit: 'Profit'}
const CHAPTERS = {News: ['reports'], Combat: ['wars', 'plans', 'strength', 'losses', 'territory', 'relations'], Economy: ['supply', 'economies', 'balance', 'trade'], 'My Empire': ['empire', 'profit']}
const EDITIONS = {front: 'Front page', major: 'Major', all: 'All reports'}
const chapterOf = layer => Object.keys(CHAPTERS).find(name => CHAPTERS[name].includes(layer))
// Each section reopens on the page last read in it.
const lastPage = Object.fromEntries(Object.entries(CHAPTERS).map(([name, [first]]) => [name, first]))
// Pages built on strategy.py.
const PAGES = ['wars', 'strength', 'territory', 'supply', 'economies', 'balance', 'profit']
// Where each page keeps its sector filter. The others have no figures by sector.
const PANELS = {reports: 'sector', losses: 'lossSector', trade: 'riskSector', plans: 'planSector', wars: 'pageSector', strength: 'pageSector', territory: 'pageSector', supply: 'pageSector'}
const sectorFilter = () => overlaid() || !PANELS[state.layer] ? '' : state[PANELS[state.layer]]
// The front page shows one story in full. Every other choice of reports is a list.
const listing = () => state.view !== 'front' || !!state.sector
// A rotating headline alone shouldn't move the camera on return.
function newsContext() {
  return JSON.stringify([state.layer, sectorFilter(), state.channel, state.id])
}
let risk = null, invasions = null, pages = null
let hover = null
// The report inside a larger story that should open once it has loaded.
let opening = null
let restore = null
let secret = false
try { secret = localStorage.getItem('galnet.hideIntel') === '1' } catch {}

const title = id => Object.hasOwn(blocs, id) ? shortName(id) : fullName(id)
const placeName = place => place.profile ? title(place.profile) : place.directory ? 'Factions' : place.layer === 'reports' ? 'the news' : LAYERS[place.layer]
const SCROLLERS = ['list', 'lossList', 'riskList', 'planList', 'pageList', 'leadRest', 'lossRest', 'riskRest', 'planRest', 'pageRest', 'lead']
const scrolled = () => ({page: scrollY, ...Object.fromEntries(SCROLLERS.map(id => [id, $(id).scrollTop]))})
function scrollBack() {
  const {page, ...tops} = restore
  restore = null
  for (const [id, top] of Object.entries(tops)) $(id).scrollTop = top
  if (narrow.matches) scrollTo(0, page)
}
function change(next) {
  if (next.channel !== undefined && next.channel !== state.channel) {
    state.factoryInput = state.tie = null
    // The channel already names an operator.
    state.trade = {...state.trade, owner: ''}
  }
  Object.assign(state, {mission: false, id: null, profile: null, directory: false}, next)
  render()
  refresh()
}
// Picking a sector on the news map narrows the list to it.
const pickSector = (name, id = null) => change({sector: name, id, channel: ''})
function openStory(id) {
  opening = id
  Object.assign(state, {id, mission: false})
  render()
  if (narrow.matches && !listing()) scrollTo(0, 0)
}
// A report opens beside the others from its sector. From any other page there is a way back.
function openAt(name, id) {
  opening = id
  visit({layer: 'reports', id, channel: '', ...(name && galaxy?.byName.has(name) ? {sector: name} : {view: 'all', sector: ''})})
}

/* ---------- News ---------- */

const OUTLINE = '#6b7f97'
const marks = {stock: '#e9eef5', incoming: '#7f93aa', missing: null, mixed: '#8196ad'}
const paint = id => id === null ? null : Object.hasOwn(marks, id) ? marks[id] : color(id)
function hex(fill, outline = false) {
  return draw('svg', {viewBox: '0 0 14 16', 'aria-hidden': 'true'}, draw('path', {
    d: 'M7 1 13 4.500v7L7 15 1 11.500v-7z', fill: outline ? 'none' : fill ?? 'none', stroke: fill ?? OUTLINE, 'stroke-width': outline ? 1.6 : 1}))
}
const {picked, pick} = chooser(state, narrow, () => render())
const tools = {...kit({el, button, hex}), picked, pick}
const {list, who, bar, duel, link, links, section, gauge, rows, twin, facts} = tools
const write = writer({$, el, about, ...tools})

// One mark for each ship. A filled one was lost and an outlined one survived.
function drawForces({sides, others}) {
  return el('div', 'toll', ...sides.map((side, i) => {
    const marks = el('span', 'ships', ...Array.from({length: side.seen}, (_, n) => el('i', n < side.lost ? 'lost' : '')))
    marks.style.setProperty('--faction', color(side.id))
    marks.setAttribute('aria-hidden', 'true')
    return el('div', '', el('p', '', hex(color(side.id)), el('b', '', String(side.lost)), el('span', 'text', 'of ' + side.seen + ' ' + side.name + (side.seen === 1 ? ' ship' : ' ships') + ' lost' +
      (others && i === sides.length - 1 ? '. ' + (others === 1 ? 'One more' : others + ' more') + ' fell from other factions.' : ''))), marks)
  }))
}
function drawFigure(item) {
  const shown = figure(item)
  if (!shown) return []
  if (shown.sides) return [el('ul', 'tally', ...shown.sides.map(side => {
    const bar = el('span', 'bar', ...[[side.lost, ''], [side.hit, 'outline']].filter(([n]) => n).map(([n, cls]) => {
      const part = el('i', cls)
      part.style.width = 100 * n / shown.peak + '%'
      part.style.setProperty('--faction', paint(side.id) ?? OUTLINE)
      return part
    }))
    bar.setAttribute('aria-hidden', 'true')
    const value = el('span', 'worth', side.value)
    if (side.title) value.title = side.title
    return el('li', '', el('span', 'tallyName', hex(paint(side.id)), side.name), value, bar, el('span', 'tallyText', side.text))
  }))]
  const parts = []
  if (shown.units) {
    const marks = el('div', 'units', ...shown.units.flatMap(u => Array.from({length: u.n}, () => hex(paint(u.id), u.outline))))
    if (marks.childElementCount > 40) marks.classList.add('many')
    marks.setAttribute('aria-hidden', 'true')
    parts.push(marks)
  } else {
    const bar = el('div', 'bar', ...shown.bar.map(b => {
      const part = el('span', b.outline ? 'outline' : '')
      part.style.flex = b.n + ' 1 4px'
      if (paint(b.id)) part.style.setProperty('--faction', paint(b.id))
      return part
    }))
    bar.setAttribute('aria-hidden', 'true')
    parts.push(bar)
  }
  parts.push(el('ul', 'legend', ...shown.legend.map(row => {
    const value = el('span', '', row.value)
    if (row.title) value.title = row.title
    return el('li', '', hex(paint(row.id), row.outline), el('span', '', row.text), value)
  })))
  return parts
}
function reportLocation(item) {
  return item.location === 'GalNet' ? 'GalNet News' : item.location
}

function drawCampaign(item) {
  const stats = campaignStats(item)
  if (!stats) return []
  const {sides, assaults, total, value, peak, unknown} = stats
  const block = el('section', 'campaign')
  const detail = (id, label, ...content) => {
    const node = el('details', 'notes', el('summary', '', label), ...content)
    node.dataset.report = id + '-' + item.id
    block.append(node)
  }
  if (sides.length) {
    const heading = el('h2', '', total, el('span', '', 'Estimated value · ' + value))
    const columns = ['Faction', 'Combat', 'Civilian', ...(unknown ? ['Unknown'] : []), 'Lost', 'Value']
    const head = el('thead', '', el('tr', '', ...columns.map(label => el('th', '', label))))
    const body = el('tbody', '', ...sides.map(side => {
      const bar = el('i')
      bar.style.width = 100 * side.ships / peak + '%'
      bar.style.backgroundColor = color(side.id)
      const row = el('th', '', el('span', 'tallyName', hex(color(side.id)), side.name))
      row.scope = 'row'
      const price = el('td', '', side.value)
      if (side.credits) price.title = side.credits.toLocaleString('en-US') + ' Cr in recorded values'
      const duty = (n, label) => el('td', 'duty', n, el('span', '', ' ' + label))
      return el('tr', '', row, duty(side.military, 'combat'), duty(side.civil, 'civilian'),
        unknown ? duty(side.unknown, 'unknown') : null,
        el('td', 'lossCount', el('span', '', el('span', '', bar), el('b', '', side.ships))), price)
    }))
    const table = el('table', '', head, body)
    table.setAttribute('aria-label', 'Ships lost between the factions in this report')
    block.append(heading, table)
    detail('models', 'Which ships were lost?', ...sides.map(side => el('p', '', el('b', '', side.name), ' · ', side.models)))
  }
  if (assaults.length) {
    const surveyed = assaults.some(a => a.surveys.length)
    const title = assaults.length + (assaults.length === 1 ? ' assault' : ' assaults') + ' in this report' +
      (surveyed ? ' · Fleet surveys' : '')
    detail('assaults', title,
      ...(surveyed ? [el('p', 'muted', 'Surveys count warships in the sector at the time shown. Ships may arrive or leave between readings.')] : []),
      ...assaults.map(a => el('div', 'attempt',
        el('p', '', el('time', '', a.period), ' · ', el('b', '', a.faction), ' · ', a.text),
        ...a.surveys.map(s => el('p', 'muted', el('time', '', s.time), ' · ', s.label, ' · ', s.counts)))))
  }
  return [block]
}

const originals = new Set()
// A phone can place the map between the opening and the rest of an expanded story.
function story(item) {
  const original = originals.has(item.id), copy = original && item.original ? item.original : item
  const period = coverage(item), paragraphs = (copy.body ?? '').split(/\n\s*\n/).filter(Boolean), ships = item.tag && forces(item)
  const kick = el('p', item.mission ? 'kick mission' : 'kick', el('b', '', item.facts?.ongoing && kind(item) !== 'Contested sector' ? 'Developing ' + (item.tag === 'Battle' || item.tag === 'Losses' ? 'battle' : kind(item).toLowerCase()) : item.label ?? kind(item)),
    el('span', '', item.where ?? reportLocation(item) ?? ''), el('time', '', period || (Number.isFinite(item.time) ? clock(item.time) : '')))
  if (item.tag) kick.style.setProperty('--story', storyColor(item))
  const heading = el('h1', copy.title.length > 75 ? 'long' : '', copy.title)
  const source = item.source || (!item.status ? '' : item.original && !original ? item.editor || 'AI rewrite'
    : item.status === 'failed' ? 'Original. The AI rewrite was unavailable.' : item.original ? 'Original' : '')
  const byline = source || item.original ? el('p', 'links', source ? el('span', 'muted', source) : null,
    item.original ? link(original ? 'Read AI rewrite' : 'Read original', () => {
      original ? originals.delete(item.id) : originals.add(item.id)
      render()
    }, 'original') : null) : null
  return {
    top: [kick, heading, el('p', 'stand', paragraphs[0] ?? ''), item.stake ? el('p', 'stake', item.stake) : null],
    rest: [...(ships ? [drawForces(ships)] : []), ...drawTimeline(item), ...paragraphs.slice(1).map(text => el('p', 'text', text)),
      item.reward ? el('p', 'text', 'Reward: ' + item.reward) : null, ...drawCampaign(item), ...(item.tag && !ships ? drawFigure(item) : []),
      ...drawNotes(item), ...drawDispatches(item), ...drawThread(item), ...drawParties(item), byline]
  }
}

function drawTimeline(item) {
  const steps = (item.facts?.timeline ?? []).filter(s => Number.isFinite(s?.time) && s.text)
  return steps.length ? [el('ol', 'beats wide', ...steps.map(s => el('li', '', el('time', '', clock(s.time)), el('span', '', s.text))))] : []
}

// Supporting figures stay out of the story but within reach.
function drawNotes(item) {
  if (!item.notes?.length) return []
  const node = el('details', 'notes', el('summary', '', 'Figures and evidence'), el('ul', '', ...item.notes.map(n => el('li', '', n))))
  node.dataset.report = 'notes-' + item.id
  return [node]
}

function drawDispatches(item) {
  if (!item.dispatches?.length) return []
  return [section(item.tag === 'Contest' ? 'Reports in this story' : item.tag === 'Intel' ? 'Earlier attempts' : 'Battle reports included in these totals',
    ...item.dispatches.map(d => {
      const node = el('details', '', el('summary', '', el('time', '', clock(d.time)), ' ' + d.title),
        el('p', 'text copy', d.body), ...drawFigure(d), ...drawNotes(d))
      node.dataset.report = d.id
      return node
    }))]
}

function drawParties(item) {
  const ids = item.tag && !item.mission ? involved(item) : []
  return ids.length ? [el('div', 'parties', ...ids.map(id => {
    const node = button('', () => openProfile(id), hex(color(id)), fullName(id))
    node.title = 'Open the profile of ' + fullName(id)
    return node
  }))] : []
}

function drawThread(item) {
  const earlier = item.thread ?? []
  if (!earlier.length) return []
  return [section('Related reports', el('ol', 'beats', ...earlier.map(e => el('li', '', el('time', '', clock(e.time)), link(e.title, () => openAt(plain(e.location), e.id), 'thread/' + e.id)))))]
}

function storyRow(item, {title = item.title, detail = reportLocation(item), action, marks = [], stake, value} = {}) {
  const row = button('row', action ?? (() => openAt(plain(item.location), item.id)),
    el('span', 'kick', el('b', '', kind(item)), el('time', '', clock(item.time)), detail ? el('span', 'detail', detail) : null, stake,
      marks.length || value ? el('span', 'end', ...marks, value) : null), el('span', 'title', title))
  row.style.setProperty('--story', storyColor(item))
  return row
}

function drawRow(item, picked, nearby) {
  const where = sectorsOf(item).find(name => galaxy?.byName.has(name))
  const value = el('span', 'worth', worth(item))
  value.title = [articleNote(item), exactFigures(item)].filter(Boolean).join('\n')
  const stake = item.stake && el('span', 'stake', item.stake.length > 14 ? 'Local interest' : item.stake)
  if (stake) stake.title = item.stake
  const row = storyRow(item, {action: () => nearby ? openAt(where, item.id) : picked && narrow.matches ? openStory(null) : openStory(item.id),
    marks: involved(item).map(id => hex(color(id))), stake: stake || null, value: value.textContent ? value : null})
  row.dataset.key = 'story/' + item.id
  row.setAttribute('aria-pressed', picked)
  return row
}

// A small picture for the stories below the main one.
function miniature(item) {
  const f = item.facts ?? {}, sides = item.tag === 'War' && Object.entries(f.sides ?? {})
  const bars = (list, format) => {
    const peak = Math.max(1, ...list.map(([, n]) => n))
    return rows(list.slice(0, 3).map(([id, n]) => gauge(title(id), n / peak, format(n), color(id))))
  }
  if (sides?.length) return [el('p', 'small text', 'Value of ships lost'), bars(sides.map(([id, s]) => [id, s.credits]), n => compact(n).replace(' Cr', ''))]
  const losses = campaignStats(item)?.sides
  if (losses?.length) return [el('p', 'small text', 'Ships lost'), bars(losses.map(s => [s.id, s.ships]), String)]
  const shown = figure(item)
  if (shown?.sides) return [el('p', 'small text', 'Ships lost'), bars(shown.sides.filter(s => s.id).map(s => [s.id, s.lost]), String)]
  if (shown?.units) return [el('p', 'marks', ...shown.units.flatMap(u => Array.from({length: u.n}, () => hex(paint(u.id), u.outline))).slice(0, 24))]
  if (shown?.bar) {
    const total = shown.bar.reduce((n, b) => n + b.n, 0)
    return [el('p', 'small text', item.tag === 'Contest' ? 'Who held it' : shown.legend.map(l => l.text + ' ' + l.value).join(' · ')), bar(shown.bar.map(b => [b.n / total, paint(b.id) ?? '#33425a']), 'tall')]
  }
  return []
}
function drawThree(items) {
  $('three').replaceChildren(...items.map(item => {
    const card = button('card', () => openStory(item.id), el('span', 'kick', el('b', '', kind(item)), el('time', '', clock(item.time)), el('span', 'detail', reportLocation(item) ?? '')),
      el('span', 'title', item.title), item.stake ? el('span', 'stake', item.stake) : el('span', 'small text sum', (item.body ?? '').split(/\n\s*\n/)[0]), el('span', 'mini', ...miniature(item)))
    card.dataset.key = 'story/' + item.id
    card.style.setProperty('--story', storyColor(item))
    return card
  }))
}

function current() {
  if (data.waiting) return {news: [], lead: {label: 'GalNet News', where: '', ...waitingFor(data)}}
  const news = data.news.filter(item => (!state.channel || item.channels.includes(state.channel)) &&
    (!state.sector || sectorsOf(item).includes(state.sector)))
  if (!state.sector || news.length) return {news, lead: news.find(item => item.id === state.id) ?? news[0] ?? {
    label: 'GalNet News', where: '', title: 'Nothing to report', body: 'No reports match in ' + span(state.hours) + '. Try All reports or a longer time range.'}}
  const near = nearbyReports(data.news, state.sector, galaxy?.byName)
  return {news: near ?? [], nearby: near !== null, lead: {label: 'Sector', where: ownerName(state.sector), title: state.sector,
    body: 'No reports from this sector in ' + span(state.hours) + '.' + (near?.length ? ' The closest reports are listed beside this one.' : '')}}
}

const seen = {}
// Rebuilding only what changed keeps focus, scroll position and hover during polling.
function changed(part, value) {
  const key = JSON.stringify(value)
  if (seen[part] === key) return false
  seen[part] = key
  return true
}

function drawNews(shown, news, nearby) {
  const front = !listing(), inline = placeReports($, details, columns, front)
  const lone = inline && !state.mission && state.id === null
  const rest = $(inline ? 'leadRest' : 'lead')
  if (changed('lead', [shown, inline, lone, originals.has(shown.id)])) {
    const key = shown.id ?? shown.title, same = rest.dataset.report === String(key), above = rest.scrollTop
    const open = new Set([...rest.querySelectorAll('details[open]')].map(d => d.dataset.report))
    const parts = story(shown), back = shown.mission ? links(link('Back to the news', () => { state.mission = false; render() })) : null
    $('lead').replaceChildren(...(inline ? [] : list([...parts.top, ...parts.rest, back])))
    $('leadTop').replaceChildren(...(!inline || lone ? [] : list(parts.top)))
    $('leadRest').replaceChildren(...(!inline || lone ? [] : list([...parts.rest, back])))
    rest.dataset.report = key
    if (same) for (const d of rest.querySelectorAll('details')) d.open = open.has(d.dataset.report)
    rest.scrollTop = same ? above : 0
  }
  if (front) {
    const others = news.filter(item => item !== shown && item.id !== shown.id).slice(0, 3)
    if (changed('three', others)) drawThree(others)
    const all = Object.values((secret ? data.publicPlaces : data.places) ?? {}).reduce((a, b) => a + b, 0)
    $('showAll').title = all ? 'Every report in ' + span(state.hours) : ''
    return
  }
  const chosen = state.mission ? null : narrow.matches ? state.id : shown.id
  if (data.waiting) {
    if (!changed('list', [data.waiting, narrow.matches])) return
    // Side by side, the details already say it.
    $('listSummary').replaceChildren(...(narrow.matches ? [el('h2', '', shown.title), el('p', '', shown.body)] : []))
    $('list').replaceChildren()
    return
  }
  if (changed('list', [news, chosen, nearby, state.sector, state.view, state.channel, state.hours, !!galaxy, narrow.matches])) {
    const focused = $('list').contains(document.activeElement) && document.activeElement.dataset.key
    const about = state.channel ? ' on ' + title(state.channel) : ''
    $('listSummary').replaceChildren(...(state.sector ? [el('h2', '', state.sector), el('p', '', nearby ? 'No reports from this sector in ' + span(state.hours) + '. These are the closest ones.'
        : ownerName(state.sector) + '. ' + news.length + (news.length === 1 ? ' report in ' : ' reports in ') + span(state.hours) + '.')]
      : [el('h2', '', news.length + (state.view === 'major' ? ' major' : '') + (news.length === 1 ? ' report' : ' reports') + about), el('p', '', 'Newest first · ' + span(state.hours))]))
    $('list').replaceChildren(...news.map(item => drawRow(item, chosen != null && item.id === chosen, nearby)))
    if (!news.length) $('list').append(el('p', 'empty', nearby ? 'No reports from nearby sectors either.' : 'No reports to list.'))
    if (focused) [...$('list').children].find(row => row.dataset.key === focused)?.focus({preventScroll: true})
  }
}

// The panel of each layer, and the details that belong to it.
const GROUPS = {lead: ['front', 'reports'], loss: ['losses'], page: ['page'], risk: ['risk'], plan: ['plans'], tie: ['ties']}
const groupOf = () => overlaid() || PAGES.includes(state.layer) ? 'page' : {reports: 'lead', losses: 'loss', plans: 'plan', relations: 'tie'}[state.layer] ?? 'risk'
const details = newsView.querySelector('.galaxy'), columns = newsView.querySelector('main')
// Side by side, the details fill the second column. In one column they follow the open row.
function place(group) {
  const front = group === 'lead' && !listing()
  newsView.dataset.page = front ? 'front' : overlaid() ? state.profile ? 'profile' : 'factions' : state.layer
  for (const name of Object.keys(GROUPS)) for (const part of ['Top', 'Rest']) $(name + part).hidden = name !== group || (name === 'lead' && (front || !narrow.matches))
  $('rail').hidden = !front
  // My Empire keeps its map in sight above the list on a phone.
  const above = narrow.matches && state.layer === 'empire' && !overlaid()
  const home = $(above ? 'mapSlot' : 'upper')
  if ($('chart').parentElement !== home) home.append($('chart'))
  const near = narrow.matches && front
  if (near ? $('lead').nextElementSibling !== $('you') : $('you').parentElement !== $('rail')) near ? $('lead').after($('you')) : $('rail').prepend($('you'))
  const panel = $(GROUPS[group].at(-1)), row = narrow.matches && !front && panel.querySelector('.tr[aria-pressed=true],.row[aria-pressed=true]')
  if (row) {
    if (row.nextElementSibling !== details) row.after(details)
  } else if (details.parentElement !== columns) columns.append(details)
  details.classList.toggle('inline', !!row)
}

function render() {
  const held = document.activeElement, spot = scrollY
  owners = Object.fromEntries(Object.entries(data.owners ?? {}).map(([name, id]) => [plain(name), id]))
  const {news, lead, nearby} = current()
  const dispatch = opening !== null && lead.dispatches?.find(d => d.id === opening)
  const arrived = opening !== null && (lead.id === opening || !!dispatch)
  if (arrived) opening = null
  const mission = state.mission && data.missions.find(m => m.tag.startsWith('Active'))
  const shown = mission ? {...mission, tag: '', label: mission.tag, mission: true} : lead
  const group = groupOf(), over = overlaid(), layer = over ? '' : state.layer
  for (const [name, panels] of Object.entries(GROUPS)) for (const id of panels) $(id).hidden = name !== group
  for (const [id, name] of [['lossControls', 'loss'], ['pageControls', 'page'], ['riskControls', 'risk'], ['planControls', 'plan'], ['tradeFilters', 'page']]) $(id).classList.toggle('off', name !== group)
  let ready = true
  if (group === 'lead') drawNews(shown, news, nearby)
  if (group === 'page') {
    $('page').setAttribute('aria-label', state.profile ? 'Faction profile' : over ? 'Factions' : LAYERS[layer])
    if (pages) ready = pages.draw(data)
    else if (changed('page', 'missing')) $('pageSummary').replaceChildren(el('p', '', 'Restart the GalNet News server to load this page.'))
  }
  if (group === 'loss') ready = drawLosses()
  if (group === 'risk') { risk?.draw(data); ready = !!data.risk }
  if (group === 'plan') { invasions?.draw(data); ready = !!data.invasions; $('planControls').hidden = secret || !data.invasions }
  if (group === 'tie') drawRelations()
  drawNav()
  drawFilters()
  drawChannels()
  place(group)
  drawMap(news, lead, nearby)
  if (group === 'lead' && !listing()) { drawYou(); drawLatest(news, shown) }
  $('time').textContent = data.waiting ? '' : clock(data.time)
  $('edition').textContent = data.nextEdition ? 'Next edition ' + clock(data.nextEdition) : ''
  $('edition').title = data.ai ? data.editor || 'Local AI editing is on' : ''
  // Moving the details takes the focus and shortens the page for a moment.
  if (held !== document.activeElement && held?.isConnected && details.contains(held)) held.focus({preventScroll: true})
  if (restore && ready) scrollBack()
  else if (narrow.matches && scrollY !== spot) scrollTo(0, spot)
  if (dispatch && !mission) {
    const target = [...newsView.querySelectorAll('#lead details,#leadRest details')].find(d => d.dataset.report === String(dispatch.id))
    if (target) {
      target.open = true
      target.scrollIntoView({block: 'nearest'})
    }
  } else if (arrived && listing()) $('list').querySelector('[aria-pressed=true]')?.scrollIntoView({block: 'nearest'})
}
narrow.addEventListener('change', () => { if (!newsView.hidden) render() })

// Whatever narrows the page, in one place. Each filter can be removed on its own.
function activeFilters() {
  if (overlaid()) return []
  const {layer} = state, panel = PANELS[layer], sector = sectorFilter()
  const faction = layer === 'supply' ? operator() : state.channel
  const limit = (key, text) => layer === 'supply' && state.trade[key] && {text, without: {}, clear: () => { state.trade = {...state.trade, [key]: NO_TRADE[key]}; render() }}
  const everyone = {channel: ''}
  return [
    faction && {text: title(faction), id: faction, without: everyone, clear: () => layer === 'supply' ? pickOperator('') : change(everyone)},
    sector && {text: sector, without: {[panel]: ''}, clear: () => change({[panel]: ''})},
    limit('ware', pages?.ware(state.trade.ware)),
    limit('search', '“' + state.trade.search + '”'),
    limit('credits', 'At least ' + compact(state.trade.credits)),
    limit('units', 'At least ' + state.trade.units.toLocaleString('en-US') + ' units'),
    limit('calm', 'No riskier than average')
  ].filter(Boolean)
}
function drawFilters() {
  const active = activeFilters(), strip = $('filters'), last = state.trail.at(-1)
  const back = last ? 'Back to ' + placeName(last.state) : state.layer === 'reports' && !overlaid() && !listing() && state.id !== null ? 'Back to the top story' : ''
  strip.hidden = !active.length && !back
  if (!changed('filters', [state.layer, back, active.map(f => f.text)])) return
  const held = strip.contains(document.activeElement)
  const chips = active.map(({text, id, clear}) => {
    const node = button('chip', clear, id ? hex(color(id)) : null, el('span', '', text), el('b', '', '×'))
    node.title = 'Remove this filter'
    node.setAttribute('aria-label', text + '. Remove this filter')
    return node
  })
  if (back) chips.unshift(link(back, last ? stepBack : () => change({}), 'back'))
  if (active[0]?.id) chips.push(link('Faction profile', () => openProfile(activeFilters()[0].id)))
  if (active.length > 1) chips.push(link('Clear all', () => {
    if (state.layer === 'supply') state.trade = NO_TRADE
    change(Object.assign({}, ...activeFilters().map(f => f.without)))
  }))
  strip.replaceChildren(...chips)
  if (held) (chips[0] ?? $('chapters').firstChild).focus({preventScroll: true})
}

function setHours(hours) {
  state.hours = hours
  render()
  refresh()
}
$('hours').onchange = () => setHours($('hours').value)
for (const option of $('hours').options) {
  const node = button('', () => setHours(option.value), option.value + 'h')
  node.dataset.hours = option.value
  node.title = 'The last ' + option.textContent
  $('ranges').append(node)
}
// Any faction can run a station, but only the major ones are channels.
const operator = () => state.trade.owner || state.channel
function pickOperator(id) {
  const channel = data.factions.some(f => f.id === id) ? id : ''
  change({channel})
  state.trade = {...state.trade, owner: channel ? '' : id}
  render()
}
function pickChannel(id) {
  // The front page and the lists of reports have no room for two filters at once.
  change({channel: state.channel === id ? '' : id, ...(state.layer === 'reports' ? {sector: ''} : {})})
}

function drawChannels() {
  const sides = [...data.factions].sort((a, b) => b.sectors - a.sectors)
  const held = sides.reduce((n, r) => n + r.sectors, 0), all = sectorTally(data.owners, held)
  const minor = Object.values(data.owners ?? {}).filter(id => id !== 'ownerless' && !sides.some(r => r.id === id))
  if (changed('channels', [sides.map(r => [r.id, r.sectors]), all, state.channel, minor.length])) {
    const entry = (id, short, name, sectors, tint) => {
      const node = button('', () => id ? pickChannel(id) : change({channel: ''}), el('b', '', short), el('span', '', String(sectors)))
      node.style.flex = id ? Math.max(sectors, 1) + ' 0 3.6rem' : '0 0 5rem'
      node.style.setProperty('--faction', tint)
      node.setAttribute('aria-pressed', state.channel === id)
      node.title = id ? name + ', ' + sectors + (sectors === 1 ? ' sector' : ' sectors') : all.text
      return node
    }
    const focus = [...$('channels').children].indexOf(document.activeElement)
    $('channels').className = state.channel ? 'filtered' : ''
    $('channels').replaceChildren(entry('', 'All', 'All factions', all.total || '', '#e9eef5'),
      ...sides.map(r => entry(r.id, code(r.id), fullName(r.id), r.sectors, color(r.id))))
    if (focus >= 0) $('channels').children[focus]?.focus()
    const others = new Set(minor).size
    $('directory').firstElementChild.textContent = others ? others + ' more' : 'Factions'
    $('directory').lastElementChild.textContent = others ? minor.length + ' held' : ''
    const option = (value, label) => {
      const node = el('option', '', label)
      node.value = value
      return node
    }
    if (document.activeElement !== $('channelPick')) $('channelPick').replaceChildren(option('', 'All factions'), ...sides.map(r => option(r.id, title(r.id))), option('more', 'Other factions…'))
  }
  if (document.activeElement !== $('channelPick')) $('channelPick').value = state.channel
  $('directory').setAttribute('aria-pressed', state.directory && !state.profile)
}
$('channelPick').onchange = () => {
  const id = $('channelPick').value
  $('channelPick').blur()
  if (id === 'more') openDirectory()
  else change({channel: id, ...(state.layer === 'reports' ? {sector: ''} : {})})
}
$('channels').addEventListener('wheel', event => {
  const strip = $('channels')
  if (strip.scrollWidth <= strip.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
  event.preventDefault()
  strip.scrollLeft += event.deltaY
}, {passive: false})

/* ---------- Moving between pages ---------- */

function reload() {
  lastPage[chapterOf(state.layer)] = state.layer
  render()
  refresh()
}
function selectLayer(layer) {
  if (layer === 'reports') {
    // News always leads back to the front page.
    Object.assign(state, {view: 'front', sector: '', id: null, mission: false})
  } else if (state.layer === layer && !overlaid()) return
  else if (PANELS[layer]) state[PANELS[layer]] = sectorFilter()
  Object.assign(state, {layer, profile: null, directory: false, trail: []})
  restore = null
  reload()
  if (narrow.matches) scrollTo(0, 0)
}
// Go somewhere that has a way back: a profile, the directory, or a page opened from a list.
function visit(next) {
  const {trail, ...now} = state
  state.trail = [...trail, {state: now, top: scrolled()}].slice(-12)
  Object.assign(state, {mission: false, profile: null, directory: false}, next)
  restore = null
  reload()
  if (narrow.matches && opening === null) scrollTo(0, 0)
}
function stepBack() {
  const last = state.trail.at(-1)
  if (!last) return
  // The time range belongs to the whole page.
  Object.assign(state, last.state, {hours: state.hours, trail: state.trail.slice(0, -1)})
  $('split').value = state.split
  $('riskRank').value = state.riskRank
  restore = last.top
  opening = null
  reload()
}
function openProfile(id) {
  if (id && state.profile !== id) visit({profile: id})
}
function openDirectory() {
  if (state.directory && !state.profile) return state.trail.length ? stepBack() : selectLayer(state.layer)
  visit({directory: true, search: ''})
  // On a phone, the keyboard would cover the list.
  if (pointer.matches) $('pageSearch').focus({preventScroll: true})
}
$('directory').onclick = openDirectory
$('showAll').onclick = () => change({view: 'all'})
$('showMajor').onclick = () => change({view: 'major'})

const ICONS = {
  News: 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.500h7M7 16h4',
  Combat: 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 2v6M12 16v6M2 12h6M16 12h6',
  Economy: 'M4 20V11l5 3v-3l5 3V5h5v15zM8 17h2M13 17h2',
  Empire: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 8.500l3 5.500-3-1.200L9 14z',
  Fleet: 'M12 4l5 9H7zM5 15h14l1 4H4z',
  Stations: 'M12 2l9 5v10l-9 5-9-5V7zM12 7.500L7.500 10v4.500L12 17l4.500-2.500V10z',
  Map: 'M8 4l4 2.300v4.600L8 13.200 4 10.900V6.300zM16 10.800l4 2.300v4.600L16 20l-4-2.300v-4.600z'
}
const icon = name => draw('svg', {viewBox: '0 0 24 24', 'aria-hidden': 'true'}, draw('path', {d: ICONS[name]}))
const openChapter = name => { if (name === 'News' || overlaid() || chapterOf(state.layer) !== name) selectLayer(lastPage[name]) }
for (const name of Object.keys(CHAPTERS)) {
  const node = button('', () => openChapter(name), name), dock = button('', () => openChapter(name), icon(name.replace('My ', '')), name.replace('My ', ''))
  node.dataset.name = dock.dataset.name = name
  $('openMap').before(node)
  $('dock').append(dock)
}
// The full map has the same navigation, made of links.
function mapNav() {
  const [chapters, dock] = ['chapters', 'dock'].map(id => mapRoot.getElementById(id))
  for (const name of Object.keys(CHAPTERS)) for (const [nav, ...label] of [[chapters, name], [dock, icon(name.replace('My ', '')), name.replace('My ', '')]]) {
    const node = el('a', '', ...label)
    node.dataset.name = name
    nav.append(node)
  }
  for (const [nav, ...label] of [[chapters, 'Full map'], [dock, icon('Map'), 'Map']]) {
    const node = el('a', '', ...label)
    node.href = '/map'
    node.setAttribute('aria-current', 'page')
    nav.append(node, ...fleetLinks(nav === dock))
  }
}
// Ships and stations share a page of their own, so their links load it.
const fleetLinks = docked => [['Fleet', '/fleet'], ['Stations', '/fleet#stations']].map(([name, href]) => Object.assign(el('a', '', ...(docked ? [icon(name)] : []), name), {href}))
const dockMap = el('a', '', icon('Map'), 'Map')
dockMap.href = '/map'
$('dock').append(dockMap, ...fleetLinks(true))
function drawNav() {
  const chapter = chapterOf(state.layer), over = overlaid(), news = state.layer === 'reports' && !over
  for (const node of newsView.querySelectorAll('#chapters button,#dock button')) {
    if (node.dataset.name === chapter && !state.directory) node.setAttribute('aria-current', 'page')
    else node.removeAttribute('aria-current')
  }
  // Reports have their editions where the other sections have their pages.
  const tabs = over ? [] : news ? listing() ? Object.entries(EDITIONS) : [] : CHAPTERS[chapter].length > 1 ? CHAPTERS[chapter].map(layer => [layer, LAYERS[layer]]) : []
  if (changed('layers', tabs)) $('layers').replaceChildren(...tabs.map(([key, label]) => {
    const node = button('', () => news ? change({view: key, ...(key === 'front' ? {sector: ''} : {})}) : selectLayer(key), label)
    node.dataset.layer = key
    return node
  }))
  for (const node of $('layers').children) {
    const on = node.dataset.layer === (news ? state.sector ? '' : state.view : state.layer)
    if (on && !node.hasAttribute('aria-current') && narrow.matches) queueMicrotask(() => node.scrollIntoView({inline: 'nearest', block: 'nearest'}))
    on ? node.setAttribute('aria-current', 'page') : node.removeAttribute('aria-current')
  }
  $('layers').hidden = !tabs.length
  $('sub').hidden = !tabs.length && !(state.directory && !state.profile)
  for (const node of $('ranges').children) node.setAttribute('aria-pressed', node.dataset.hours === state.hours)
  $('hours').value = state.hours
  $('intel').hidden = !sensitive()
  $('intel').textContent = secret ? 'Show intelligence' : 'Hide intelligence'
}

/* ---------- Losses ---------- */

let ledger = null, lossSpot = ''
for (const [exchange, label] of [[false, 'Lost'], [true, 'Lost and destroyed']]) {
  const node = button('', () => { state.exchange = exchange; render() }, label)
  node.dataset.mode = exchange ? 'exchange' : 'losses'
  $('lossMode').append(node)
}
for (const [metric, label] of [['credits', 'Value'], ['count', 'Count']]) {
  const node = button('', () => { state.metric = metric; render() }, label)
  node.dataset.metric = metric
  $('metrics').append(node)
}
$('split').onchange = () => { state.split = $('split').value; render() }

function filterLosses(name) {
  state.lossSector = state.lossSector === name ? '' : name
  render()
}
const lossLabel = row => state.metric === 'count' ? row.count.toLocaleString('en-US') : amount(row)
const lossShort = row => state.metric === 'count' ? row.count.toLocaleString('en-US') : !row.count ? '0' : amount(row).replace(' Cr', '')
const lossDetail = row => !row.count ? 'none recorded' : toll(row) + ' · ' + (row.credits ?
  (row.unpriced ? 'at least ' : '') + row.credits.toLocaleString('en-US') + ' Cr' : 'value unknown')
const partName = id => state.split === 'sector' ? id : state.split === 'attacker' ? fullName(id)
  : ({station: 'Stations', unknown: 'Unknown class', s: 'S ships', m: 'M ships', l: 'L ships', xl: 'XL ships'})[id] ?? id
const muted = text => el('span', 'muted', text)

function lossPage() {
  const {channel, lossSector: sector, metric, split, exchange} = state
  const {rows: sides, peak, total, roles, largest, contested} = ledger, name = id => id === 'player' ? 'You' : fullName(id)
  const id = picked('losses', sides.map(row => row.id), channel), open = sides.find(row => row.id === id)
  const shade = (id, i) => mix(color(id), [1, .73, .48][i] ?? .32)
  const parts = row => bar(lossSegments(row.parts, metric).map((part, i) => [part[metric] / peak, shade(row.id, i), (part.other ? 'Other (' + part.other + ')' : partName(part.id)) + ' · ' + lossDetail(part)]))
  const extra = []
  if (largest) {
    const model = largest.model || (largest.hull === 'unknown' ? 'Ship' : largest.hull.toUpperCase() + ' ship')
    const line = el('p', 'fact', muted('Costliest ship '), who(largest.owner, model), ' ' + compact(largest.credits))
    line.title = [fullName(largest.owner), model, largest.code, largest.sector, largest.credits.toLocaleString('en-US') + ' Cr'].join(' · ')
    extra.push(line)
  }
  if (!sector && contested && galaxy?.byName.has(contested.id)) {
    const line = el('p', 'fact', muted('Most contested '), link(contested.id, () => filterLosses(contested.id), 'contested'), ' ' + contested.count + (contested.count === 1 ? ' loss' : ' losses'))
    line.title = 'Most losses to identified opponents · ' + lossDetail(contested)
    extra.push(line)
  }
  const detail = () => {
    const priced = !open.unpriced && !open.destroyed.unpriced, balance = open.destroyed[metric] - open[metric]
    const gap = metric === 'credits' ? compact(Math.abs(balance)) : Math.abs(balance) + (Math.abs(balance) === 1 ? ' asset' : ' assets')
    const verdict = metric === 'credits' && !priced ? 'Incomplete valuations' : !balance ? 'Equal exchange' : (balance > 0 ? 'Destroyed ' : 'Lost ') + gap + ' more than it ' + (balance > 0 ? 'lost' : 'destroyed')
    const stories = lossStories(secret ? withoutIntel(data.lossReports ?? []) : data.lossReports ?? [], id, sector), listed = open.parts.slice(0, 10), most = Math.max(1, listed[0]?.[metric] ?? 0)
    return {top: [el('p', 'kicker', who(id, name(id))), el('h1', '', open.count ? lossLabel(open) + ' lost' : 'No recorded losses'), el('p', 'text', (open.count ? toll(open) + ' destroyed. ' : '') + verdict + '.')],
      rest: [listed.length ? section({sector: 'Where it lost them', attacker: 'Who destroyed them', hull: 'What it lost'}[split], rows(listed.map((part, i) => {
          const label = split === 'attacker' ? who(part.id === 'unknown' ? 'ownerless' : part.id, partName(part.id)) : partName(part.id), known = split === 'sector' && galaxy?.byName.has(part.id)
          const line = gauge(label, part[metric] / most, lossShort(part), shade(id, Math.min(i, 2)), known && (() => { if (sector !== part.id) filterLosses(part.id) }), 'part/' + part.id)
          line.title = lossDetail(part)
          return line
        })), open.parts.length > listed.length ? el('p', 'fine', 'And ' + (open.parts.length - listed.length) + ' more.') : null) : null,
        facts([['Lost', open.count ? toll(open) + ', ' + amount(open) : 'Nothing recorded'], ['Destroyed', open.destroyed.count ? toll(open.destroyed) + ', ' + amount(open.destroyed) : 'No confirmed kills']]),
        section('Top reports by value', stories.length ? el('div', 'stories', ...stories.map(item => lossStory(item, id, sector))) : el('p', 'text', 'No matching battle reports yet.')),
        links(link('Faction profile', () => openProfile(id), 'profile/' + id))]}
  }
  const since = data.war?.since, partial = Number.isFinite(since) && since > data.time - Number(data.hours) * 3600
  const plainColumns = [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: metric === 'count' ? 'Lost' : 'Lost, Cr', width: 'minmax(0,2.2fr)', cls: 'val'}, {name: 'Ships', width: '4.4rem', cls: 'r'}, {name: 'Stations', width: '4.8rem', cls: 'r opt'}, {name: metric === 'count' ? 'Destroyed' : 'Destroyed, Cr', width: '6.8rem', cls: 'r'}]
  const both = [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: 'Lost', width: '5.4rem', cls: 'r'}, {name: '', width: 'minmax(0,2fr)', cls: 'bar'}, {name: 'Destroyed', width: '5.4rem'}, {name: metric === 'count' ? 'Balance' : 'Balance, Cr', width: '6.4rem', cls: 'val r'}]
  const net = row => {
    const n = row.destroyed[metric] - row[metric]
    return metric === 'credits' && (row.unpriced || row.destroyed.unpriced) ? muted('Unknown') : n ? (n > 0 ? '+' : '−') + (metric === 'count' ? Math.abs(n) : compact(Math.abs(n)).replace(' Cr', '')) : muted('Even')
  }
  return {title: total.count ? total.credits ? (total.unpriced ? 'At least ' : '') + compact(total.credits) + ' lost' : 'Losses of unknown value' : 'No recorded losses', scope: partial ? 'Records start ' + clock(since) : null,
    lines: [total.count ? toll(total) + ' destroyed' + (total.unpriced ? ', ' + total.unpriced + ' unpriced' : '') + '. ' + (total.ships ? roles.military + ' military and ' + roles.civilian + ' civilian' + (roles.unknown ? ', ' + roles.unknown + ' unclassified' : '') + '.' : '') : null],
    extra, about: ['Values are estimates at average prices. ≥ means that some losses have no known price.', exchange ? 'Left is what a faction lost. Right is what it destroyed.' : 'Bars show the three largest parts and the rest.',
      partial && 'The first loss on record is from ' + clock(since) + '. Anything earlier is unknown.'],
    columns: exchange ? both : plainColumns,
    rows: sides.map(row => ({key: row.id, open: row === open, pick: () => pick('losses', row.id, row === open), title: name(row.id) + ' · Lost ' + lossDetail(row) + ' · Destroyed ' + lossDetail(row.destroyed),
      cells: exchange ? [who(row.id, name(row.id)), lossShort(row), tools.halves(peak, [row[metric], mix(color(row.id), .6)], [row.destroyed[metric], color(row.id)]), lossShort(row.destroyed), net(row)]
        : [who(row.id, name(row.id)), el('span', 'meter', el('b', '', lossShort(row)), parts(row)), row.ships ? String(row.ships) : muted('0'), row.stations ? String(row.stations) : muted('0'), row.destroyed.count ? lossShort(row.destroyed) : muted('0')],
      note: exchange ? 'Lost ' + lossShort(row) + ', destroyed ' + lossShort(row.destroyed) : toll(row) + (row.destroyed.count ? ' · destroyed ' + lossShort(row.destroyed) : '')})),
    none: !data.war?.losses ? 'Waiting for loss data…' : 'No recorded losses here in ' + span(state.hours) + '.', ...(open && detail())}
}

function drawLosses() {
  for (const node of $('metrics').children) node.setAttribute('aria-pressed', node.dataset.metric === state.metric)
  const {channel, lossSector, metric, split, exchange} = state, losses = data.war?.losses
  for (const node of $('lossMode').children) node.setAttribute('aria-pressed', (node.dataset.mode === 'exchange') === exchange)
  $('lossControls').hidden = !losses
  if (changed('losses', [data.waiting, data.run, data.hours, data.war?.since, losses, data.lossReports, secret, channel, lossSector, metric, split, exchange, state.picks, narrow.matches, !!galaxy])) {
    ledger = lossSummary(losses ?? [], state)
    const spot = [lossSector, channel, exchange].join('|')
    write('loss', data.waiting ? {lines: [waitingFor(data).line]} : lossPage(), {moved: spot !== lossSpot})
    lossSpot = spot
  }
  return !!losses
}

function lossStory(item, channel, sector) {
  const value = el('span', 'worth', amount(item))
  value.title = [sector, fullName(channel), item.credits.toLocaleString('en-US') + ' Cr'].filter(Boolean).join(' · ')
  const sides = Object.keys(item.facts.sides ?? {})
  // War headlines may quote just one side while this list ranks both.
  const sectors = Object.keys(item.facts.breakdown ?? {}), where = sector || (sectors.length === 1 ? sectors[0] : '')
  const title = item.tag === 'War' && sides.length === 2
    ? sides.map(shortName).join(' vs ') + (where ? ' in ' + where : sectors.length ? ' · ' + sectors.length + ' sectors' : '') : item.title
  const node = storyRow(item, {title, detail: null, value, action: () => openAt(sector || plain(item.location), item.id)})
  node.title = item.title
  node.dataset.key = 'story/' + item.id
  return node
}

/* ---------- Galaxy map ---------- */

const VIEW = {x: -268, y: -186, w: 476, h: 320}
// Hand-placed clear of the sectors. A label hides when its faction holds nothing nearby.
const LABELS = [['boron', -240, -142], ['split', -105, -160], ['split', 14, -172], ['freesplit', 125, -142],
  ['terran', -240, -8], ['argon', -67, -22], ['antigone', -122, -7], ['teladi', 95, -48], ['paranid', 80, 52],
  ['holyorder', -10, 87], ['pioneers', -163, 107]]
const flat = (x, y, r) => [0, 1, 2, 3, 4, 5].map(k =>
  (x + r * Math.cos(k * Math.PI / 3)).toFixed(1) + ',' + (y + r * Math.sin(k * Math.PI / 3)).toFixed(1)).join(' ')
const pointed = (x, y, r) => [0, 1, 2, 3, 4, 5].map(k =>
  (x + r * Math.sin(k * Math.PI / 3)).toFixed(1) + ',' + (y + r * Math.cos(k * Math.PI / 3)).toFixed(1)).join(' ')
// Opaque blends keep gate links from showing through the sectors.
const mix = (tint, k) => '#' + [1, 3, 5].map((i, n) =>
  Math.round(parseInt(tint.slice(i, i + 2), 16) * k + [7, 11, 18][n] * (1 - k)).toString(16).padStart(2, '0')).join('')
// The part of the galaxy on screen, the size of its frame in pixels, and how many map units one pixel covers.
let box = {...VIEW}, frame = {w: VIEW.w, h: VIEW.h}, unit = 1, grown = false
const left = x => ((x - box.x) / box.w * 100).toFixed(2) + '%'
const top = y => ((y - box.y) / box.h * 100).toFixed(2) + '%'

let owners = {}
const ownerName = name => owners[name] ? fullName(owners[name]) : 'No owner reading yet'
function reports(name) {
  const n = galaxy.places[name] ?? 0
  return n === 0 ? 'no reports' : n === 1 ? '1 report' : n + ' reports'
}
const plans = () => secret ? [] : (data.plans ?? []).map(p => ({...p, sector: plain(p.sector)}))
// What a page says about one sector: a size from 0 to 1, a faction and a sentence.
function reading(name) {
  if (overlaid() || PAGES.includes(state.layer)) return pages?.reading(name) ?? null
  if (state.layer === 'losses') {
    const side = ledger?.map[name]
    return side ? {size: Math.max(1, side[state.metric]) / galaxy.peak, id: side.leader,
      text: toll(side) + ' lost' + (side.credits ? ', worth ' + (side.unpriced ? 'at least ' : '') + compact(side.credits) : ', value unknown')} : null
  }
  if (['trade', 'empire'].includes(state.layer)) return risk?.reading(name) ?? null
  if (state.layer === 'plans') return secret ? null : invasions?.reading(name) ?? null
  return null
}
const planning = id => plans().filter(p => p.faction === id || owners[p.sector] === id)
function planMarkers(plans) {
  const depth = new Map()
  return plans.flatMap(({faction, sector, phase}) => {
    const goal = galaxy.byName.get(sector)
    if (!goal) return []
    const [x, y, r] = goal
    const i = depth.get(sector) ?? 0
    depth.set(sector, i + 1)
    const dash = phase === 'preparing' ? '5 3' : phase === 'retreating' ? '.2 3.4' : 'none'
    const ring = r + 2.5 + 3.5 * i
    const outline = draw('polygon', {points: flat(x, y, ring), fill: 'none', stroke: color(faction),
      'stroke-width': phase === 'attacking' ? 2.4 : 1.8, 'stroke-linecap': 'round',
      'stroke-dasharray': dash, 'data-phase': phase})
    return phase === 'attacking' ? [outline, draw('polygon', {points: flat(x, y, ring - 2.1),
      fill: color(faction), 'fill-opacity': .22, stroke: '#fff', 'stroke-width': .85})] : [outline]
  })
}

// What a press on a sector does depends on the page.
function pressSector(name) {
  if (state.profile) return readSector(name)
  if (state.directory) return visitOwner(name)
  if (PAGES.includes(state.layer)) return pages?.filter(name)
  if (state.layer === 'losses') return filterLosses(name)
  if (state.layer === 'plans') return invasions?.filter(name)
  if (state.layer === 'relations') return ORDER.includes(owners[name]) ? selectTie(owners[name]) : null
  if (state.layer !== 'reports') return risk?.filter(name)
  state.sector === name ? change({sector: ''}) : pickSector(name)
  if (narrow.matches) scrollTo(0, 0)
}
function buildMap({sectors, links}) {
  const layer = () => draw('g', {})
  const overlay = {plans: layer(), names: layer(), hover: layer(), you: layer(), also: layer(), lead: layer()}
  const labels = LABELS.map(([id, x, y]) => ({id, x, y, node: draw('text', {x, y,
    fill: Object.hasOwn(blocs, id) ? color(id) : '#93a5ba'}, id === 'pioneers' ? 'Pioneers' : shortName(id))}))
  const items = sectors.map(([x, y, r, name]) => {
    const shape = draw('polygon', {points: flat(x, y, r), 'stroke-width': .8})
    const pin = draw('circle', {cx: x, cy: y, fill: '#fff'})
    const enter = () => { hover = name; drawHover() }
    const leave = () => { if (hover === name) { hover = null; drawHover() } }
    const node = button('', () => pressSector(name))
    node.onmouseenter = node.onfocus = enter
    node.onmouseleave = node.onblur = leave
    return {name, shape, pin, node, x, y, r}
  })
  const card = el('div', 'card'), svg = draw('svg', {'aria-hidden': 'true'},
    draw('path', {d: links, stroke: '#33425a', 'stroke-width': 1.1, fill: 'none'}),
    ...items.map(i => i.shape), ...labels.map(l => l.node), ...items.map(i => i.pin),
    overlay.plans, overlay.names, overlay.hover, overlay.you, overlay.also, overlay.lead)
  card.hidden = true
  galaxy = {items, labels, overlay, card, svg, places: {}, peak: 1, byName: new Map(sectors.map(s => [s[3], s]))}
  $('map').replaceChildren(svg, ...items.map(i => i.node), card)
  aim([])
  new ResizeObserver(([{contentRect: {width, height}}]) => {
    if (!width || !height || Math.abs(width - frame.w) + Math.abs(height - frame.h) < 2) return
    frame = {w: width, h: height}
    changed('map', null)
    drawMap()
  }).observe($('map'))
}

// Frame the sectors a page is about, with some room around them. Without any, show the whole galaxy.
function aim(names) {
  const spots = names.map(name => galaxy.byName.get(name)).filter(Boolean), ratio = frame.w / frame.h
  let {x, y, w, h} = VIEW
  if (spots.length) {
    const [x0, x1, y0, y1] = [Math.min(...spots.map(s => s[0] - s[2])), Math.max(...spots.map(s => s[0] + s[2])), Math.min(...spots.map(s => s[1] - s[2])), Math.max(...spots.map(s => s[1] + s[2]))]
    const wide = Math.max(190, x1 - x0 + 70), high = Math.max(105, y1 - y0 + 44)
    if (wide < VIEW.w * .8 && high < VIEW.h * .85) [x, y, w, h] = [(x0 + x1 - wide) / 2, (y0 + y1 - high) / 2, wide, high]
  }
  const [wide, high] = w / h < ratio ? [h * ratio, h] : [w, w / ratio]
  // Stay inside the galaxy as long as it is larger than the frame.
  const fit = (center, size, start, full) => size >= full ? start + (full - size) / 2 : Math.max(start, Math.min(start + full - size, center - size / 2))
  box = {x: fit(x + w / 2, wide, VIEW.x, VIEW.w), y: fit(y + h / 2, high, VIEW.y, VIEW.h), w: wide, h: high}
  unit = box.w / frame.w
  galaxy.svg.setAttribute('viewBox', [box.x, box.y, box.w, box.h].map(n => n.toFixed(1)).join(' '))
  $('map').style.setProperty('--label', labelSize().toFixed(2) + 'px')
  $('map').style.setProperty('--name', nameSize().toFixed(2) + 'px')
  for (const {node, x, y, r} of galaxy.items) {
    Object.assign(node.style, {left: left(x), top: top(y), width: (r * 200 / box.w).toFixed(2) + '%', height: (r * 173.2 / box.h).toFixed(2) + '%'})
    node.hidden = x + r < box.x || x - r > box.x + box.w || y + r < box.y || y - r > box.y + box.h
  }
}
// The text keeps its size on screen while the map around it grows and shrinks.
const labelSize = () => Math.min(15.5, 13 * unit), nameSize = () => Math.min(15, 13.5 * unit)

// The sectors that a page is about right now.
function subjects(focus, spots, land) {
  if (grown || state.directory && !state.profile) return []
  if (state.layer === 'reports' && !overlaid()) return listing() ? spots : []
  if (focus) return [focus]
  if (state.profile || land) return galaxy.items.filter(({name}) => owners[name] === (state.profile || land)).map(i => i.name)
  // A few ships far from everything else should not zoom the map out.
  const rated = galaxy.items.map(({name}) => [name, reading(name)?.size ?? 0]).filter(([, size]) => size).sort((a, b) => b[1] - a[1])
  const all = rated.reduce((n, [, size]) => n + size, 0)
  let sum = 0
  return rated.filter(([, size]) => (sum += size) - size < all * .88).map(([name]) => name)
}

// The sectors that matter most on this page: yours, then the leading reports or the largest circles.
function important(news, focus, here, marked) {
  const names = overlaid() ? [] : state.layer === 'reports' ? news.flatMap(item => sectorsOf(item).slice(0, 1))
    : state.layer === 'plans' ? marked.map(m => m.sector)
    : galaxy.items.map(i => [i.name, reading(i.name)?.size ?? 0]).filter(([, size]) => size).sort((a, b) => b[1] - a[1]).map(([name]) => name)
  return [...new Set([here, ...names])].filter(name => name !== focus && galaxy.byName.has(name)).slice(0, 7)
}
// Write each name where it covers the fewest hexagons, and leave it out where there is no room.
function drawNames(names, taken, focus, here) {
  const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
  galaxy.overlay.names.replaceChildren(...names.flatMap(name => {
    const [x, y, r] = galaxy.byName.get(name), main = name === focus, you = name === here
    const size = nameSize() * (main ? 1.2 : 1), high = size * 1.1, text = you && !main ? 'You' : name, wide = text.length * size * .5 + 2
    const spots = [[x, y + r * .87 + high * .6], [x, y - r * .87 - high * .6], [x + r + wide / 2 + 1.5, y], [x - r - wide / 2 - 1.5, y]].map(([cx, cy]) => {
      const place = [cx - wide / 2, cy - high / 2, cx + wide / 2, cy + high / 2]
      const covers = [...galaxy.byName.values()].filter(([sx, sy, sr]) => overlap(place, [sx - sr * .8, sy - sr * .75, sx + sr * .8, sy + sr * .75])).length
      return {cx, cy, place, covers}
    }).filter(({place: [x0, y0, x1, y1]}) => x0 > box.x && x1 < box.x + box.w && y0 > box.y && y1 < box.y + box.h && !taken.some(other => overlap([x0, y0, x1, y1], other)))
      .sort((a, b) => a.covers - b.covers)
    // The open sector always gets its name. The others need a free spot.
    const best = spots[0] ?? (main ? {cx: x, cy: y + r * .87 + high * .6} : null)
    if (!best || !main && best.covers > 2) return []
    if (best.place) taken.push(best.place)
    return [draw('text', {class: main ? 'name main' : you ? 'name here' : 'name', x: best.cx, y: best.cy + size * .34}, text)]
  }))
}

let keyed = false
try { keyed = localStorage.getItem('galnet.legend') === '1' } catch {}
$('showLegend').onclick = () => {
  keyed = !keyed
  try { localStorage.setItem('galnet.legend', keyed ? '1' : '0') } catch {}
  drawLegend()
}
$('grow').onclick = () => {
  grown = !grown
  render()
}
function drawLegend() {
  $('legend').hidden = !keyed
  $('frame').classList.toggle('keyed', keyed)
  $('showLegend').setAttribute('aria-expanded', keyed)
  if (!keyed) return
  // The directory and the profiles have no circles, only colors.
  const {profile} = state, layer = overlaid() ? '' : state.layer, quiet = Object.values(owners).length < galaxy.items.length
  const circles = layer && !['reports', 'plans', 'relations', 'balance'].includes(layer) ? mapHint() : ''
  if (!changed('legend', [layer, profile, quiet, circles, secret])) return
  const icon = (...shapes) => draw('svg', {viewBox: '0 0 22 20', 'aria-hidden': 'true'}, ...shapes)
  const six = (attributes, r = 7) => draw('polygon', {points: flat(11, 10, r), fill: 'none', ...attributes})
  const dot = (r, attributes = {}) => draw('circle', {cx: 11, cy: 10, r, fill: '#fff', ...attributes})
  const ring = dash => six({stroke: '#f0a3dc', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-dasharray': dash}, 8.5)
  const land = six({fill: '#1a2532'})
  const rows = [[icon(six({fill: mix('#3c78e6', .85)})), 'Held by the faction with this color at the top'], [icon(land.cloneNode()), 'Unclaimed'],
    ...(quiet ? [[icon(six({fill: '#070b12', stroke: '#2b3a4e'})), 'No owner reading yet']] : []),
    ...(profile ? [[icon(six({fill: color(profile)})), 'Held by ' + fullName(profile)]] : []),
    ...(layer === 'reports' ? [[icon(land.cloneNode(), dot(2.6)), 'In the news on this list'], [icon(land.cloneNode(), dot(1.8, {'fill-opacity': .6})), 'Other reports in this period']] : []),
    ...(layer === 'plans' && !secret ? [[icon(ring('none'), six({stroke: '#fff'}, 6)), 'Under attack'], [icon(ring('5 3')), 'Invasion in preparation'], [icon(ring('.2 3.4')), 'Attackers withdrawing']] : []),
    ...(circles && !/hidden/.test(circles) ? [[icon(land.cloneNode(), dot(4.5, {fill: '#f6b85f'})), circles]] : []),
    ...(layer ? [[icon(six({stroke: '#fff', 'stroke-width': 1.8})), layer === 'reports' ? 'The open report, or the sector you picked' : 'The sector you picked']] : []),
    [icon(six({stroke: '#7be495', 'stroke-width': 1.8})), 'Where you are']]
  $('legend').replaceChildren(...rows.map(([mark, text]) => el('p', '', mark, el('span', '', text))))
}

const pointer = matchMedia('(hover:hover)')
const INTENT = {attacking: ' is attacking', preparing: ' prepares to attack', retreating: ' is withdrawing'}
function drawCard(spot) {
  const {card} = galaxy
  card.hidden = !spot || !pointer.matches
  if (card.hidden) return
  const [x, y, r, name] = spot, id = owners[name], text = reading(name)?.text
  const threats = secret || state.layer === 'plans' ? [] : plans().filter(p => p.sector === name).slice(0, 3)
  const story = state.layer === 'reports' && !overlaid() && data.news.find(item => sectorsOf(item).includes(name))
  card.replaceChildren(el('b', '', name), el('span', 'owner', id && id !== 'ownerless' ? hex(color(id)) : null, ownerName(name)),
    ...(text ? [el('span', '', text[0].toUpperCase() + text.slice(1))] : []),
    ...threats.map(p => el('span', '', fullName(p.faction) + INTENT[p.phase])),
    ...(galaxy.places[name] ? [el('span', '', reports(name) + ' in ' + span(state.hours))] : []),
    ...(story ? [el('span', 'story', clock(story.time) + ' · ' + story.title)] : []),
    ...(plain(data.sector) === name ? [el('span', 'you', 'You are here')] : []))
  // Stay inside the section, on the side with more room.
  const map = $('map').getBoundingClientRect(), frame = $('frame').getBoundingClientRect()
  const px = (x - VIEW.x) / unit, py = (y - VIEW.y) / unit, gap = r / unit + 8
  const [lowX, highX] = [frame.left - map.left + 4, frame.right - map.left - card.offsetWidth - 4]
  const [lowY, highY] = [frame.top - map.top + 4, frame.bottom - map.top - card.offsetHeight - 4]
  const beside = px + gap <= highX ? px + gap : px - gap - card.offsetWidth
  card.style.left = Math.max(lowX, Math.min(highX, beside)) + 'px'
  card.style.top = Math.max(lowY, Math.min(highY, py - card.offsetHeight / 2)) + 'px'
}

function drawHover() {
  const spot = hover && galaxy.byName.get(hover)
  galaxy.overlay.hover.replaceChildren(...(spot ? [draw('polygon', {points: flat(...spot), fill: '#fff', 'fill-opacity': .18, stroke: '#fff', 'stroke-width': Math.min(1, unit)})] : []))
  drawCard(spot)
  if (spot && !pointer.matches) {
    changed('readout', null)
    $('readout').replaceChildren(el('b', '', hover), ' ' + ownerName(hover) + ', ' + (reading(hover)?.text ?? reports(hover)))
    return
  }
  const text = mapHint()
  if (changed('readout', text)) {
    $('readout').title = text
    $('readout').replaceChildren(text)
  }
}
function mapHint() {
  if (data.waiting) return ''
  if (state.profile) return 'Bright sectors belong to ' + fullName(state.profile) + '. Select a sector to read its reports.'
  if (state.directory) return 'Select a sector to open the profile of its owner.'
  if (PAGES.includes(state.layer)) return pages?.hint() ?? ''
  if (state.layer === 'reports') return 'Select a sector to read its reports.'
  if (state.layer === 'relations') return tieFocus() ? 'Bright sectors belong to ' + fullName(tieFocus()) + '. Select another to see its relations.' : 'Select a sector to see the relations of its owner.'
  if (state.layer === 'losses') return !Object.keys(ledger?.map ?? {}).length ? 'No mapped losses in ' + span(state.hours) + '.'
    : 'Circle size shows ' + (state.metric === 'count' ? 'assets lost' : 'value lost') + '. Color shows who lost most. Select a sector to filter.'
  if (state.layer === 'plans') return secret ? 'Intelligence reports are hidden.' : !Object.keys(data.scores ?? {}).length && !data.stale ? 'No reading yet. Invasion plans need GalNet News 1.09.'
    : invasions?.hint() ?? 'Restart the GalNet News server to load invasions.'
  return risk?.hint() ?? 'Restart the GalNet News server to load trade risk.'
}
// Pages that show more than a player could learn by flying around.
const sensitive = () => overlaid() || ['plans', 'strength', 'wars', 'relations'].includes(state.layer) || chapterOf(state.layer) === 'Economy'
$('intel').onclick = () => {
  secret = !secret
  try { localStorage.setItem('galnet.hideIntel', secret ? '1' : '0') } catch {}
  if (secret && !data.waiting) for (const list of ['news', 'wire']) data[list] = withoutIntel(data[list])
  render()
  refresh()
}

function drawMap(news, lead, nearby) {
  newsView.classList.toggle('grown', grown)
  $('grow').textContent = grown ? 'Smaller map' : 'Bigger map'
  $('grow').setAttribute('aria-pressed', grown)
  if (!galaxy) return
  if (!news) ({news, lead, nearby} = current())
  const listed = new Set(nearby ? [] : news.flatMap(sectorsOf)), {layer} = state, over = overlaid()
  // Older servers do not count every report, so fall back to the ones on screen.
  galaxy.places = {}
  const places = secret ? data.publicPlaces : data.places
  for (const [name, n] of Object.entries(places ?? {})) galaxy.places[plain(name)] = n
  if (!places) for (const name of data.news.flatMap(sectorsOf)) galaxy.places[name] = (galaxy.places[name] ?? 0) + 1
  galaxy.peak = Math.max(1, ...Object.values(ledger?.map ?? {}).map(s => s[state.metric]))

  const paged = over || PAGES.includes(layer), onNews = layer === 'reports' && !over
  const land = over ? '' : layer === 'relations' ? tieFocus() ?? '' : PAGES.includes(layer) ? pages?.subject() ?? '' : ''
  const subject = state.profile || land || (over ? '' : state.channel)
  const spots = !onNews || state.mission ? [] : nearby ? [state.sector] : sectorsOf(lead).filter(name => galaxy.byName.has(name))
  const focus = over ? '' : onNews ? state.sector || (listing() || state.id !== null ? spots[0] : '') || '' : PAGES.includes(layer) ? pages?.focus() ?? ''
    : layer === 'plans' ? invasions?.focus() ?? '' : ['trade', 'empire'].includes(layer) ? risk?.focus() ?? '' : layer === 'losses' ? state.lossSector : ''
  const here = plain(data.sector), marksHere = onNews && !focus ? spots : []
  $('openMap').href = lastMapPath && lastContext === newsContext() ? lastMapPath
    : '/map' + (focus && galaxy.byName.has(focus) ? '#sector=' + encodeURIComponent(focus) : '')
  dockMap.href = $('openMap').href
  const phase = {prepare_for_invasion: 'preparing', beachhead: 'attacking', retreat: 'retreating'}[lead.facts?.phase]
  const marked = layer === 'plans' && !over ? secret ? [] : (invasions?.markers() ?? []).map(({faction, sector, phase}) => ({faction, sector, phase}))
    .sort((a, b) => Number(b.phase === 'attacking') - Number(a.phase === 'attacking'))
    : onNews && !secret && lead.tag === 'Intel' && phase ? [{faction: lead.facts.attacker, sector: plain(lead.location), phase}] : []
  if (!changed('map', [layer, over, listing(), grown, frame, state.hours, state.metric, marked, paged ? pages?.key() : onNews || layer === 'relations' ? 0
    : ['trade', 'empire'].includes(layer) ? risk?.key() : ledger?.map, secret, owners, galaxy.places, [...listed], spots, focus, here, subject, state.profile, keyed])) return
  aim(subjects(focus, spots, land))
  const plainMap = over || onNews || ['territory', 'relations', 'balance'].includes(layer), chosen = sectorFilter()
  for (const {name, shape, pin, node, r} of galaxy.items) {
    const id = owners[name]
    const free = id === 'ownerless'
    const read = reading(name)
    const strength = free ? 1 : subject && plainMap ? id === subject ? .9 : .15 : !plainMap ? .32 : Object.hasOwn(blocs, id ?? '') ? .5 : .4
    shape.setAttribute('fill', id ? mix(free ? '#1a2532' : color(id), strength) : '#070b12')
    shape.setAttribute('stroke', id ? 'none' : '#2b3a4e')
    const known = !!galaxy.places[name]
    // Compare circles by area, and keep the smallest visible.
    pin.setAttribute('r', !onNews ? read?.size ? Math.min(r * 1.15, 1.8 + 9 * Math.sqrt(read.size)).toFixed(1) : 0 : !known ? 0 : listed.has(name) ? 2.4 : 1.6)
    pin.setAttribute('fill', read ? read.tint ?? color(read.id) : '#fff')
    pin.setAttribute('stroke', read ? '#070b12' : 'none')
    pin.setAttribute('fill-opacity', read || listed.has(name) ? 1 : .6)
    node.className = known ? 'news-here' : ''
    node.tabIndex = (onNews ? known : !!read) ? 0 : -1
    node.setAttribute('aria-label', name + ', ' + (read?.text ? read.text + ', ' : '') + reports(name))
    node.setAttribute('aria-pressed', !!chosen && chosen === name)
  }
  galaxy.overlay.plans.replaceChildren(...planMarkers(marked))
  const outline = (name, stroke, wide, room = .4) => {
    const [x, y, r] = galaxy.byName.get(name)
    return draw('polygon', {points: flat(x, y, r + room), fill: 'none', stroke, 'stroke-width': Math.min(wide, wide * 1.6 * unit)})
  }
  const known = name => name && galaxy.byName.has(name)
  galaxy.overlay.you.replaceChildren(...(known(here) ? [outline(here, '#7be495', 1.8)] : []))
  galaxy.overlay.also.replaceChildren(...(focus || marksHere.length ? spots.filter(name => name !== focus).map(name => outline(name, '#fff', name === spots[0] ? 1.8 : 1)) : []))
  galaxy.overlay.lead.replaceChildren(...(known(focus) ? [outline(focus, '#fff', 2.2, 1)] : []))

  // The headline sector gets its name first. No name may cover a hexagon that matters itself.
  const main = focus || marksHere[0], names = [...(known(main) ? [main] : []), ...important(news, main, here, marked)], taken = []
  for (const [x, y, r] of names.map(name => galaxy.byName.get(name))) taken.push([x - r * .8, y - r * .8, x + r * .8, y + r * .8])
  const regions = plainMap && !(land || focus)
  for (const label of galaxy.labels) {
    const shown = regions && galaxy.items.some(({name, x, y}) => owners[name] === label.id && Math.hypot(x - label.x, y - label.y) < 60)
    label.node.setAttribute('opacity', !shown ? 0 : subject && subject !== label.id ? .35 : 1)
    const wide = label.node.textContent.length * labelSize() * .26
    if (shown) taken.push([label.x - wide, label.y - labelSize() * .8, label.x + wide, label.y + labelSize() * .2])
  }
  drawNames(names, taken, main, here)
  drawHover()
  drawLegend()
}

/* ---------- Relations ---------- */

const ORDER = ['argon', 'antigone', 'boron', 'teladi', 'paranid', 'split', 'holyorder', 'terran', 'xenon']
const STANCE = {
  W: {fill: '#b63542', stroke: '#df535c', ink: '#fff', mark: 'm-4 -4 8 8m0 -8 -8 8'},
  E: {fill: '#49232e', stroke: '#843740', ink: '#ffadb1', mark: 'm-4 0h8'},
  A: {fill: '#90e3b6', stroke: '#acecc5', ink: '#0b2e21', mark: 'm-4.5 0h9m-4.5 -4.5v9'},
  N: {fill: '#101a27', stroke: '#2b3c50', ink: '#b6c7d8', mark: ''}
}
function cell(x, y, r, kind) {
  const s = STANCE[kind]
  return draw('g', {}, draw('polygon', {points: pointed(x, y, r), fill: s.fill, stroke: s.stroke}),
    draw('path', {d: 'M' + x + ' ' + y + s.mark, stroke: s.ink, 'stroke-width': 1.9, 'stroke-linecap': 'round', fill: 'none'}))
}
let roof = null, hoveredPair = null, pinnedPair = null
// Null follows the channel, and an empty choice shows the whole triangle.
const tieFocus = () => { const id = state.tie ?? state.channel; return ORDER.includes(id) ? id : null }
function intentions(id) {
  if (!id) return []
  const all = planning(id), few = list => list.slice(0, 2).join(', ') + (list.length > 2 ? ' and ' + (list.length - 2) + ' more' : '')
  const own = phase => all.filter(p => p.faction === id && p.phase === phase).map(p => p.sector)
  const against = phase => all.filter(p => p.faction !== id && p.phase === phase)
  return [...against('attacking').map(p => [p.faction, fullName(p.faction) + ' is invading ' + p.sector]),
    ...[['attacking', 'Invading '], ['retreating', 'Retreating from '], ['preparing', 'Preparing to invade ']]
      .filter(([phase]) => own(phase).length).map(([phase, text]) => [id, text + few(own(phase))]),
    ...(against('preparing').length ? [[against('preparing')[0].faction, 'Under threat: ' + few([...new Set(against('preparing').map(p => p.sector))])]] : [])].slice(0, 2)
}
function selectTie(id) {
  hoveredPair = pinnedPair = null
  state.tie = tieFocus() === id ? '' : id
  render()
}

function pairCell(a, b, i, j, kind) {
  const x = 14 + (i + j) * 14, y = roof.height - 12 - (j - i - 1) * 24.25
  const node = cell(x, y, 14.85, kind), key = a + '-' + b
  const [face, mark] = node.children
  const label = draw('text', {x, y: y + 3.55, 'text-anchor': 'middle', fill: STANCE[kind].ink})
  node.append(label)
  node.setAttribute('role', 'button')
  node.setAttribute('tabindex', roof.cells.length ? -1 : 0)
  node.setAttribute('aria-label', [shortName(a), shortName(b), relations[kind]].join(', '))
  const light = next => { hoveredPair = next; drawTie() }
  node.onpointerenter = event => { if (event.pointerType !== 'touch') light(key) }
  node.onpointerleave = node.onblur = () => { if (hoveredPair === key) light(null) }
  node.onfocus = () => { if (node.matches(':focus-visible')) light(key) }
  node.onclick = () => {
    pinnedPair = pinnedPair === key ? null : key
    light(null)
  }
  node.onkeydown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      node.onclick()
      return
    }
    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key]
    if (!step) return
    event.preventDefault()
    pinnedPair = null
    const cells = roof.cells
    const next = cells[(cells.findIndex(c => c.key === key) + step + cells.length) % cells.length].node
    node.setAttribute('tabindex', -1)
    next.setAttribute('tabindex', 0)
    next.focus()
  }
  return {a, b, i, j, x, y, kind, key, node, face, mark, label}
}

$('roof').onkeydown = event => {
  if (event.key === 'Escape') {
    hoveredPair = pinnedPair = null
    drawTie()
  }
}

function drawRelations() {
  if (data.waiting) {
    if (changed('tieWaiting', data.waiting)) $('tieSummary').replaceChildren(el('h2', '', 'Relations'), el('p', '', waitingFor(data).line))
    return
  }
  if (changed('relationContext', [data.run, state.channel, state.tie])) hoveredPair = pinnedPair = null
  const rows = data.factions
  if (changed('roof', rows.map(r => [r.id, r.relations]))) {
    changed('relationHighlight', null)
    const ids = ORDER.filter(id => rows.some(r => r.id === id))
    const height = (ids.length - 1) * 24.25 + 8
    roof = {cells: [], names: [], height, guides: draw('g', {'pointer-events': 'none', 'aria-hidden': 'true'})}
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b, k) => {
      roof.cells.push(pairCell(a, b, i, i + k + 1, stance(rows, a, b)))
    }))
    for (const id of ids) {
      const node = button('', () => selectTie(id), el('b', '', blocs[id][0]), el('span', '', shortName(id)))
      node.style.setProperty('--faction', color(id))
      node.title = 'Relations of ' + fullName(id)
      node.setAttribute('aria-label', node.title)
      node.dataset.key = 'tie/' + id
      roof.names.push({id, node})
    }
    $('roof').replaceChildren(draw('svg', {viewBox: '0 0 ' + ids.length * 28 + ' ' + height, role: 'group',
      'aria-label': 'Faction relationships. Use arrow keys to explore, Enter to pin and Escape to clear.'},
      ...roof.cells.map(c => c.node), roof.guides), el('div', 'names', ...roof.names.map(n => n.node)))
    const count = kind => roof.cells.filter(c => c.kind === kind).length
    $('tieSummary').replaceChildren(...list(ids.length ? [el('h2', '', count('W') + (count('W') === 1 ? ' hostile pair' : ' hostile pairs')),
      el('p', '', 'Each cell is where two factions meet. Point at one to read it, or select a faction to see only its own.'),
      about('ties', 'Relations come from the running game. They cover ' + rows.length + ' major factions.', 'Two factions can see each other differently. A cell then shows the worse of the two views.')]
      : [el('h2', '', 'Relations'), el('p', '', 'Waiting for faction readings…')]))
    $('roofKey').replaceChildren(...Object.keys(relations).map(kind => el('span', '', draw('svg', {viewBox: '-10 -11 20 22', 'aria-hidden': 'true'}, cell(0, 0, 10, kind)), relations[kind])))
  }
  drawTie()
}

const cost = side => side.credits ? (side.unpriced ? '≥ ' : '') + compact(side.credits).replace(' Cr', '') : side.ships || side.stations ? 'Unpriced' : '0'
// Hovering lights a pair. The lists beside the triangle only change with a choice.
function drawTie() {
  const id = tieFocus(), active = roof.cells.find(c => c.key === (pinnedPair ?? hoveredPair)), pinned = roof.cells.find(c => c.key === pinnedPair)
  const score = active && data.scores?.[active.a]?.[active.b], pair = active && [active.a, active.b]
  if (changed('relationHighlight', [id, active?.key, pinnedPair, score])) {
    const focused = !pair && roof.names.some(n => n.id === id)
    for (const c of roof.cells) {
      const other = c.a === id ? c.b : c.b === id ? c.a : null
      const code = focused && other ? blocs[other][0] : ''
      c.node.setAttribute('opacity', pair ? c === active ? 1 : .27 : focused && !other ? .19 : 1)
      c.node.setAttribute('aria-pressed', c.key === pinnedPair)
      c.face.setAttribute('stroke', c === active ? '#f1f6ff' : STANCE[c.kind].stroke)
      c.face.setAttribute('stroke-width', c === active ? 1.6 : 1)
      c.mark.setAttribute('display', code ? 'none' : 'inline')
      if (c.label.textContent !== code) c.label.textContent = code
    }
    roof.guides.replaceChildren()
    if (active) for (const index of [active.i, active.j]) {
      // Start just outside the selected hexagon and finish at the label's color bar.
      const line = {x1: active.x, y1: active.y, x2: 14 + index * 28, y2: roof.height + 8, 'stroke-dasharray': '0 15 500'}
      roof.guides.append(draw('line', {...line, stroke: '#070b12', 'stroke-width': 4}),
        draw('line', {...line, stroke: color(roof.names[index].id), 'stroke-width': 1.7}))
    }
    for (const {id: own, node} of roof.names) {
      node.setAttribute('aria-pressed', id === own)
      node.className = pair ? pair.includes(own) ? 'lit' : 'dim' : focused ? id === own ? 'lit' : 'quiet' : ''
    }
    if (pair) {
      const [a, b] = pair, view = (a, b) => relations[data.factions.find(r => r.id === a).relations[b]].toLowerCase()
      $('tieTop').replaceChildren(el('h1', 'pair', who(a, shortName(a)), muted('and'), who(b, shortName(b))),
        el('p', 'text', (view(a, b) === view(b, a) ? view(a, b)[0].toUpperCase() + view(a, b).slice(1) + '.' : shortName(a) + ' to ' + shortName(b) + ': ' + view(a, b) + '. In return: ' + view(b, a) + '.') +
          (Number.isInteger(score) ? ' Relation ' + score + '.' : '')))
    } else $('tieTop').replaceChildren(...list([id && el('p', 'kicker', who(id)), el('h1', '', id ? 'Where it stands' : 'Who stands with whom'),
      el('p', 'text', id ? 'Its relations with the other major factions.' : 'Select a faction or a cell for details.')]))
  }
  const summary = relationSummary(data.factions, id), view = footing(data.war, id), goals = intentions(id)
  const between = pinned && footing(data.war, pinned.a).rows.find(r => r.them === pinned.b)
  if (!changed('tie', [id, pinnedPair, summary, view, goals, state.hours, data.war === undefined])) return
  const front = ({us, them, lost, won, sectors}, peak, named) => {
    const name = button('who', () => selectTie(named ? them : us), ...(named ? [] : [hex(color(us)), el('span', '', shortName(us)), muted('v')]), hex(color(them)), el('span', '', shortName(them)))
    name.dataset.key = 'front/' + us + them
    const line = twin(name, peak, [lost.credits, color(us), cost(lost)], [won.credits, color(them), cost(won)])
    line.title = [shortName(us) + ' lost ' + toll(lost), shortName(them) + ' lost ' + toll(won), sectors.length ? 'Heaviest losses: ' + sectors.join(', ') : ''].filter(Boolean).join('\n')
    return line
  }
  const rest = view.rows.length - 7, kept = $('tieRest').scrollTop
  $('tieRest').replaceChildren(...list([
    pinned && section('Between them', between ? rows(front(between, Math.max(1, between.lost.credits, between.won.credits), false)) : el('p', 'text', 'No confirmed losses against each other in ' + span(state.hours) + '.'),
      between ? links(link('Open this war', () => openWar(between), 'war')) : null),
    !pinned && section(id ? 'Its relations' : 'All relations', el('dl', 'stances', ...summary.flatMap(({state: kind, text}) => [
      el('dt', '', draw('svg', {viewBox: '-10 -11 20 22', 'aria-hidden': 'true'}, cell(0, 0, 10, kind)), relations[kind]), el('dd', '', text)]))),
    goals.length ? section('What it plans', ...goals.map(([faction, text]) => el('p', 'goal', hex(color(faction)), text))) : null,
    data.war === undefined ? el('p', 'text', 'Restart the GalNet News server to load the war record.')
      : section([id ? 'Its wars' : 'The biggest wars', el('small', '', id ? 'Its losses and theirs, Cr' : 'Losses of both sides, Cr')],
        view.rows.length ? rows(view.rows.slice(0, 7).map(row => front(row, view.peak, !!id))) : null,
        rest > 0 ? el('p', 'fine', rest + (rest === 1 ? ' smaller war.' : ' smaller wars.')) : null,
        el('p', 'text', id ? footingSummary(view, state.hours, data.time) : view.rows.length ? null : 'No confirmed losses between factions in ' + span(state.hours) + '.')),
    links(link('Compare them under Wars', () => openPage('wars', id ?? ''), 'wars'), id && link('Faction profile', () => openProfile(id), 'profile/' + id))]))
  $('tieRest').scrollTop = kept
}
const openWar = ({us, them}) => visit({layer: 'wars', pageSector: '', channel: '', picks: {...state.picks, wars: [us, them].sort().join('+')}})

/* ---------- Your situation and the latest reports ---------- */

function drawYou() {
  if (data.waiting) return void (changed('you', 'waiting') && $('you').replaceChildren(el('h2', '', 'You')))
  const mission = data.missions.find(m => m.tag.startsWith('Active'))
  // Reports about your property come first. They are the reason to look here.
  const near = [...data.news, ...(data.wire ?? [])].filter((item, i, all) => item.stake && all.findIndex(o => o.id === item.id) === i).slice(0, 3)
  if (!changed('you', [mission, near, data.sector, data.ship, data.offers, data.watching, data.missedIncidents, data.lan])) return
  const alert = item => {
    const node = button('alert', () => openAt(sectorsOf(item).find(name => galaxy?.byName.has(name)), item.id), el('b', '', item.title), el('span', '', item.stake + ' · ' + clock(item.time)))
    node.dataset.key = 'alert/' + item.id
    return node
  }
  const focused = $('you').contains(document.activeElement) && document.activeElement.dataset.key
  $('you').replaceChildren(...list([el('h2', '', 'You'), el('p', 'here', [data.sector, data.ship && 'aboard ' + data.ship].filter(Boolean).join(', ')),
    near.length ? el('div', 'alerts', ...near.map(alert)) : null,
    mission && el('div', 'mission', el('b', '', mission.title), el('span', '', mission.body), mission.reward ? el('span', 'muted', 'Reward: ' + mission.reward) : null,
      links(link('Read the briefing', () => { state.mission = true; render() }, 'mission'))),
    !near.length && !mission ? el('p', 'text', 'No report touches your property right now.') : null,
    el('p', 'fine', [data.offers + (data.offers === 1 ? ' offer' : ' offers') + ' on the mission board', !data.watching && 'Waiting for combat and economy reports',
      data.missedIncidents && data.missedIncidents + ' observations missed'].filter(Boolean).join('. ') + '.'),
    // Phones already have the address.
    data.lan && ['localhost', '127.0.0.1'].includes(location.hostname) ? el('p', 'fine', 'On your phone: ' + data.lan) : null]))
  if (focused) [...$('you').querySelectorAll('[data-key]')].find(node => node.dataset.key === focused)?.focus({preventScroll: true})
}

function drawLatest(news, shown) {
  if (data.waiting) return void (changed('latest', 'waiting') && $('latest').replaceChildren(el('h2', '', 'Latest')))
  const above = new Set([shown.id, ...news.filter(item => item.id !== shown.id).slice(0, 3).map(item => item.id)])
  const items = [...news, ...(data.wire ?? []).filter(item => !state.channel || item.channels.includes(state.channel))]
    .filter((item, i, all) => !above.has(item.id) && all.findIndex(o => o.id === item.id) === i).sort((a, b) => b.time - a.time).slice(0, 14)
  if (!changed('latest', items.map(item => [item.id, item.title, item.time]))) return
  const focused = $('latest').contains(document.activeElement) && document.activeElement.dataset.key
  $('latest').replaceChildren(el('h2', '', 'Latest'), items.length ? el('div', 'wire', ...items.map(item => {
    const node = button('', () => openAt(sectorsOf(item).find(name => galaxy?.byName.has(name)), item.id), el('time', '', clock(item.time)), el('span', '', item.title))
    node.dataset.key = 'wire/' + item.id
    return node
  })) : el('p', 'text', 'No other reports.'))
  if (focused) [...$('latest').querySelectorAll('[data-key]')].find(node => node.dataset.key === focused)?.focus({preventScroll: true})
}

/* ---------- Live data ---------- */

function status(text) {
  $('source').textContent = text
  $('source').className = text.toLowerCase()
  $('source').title = text === 'Live' ? performanceNote(data.performance, data.collection) : ''
}
let pollTimer, request = 0
const opened = Date.now()
function refresh() {
  clearTimeout(pollTimer)
  poll()
}
async function poll() {
  if (newsView.hidden) return
  const mine = ++request
  // This page came from the companion, so a refused request means that it has stopped.
  let reason = 'offline'
  try {
    // A sector needs every report, not only the front page.
    const query = state.sector ? '&view=all&channel=' : '&view=' + state.view + '&channel=' + state.channel
    const panel = state.profile ? '&page=profile&faction=' + encodeURIComponent(state.profile) : state.directory ? '&page=factions' : PAGES.includes(state.layer) ? '&page=' + state.layer
      : {losses: '&losses=1', trade: '&risk=1', empire: '&risk=1', plans: '&invasions=1'}[state.layer] ?? ''
    const response = await fetch('/snapshot?hours=' + state.hours + query + panel, {signal: AbortSignal.timeout(5000)})
    reason = 'loading'
    const frame = await response.json()
    if (request !== mine) return
    if (frame?.waiting) reason = frame.waiting
    if (!validFrame(frame)) throw Error('No fresh snapshot')
    if (!data.waiting && data.run !== frame.run) {
      lastMapPath = restore = null
      Object.assign(state, {sector: '', lossSector: '', riskSector: '', planSector: '', pageSector: '', picks: {}, trail: [], id: null, mission: false})
    }
    data = edition(frame)
    if (secret) for (const list of ['news', 'wire']) data[list] = withoutIntel(data[list])
    // Follow the selected dispatch into its parent report when coverage expands.
    if (state.id != null) {
      const parent = data.news.find(n => n.dispatches?.some(d => d.id === state.id))
      if (parent) {
        opening = state.id
        state.id = parent.id
        if (state.sector && !sectorsOf(parent).includes(state.sector)) state.sector = ''
      }
    }
    if (state.channel && !data.factions.some(f => f.id === state.channel)) state.channel = ''
    render()
    status(frame.stale ? 'Stale' : 'Live')
  } catch (error) {
    if (request !== mine) return
    if (error instanceof TypeError && error.stack?.includes('render')) console.error(error)
    if (error.name === 'TimeoutError') reason = 'loading'
    if (reason === 'loading' && Date.now() - opened > 20000) reason = 'slow'
    data = data.waiting ? waiting(reason) : {...data, stale: true}
    status(data.waiting ? waitingFor(data).status : 'Stale')
    render()
  } finally { if (request === mine) pollTimer = setTimeout(poll, document.hidden ? 30000 : 2000) }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh()
})

const shared = {$, el, draw, button, hex, mix, changed, state, render, storyRow, openAt, openProfile, write, narrow, ...tools}
try {
  const {riskPanel} = await import('./risk.mjs')
  risk = riskPanel({...shared, pickSector: name => readSector(name)})
} catch (error) { console.error(error) }
try {
  const {invasionPanel} = await import('./invasions.mjs')
  invasions = invasionPanel({...shared, faction: () => state.channel || null, hidden: () => secret})
} catch (error) { console.error(error) }
// Every way out of a profile leaves a way back to it.
const readSector = name => visit({layer: 'reports', sector: name, channel: '', id: null})
function visitOwner(name) {
  if (owners[name] && owners[name] !== 'ownerless') openProfile(owners[name])
  else readSector(name)
}
// Opens a page for one faction. Smaller ones have no channel, so only some pages can show them alone.
function openPage(layer, id, ware = '') {
  const major = data.factions.some(f => f.id === id), views = {economies: 'factories', supply: ware ? 'stations' : 'wares', strength: 'fleets', territory: 'changes'}
  visit({layer, id: null, channel: major ? id : '', tie: null, ...(layer === 'reports' ? {view: 'all', sector: ''} : {[PANELS[layer] ?? 'pageSector']: ''}),
    picks: {...state.picks, wars: undefined, plans: undefined, wares: undefined, stations: undefined, [layer]: id || undefined, factories: id || undefined},
    ...(views[layer] ? {views: {...state.views, [layer]: views[layer]}} : {}), ...(layer === 'plans' ? {planView: 'operations'} : {}),
    ...(layer === 'supply' ? {trade: {...NO_TRADE, ware, owner: major ? '' : id}} : {})})
}
try {
  const {pagesPanel} = await import('./pages.mjs')
  pages = pagesPanel({...shared, intentions, hidden: () => secret, holder: name => owners[name], pickSector: readSector, pickOperator, operator, openPage,
    openWar: key => visit({layer: 'wars', pageSector: '', picks: {...state.picks, wars: key},
      // An explicit profile link takes priority over an unrelated channel inherited from another page.
      channel: key.split('+').includes(state.channel) ? state.channel : ''}),
    openStations: sector => visit({layer: 'supply', pageSector: sector, channel: '', trade: NO_TRADE, views: {...state.views, supply: 'stations'}, picks: {...state.picks, stations: undefined}})})
} catch (error) { console.error(error) }
try {
  buildMap(await import('./galaxy.mjs'))
} catch (error) {
  console.error(error)
  $('map').append(el('p', 'notice', 'Restart the GalNet News server to load the galaxy map.'))
}
// Keep real links for bookmarks and modified clicks. Ordinary clicks switch
// views without leaving this document, including when it started at /map.
let navigation = 0
async function route(initial = false) {
  const turn = ++navigation
  const target = new URLSearchParams(location.hash.slice(1))
  const sector = plain(target.get('sector')), faction = target.get('faction'), story = Number(target.get('story')), chapter = target.get('section')
  if (location.pathname === '/map') {
    const resume = lastMapPath === location.pathname + location.hash
    try {
      const map = await loadMap()
      if (turn !== navigation) return
      if (!newsView.hidden) newsScroll = window.scrollY
      clearTimeout(pollTimer)
      request++
      newsView.hidden = true
      mapView.hidden = false
      $('openMap').removeAttribute('title')
      document.title = 'GalNet News · Galaxy map'
      // The section that was open returns as it was left. The others start at their latest page.
      for (const node of mapRoot.querySelectorAll('nav [data-name]')) node.href = node.dataset.name === chapterOf(state.layer) ? '/' : '/#section=' + encodeURIComponent(node.dataset.name)
      map.showMap(resume ? null : sector, state.hours)
      if (!initial) [...mapRoot.querySelectorAll('nav [aria-current]')].find(node => node.getClientRects().length)?.focus({preventScroll: true})
      return
    } catch (error) {
      if (turn !== navigation) return
      console.error(error)
      history.replaceState(null, '', '/')
      $('openMap').title = 'Map unavailable. Click to retry.'
    }
  }
  const returning = !mapView.hidden
  if (returning) lastMapPath = fullMap.hideMap()
  mapView.hidden = true
  newsView.hidden = false
  document.title = 'GalNet News · X4: Foundations'
  const fresh = {profile: null, directory: false, trail: []}
  if (/^[a-z_]{1,40}$/.test(faction ?? '')) {
    history.replaceState(null, '', '/')
    Object.assign(state, fresh)
    openProfile(faction)
    window.scrollTo(0, 0)
  } else if (galaxy?.byName.has(sector)) {
    history.replaceState(null, '', '/')
    Object.assign(state, fresh, {layer: 'reports'})
    if (story) opening = story
    pickSector(sector, story || null)
    window.scrollTo(0, 0)
  } else if (Object.hasOwn(CHAPTERS, chapter ?? '')) {
    history.replaceState(null, '', '/')
    selectLayer(lastPage[chapter])
    refresh()
    window.scrollTo(0, 0)
  } else {
    if (returning) window.scrollTo(0, newsScroll)
    refresh()
  }
  if (returning) {
    lastContext = newsContext()
    if (lastMapPath) $('openMap').href = dockMap.href = lastMapPath
    if (!chapter) $('openMap').focus({preventScroll: true})
  }
}
function switchView(event) {
  if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const link = event.target.closest('a[href]')
  if (!link || link.origin !== location.origin || link.pathname === '/fleet') return
  event.preventDefault()
  history.pushState(null, '', link.href)
  route()
}
$('openMap').addEventListener('click', switchView)
dockMap.addEventListener('click', switchView)
mapRoot.addEventListener('click', switchView)
addEventListener('popstate', () => route())
status(waitingFor(data).status)
render()
route(true)
