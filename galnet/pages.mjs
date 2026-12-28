// Combat and Economy pages built on strategy.py.
import {blocs, clock, code, color, compact, fullName, plain, shortName, span, toll, waitingFor} from './feed.mjs'
import {times} from './risk.mjs'
import {FOES, profile} from './profile.mjs'
import {history, spark} from './trend.mjs'
import {profitPage} from './earnings.mjs'
import {balances, balanceScope, breakdown, demand, factoryRanks, industryPage, makers, wareLabel} from './industry.mjs'

export const count = (n, one, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
const sum = values => values.reduce((a, b) => a + b, 0)
const together = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
// The short names of minor factions only work before a noun.
export const title = id => Object.hasOwn(blocs, id) ? shortName(id) : fullName(id)
const SIZES = ['S', 'M', 'L', 'XL']
export const ships = power => power?.combat ? sum(power.combat) : null
export const sizes = list => list.map((n, i) => n && n.toLocaleString('en-US') + ' ' + SIZES[i]).filter(Boolean).reverse().join(' · ')

// With intelligence hidden, tell no more than a passing pilot could guess.
function roughCount(n) {
  if (n < 10) return n ? 1 : 0
  const step = 10 ** (String(n).length - 1)
  return Math.round(n / step) * step
}
export const rough = n => !n ? 'none seen' : n < 10 ? 'a few' : 'about ' + roughCount(n).toLocaleString('en-US')

// Two surveys never agree exactly, because ships move while they run. Report only a clear difference.
export function change(power, compared) {
  const now = ships(power)
  if (now == null || power.earlier == null || compared == null) return ''
  const gap = now - power.earlier
  if (Math.abs(gap) <= Math.max(5, .03 * power.earlier)) return ''
  return 'About ' + Math.abs(gap).toLocaleString('en-US') + (gap > 0 ? ' more than at ' : ' fewer than at ') + clock(compared)
}

// How much of a faction's combat losses its shipyard deliveries made up for, by value.
// Some factions have no shipyard: their ships simply appear, so nothing can be measured.
export function replacement(power, since) {
  if (since == null) return {text: 'Not measured yet'}
  if (!power?.supplied) return {text: 'No shipyard deliveries on record'}
  const [gained, lost, unpriced] = power.replaced ?? [0, 0, 0]
  if (power.unpricedDeliveries || (unpriced && !lost)) return {text: 'Incomplete valuations'}
  if (!lost && power.lost?.combat) return {text: 'All losses predate the measured period'}
  if (!lost) return {text: gained ? 'No combat ships lost' : 'No combat ships lost or delivered'}
  const rate = gained / lost
  // An upper bound can be displayed, but cannot establish an advantage.
  if (unpriced) return {text: 'up to ' + Math.ceil(gained * 100 / lost).toLocaleString('en-US') + '%'}
  return {rate, text: rate > 10 ? 'over 1,000%' : Math.round(rate * 100) + '%'}
}

// The bar ends at 150%, so a surplus stays visible beyond the mark at 100%.
export const GOAL = 1.5
export const recovery = rate => rate == null ? [] : [[Math.min(rate, 1) / GOAL, false], [Math.max(0, Math.min(rate, GOAL) - 1) / GOAL, true]]

// The faction you follow first, otherwise the side that is ahead on more measures. Losses decide a tie.
export function inOrder(war, rows, id) {
  const leads = side => rows.filter(r => r.ahead === side).length, {sides} = war
  return Object.keys(sides).sort((a, b) => id in sides ? (b === id) - (a === id)
    : leads(b) - leads(a) || (sides[a].combatCredits ?? 0) - (sides[b].combatCredits ?? 0) || sides[a].credits - sides[b].credits)
}
export const combatLosses = lost => count(lost.combat, 'combat ship') + (lost.combatCredits
  ? ' worth ' + (lost.combatUnpriced ? 'at least ' : '') + compact(lost.combatCredits) : ' of unknown value')

// Every measure stands on its own. Losses alone cannot show who is winning.
export function measures({sides}, powers, {since, secret}) {
  const [a, b] = Object.keys(sides), [x, y] = [sides[a], sides[b]]
  const missing = side => (side.combatUnpriced ?? side.unpriced) || (side.combat && !side.combatCredits)
  const value = side => side.combatCredits ? (missing(side) ? '≥ ' : '') + compact(side.combatCredits) : side.combat ? 'Unpriced' : 'None'
  const rows = [
    {label: 'Sectors taken from the other', short: 'territory', sizes: [x.taken, y.taken], more: true},
    {label: 'Stations lost', short: 'stations', sizes: [x.stations, y.stations]},
    {label: 'Capital warships lost', short: 'capital ships', sizes: [x.capitals, y.capitals]},
    {label: 'Combat ships lost', short: 'combat losses', sizes: [x, y].map(s => missing(s) ? null : s.combatCredits),
      text: [value(x), value(y)], margin: 1.25}
  ]
  if (!secret) {
    const [p, q] = [replacement(powers[a], since), replacement(powers[b], since)]
    rows.push({label: 'Combat losses replaced, in all wars', short: 'replacements', sizes: [p.rate ?? null, q.rate ?? null],
      text: [p.text, q.text], more: true, margin: 1.25})
  }
  return rows.map(({label, short, sizes: [m, n], text, more, margin = 1}) => {
    const apart = m != null && n != null && m !== n && Math.max(m, n) >= Math.min(m, n) * margin
    return {label, short, text: text ?? [m, n].map(v => v ? String(v) : 'None'), ahead: !apart ? null : (m > n) === !!more ? a : b}
  })
}
export function standing(war, rows) {
  const [a, b] = Object.keys(war.sides)
  const leads = id => rows.filter(r => r.ahead === id).map(r => r.short)
  const [mine, theirs] = [leads(a), leads(b)]
  if (!mine.length && !theirs.length) return 'Nothing separates them yet'
  if (mine.length && theirs.length) {
    return [[a, mine], [b, theirs]].sort((x, y) => y[1].length - x[1].length)
      .map(([id, list]) => title(id) + ' ahead on ' + together(list)).join('. ')
  }
  const [id, list] = mine.length ? [a, mine] : [b, theirs]
  return title(id) + ' ahead on ' + together(list)
}
export const warKey = war => Object.keys(war.sides).sort().join('+')

// A missing rating is a gap in the data. It never means that a sector is safe.
export function danger(need, rated) {
  if (need.risk) return times(need.risk) + ' the average risk'
  return (rated ? 'Insufficient risk data' : 'Risk not measured yet') +
    (need.lost ? ' · ' + count(need.lost, 'civilian ship') + ' lost here' : '')
}
// The same in a table, where the column already says what it is.
export const hazard = need => need.risk ? times(need.risk) : 'Not rated'
// Names come in the language of the game. Accents, spaces and signs should not matter.
const folded = text => text.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const TESTS = {
  owner: (n, id) => n.owner === id,
  sector: (n, name) => plain(n.sector) === name,
  ware: (n, id) => n.id === id,
  search: (n, text) => folded(n.ware).includes(folded(text)),
  credits: (n, least) => n.credits >= least,
  units: (n, least) => n.units >= least,
  // Unrated destinations stay in the list, marked. Missing data is no reason to call a place dangerous.
  calm: n => !(n.risk > 1)
}
// An empty filter lets everything through.
const passes = (n, filters, skip) => Object.entries(filters).every(([key, value]) => !value || key === skip || TESTS[key](n, value))
export function opportunities(strategy, filters) {
  const open = strategy.needs.filter(n => strategy.foes[n.owner] !== 'all' && n.owner !== 'player')
  const rows = open.filter(n => passes(n, filters))
  // How many each choice in a menu would leave, with the other filters as they are.
  const tally = (key, of) => {
    const found = {}
    for (const n of open) if (passes(n, filters, key)) found[of(n)] = (found[of(n)] ?? 0) + 1
    return found
  }
  const wares = new Map()
  for (const n of rows) {
    const w = wares.get(n.id) ?? wares.set(n.id, {id: n.id, name: n.ware, credits: 0, units: 0, stations: 0, sectors: new Map()}).get(n.id)
    w.credits += n.credits
    w.units += n.units
    w.stations++
    w.sectors.set(plain(n.sector), (w.sectors.get(plain(n.sector)) ?? 0) + n.credits)
  }
  return {rows, total: open.length, rated: open.some(n => n.risk), owners: tally('owner', n => n.owner), sectors: tally('sector', n => plain(n.sector)),
    hostile: strategy.needs.filter(n => strategy.foes[n.owner] === 'all' && passes(n, filters)).length,
    wares: [...wares.values()].sort((a, b) => b.credits - a.credits || a.name.localeCompare(b.name))}
}

// What each sector saw, over every war given. One sector can hold several pairs of opponents.
export function battlefields(wars) {
  const places = new Map()
  for (const war of wars) {
    const sides = Object.keys(war.sides)
    for (const name of war.sectors) {
      // What one side lost is what the other destroyed.
      const lost = war.losses?.[name] ?? [0, 0], credits = sum(lost)
      const place = places.get(plain(name)) ?? places.set(plain(name), {credits: 0, by: {}, wars: []}).get(plain(name))
      place.credits += credits
      sides.forEach((id, i) => { place.by[id] = (place.by[id] ?? 0) + lost[1 - i] })
      place.wars.push({sides, credits})
    }
  }
  for (const place of places.values()) place.wars.sort((a, b) => b.credits - a.credits)
  return places
}

// Everyone the game or the records name. The rest are labels for ships without a faction.
const NOBODY = ['ownerless', 'civilian', 'criminal', 'smuggler', 'outlaw', 'visitor']
export function directory({powers, factions, owners, organization}, query = '') {
  const wanted = folded(query)
  const names = id => [fullName(id), shortName(id), code(id), id, id === 'player' ? organization ?? '' : ''].map(folded)
  const found = [...new Set([...factions.map(f => f.id), ...Object.keys(powers), ...Object.values(owners)])]
    .filter(id => !NOBODY.includes(id) && names(id).some(name => name.includes(wanted)))
  const exact = id => !!wanted && folded(code(id)) === wanted, held = id => powers[id]?.sectors ?? 0
  const major = id => factions.some(f => f.id === id)
  found.sort((a, b) => exact(b) - exact(a) || held(b) - held(a) || fullName(a).localeCompare(fullName(b)))
  return {major: found.filter(major), other: found.filter(id => !major(id))}
}

const RANKS = {short: ['Shortages', p => p.short.credits], traders: ['Trade fleet', p => p.traders ?? 0],
  built: ['Ships built', p => p.built.credits]}
export function economies(powers, rank, secret = false) {
  const worth = RANKS[secret ? 'short' : rank][1]
  return Object.entries(powers).filter(([, p]) => p.short.stations || p.traders >= 10 || (!secret && p.built.ships))
    .sort(([a, p], [b, q]) => worth(q) - worth(p) || q.short.credits - p.short.credits || a.localeCompare(b))
}

const VIEWS = {strength: {fleets: 'Fleets', replacement: 'Replacement'}, territory: {changes: 'Changes', held: 'Sectors held'},
  supply: {wares: 'By ware', stations: 'By station', factions: 'By faction'}, economies: {factories: 'Factory lines', resources: 'Raw materials'}}
const SHOWN = {wars: 15, supply: 60, sectors: 8}
const units = n => n.toLocaleString('en-US') + ' units'
const short = n => compact(n).replace(' Cr', '')
// Trade balances can be much smaller than either side. Keep the extra precision
// here and calculate the difference before formatting any of the three amounts.
const tradeAmount = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1}).format
const tradeCredits = value => tradeAmount(value) + ' Cr'
const GAP = '#ffca65'
// The first choice of each menu is no limit at all.
const LEAST = {credits: [5e5, 1e6, 2e6, 5e6, 1e7, 5e7], units: [1e3, 5e3, 1e4, 2e4, 5e4]}
const SEARCH = {supply: 'Search wares', factions: 'Name or code'}

export function pagesPanel(tools) {
  const {$, el, button, hex, mix, changed, state, render, openProfile, openPage, hidden, holder, write, narrow,
    picked, pick, who, bar, meter, duel, link, links, section, gauge, rows, halves, twin, facts, versus} = tools
  // What the map shows: circles by sector, the faction it belongs to and the sector to point at.
  let marks = new Map(), hint = '', place = null, subject = '', focus = ''
  // A filter outlives the last shortage of its ware.
  const wareNames = {}
  const muted = text => el('span', 'muted', text)
  const option = ([value, label]) => {
    const node = el('option', '', label)
    node.value = value
    return node
  }
  $('pageRank').append(...Object.entries(RANKS).map(([value, [label]]) => option([value, label])))
  $('pageRank').onchange = () => { state.pageRank = $('pageRank').value; render() }
  $('factoryRank').append(...Object.entries(factoryRanks).map(option))
  $('factoryRank').onchange = () => {
    state.factoryRank = $('factoryRank').value
    $('pageList').scrollTop = 0
    render()
  }
  const limit = next => { state.trade = {...state.trade, ...next}; $('pageList').scrollTop = 0; render() }
  // One field, for whichever page is open. A search replaces the ware picked before it.
  $('pageSearch').oninput = () => {
    if (state.directory) { state.search = $('pageSearch').value; render() }
    else limit({search: $('pageSearch').value.trim(), ware: ''})
  }
  $('pageMenus').onclick = () => { state.menus = !state.menus; render() }
  $('tradeOwner').onchange = () => tools.pickOperator($('tradeOwner').value)
  $('tradeSector').onchange = () => { state.pageSector = $('tradeSector').value; render() }
  $('tradeCredits').onchange = () => limit({credits: Number($('tradeCredits').value)})
  $('tradeUnits').onchange = () => limit({units: Number($('tradeUnits').value)})
  $('tradeCalm').onchange = () => limit({calm: !!$('tradeCalm').value})
  // Do not rebuild a menu while someone may be reading it.
  function menu(id, value, options) {
    const node = $(id)
    if (document.activeElement !== node && changed(id, options)) node.replaceChildren(...options.map(option))
    node.value = String(value)
  }
  function drawMenus({owners, sectors, rated}, owner, sector) {
    const {credits, units: least, calm} = state.trade
    const listed = (found, chosen, name) => Object.entries(chosen && !(chosen in found) ? {...found, [chosen]: 0} : found)
      .map(([key, n]) => [key, name(key) + ' (' + n + ')']).sort((a, b) => a[1].localeCompare(b[1]))
    menu('tradeOwner', owner, [['', 'Any operator'], ...listed(owners, owner, fullName)])
    menu('tradeSector', sector, [['', 'Any sector'], ...listed(sectors, sector, name => name)])
    menu('tradeCredits', credits || '', [['', 'Any value'], ...LEAST.credits.map(n => [String(n), 'At least ' + compact(n)])])
    menu('tradeUnits', least || '', [['', 'Any amount'], ...LEAST.units.map(n => [String(n), 'At least ' + units(n)])])
    menu('tradeCalm', calm ? '1' : '', [['', 'Any risk'], ['1', 'No riskier than average']])
    $('tradeCalm').hidden = !rated && !calm
  }

  // A sector picked on the map or in a list narrows the page. Factories and balances have no figures by sector.
  function filter(sector) {
    if (state.layer === 'profit') return tools.pickSector(sector)
    if (state.layer === 'economies') return tools.openStations(sector)
    if (state.layer === 'balance') return holder(sector) && holder(sector) !== 'ownerless' ? pick('balance', holder(sector)) : null
    state.pageSector = state.pageSector === sector ? '' : sector
    render()
  }
  const place_ = name => link(name, () => { if (state.pageSector !== plain(name)) filter(plain(name)) }, 'sector/' + name)
  const range = () => [data.time - Number(state.hours) * 3600, data.time]
  const small = (trend, id) => spark(tools, trend, id, range(), color(id))
  const SCALE = 'Each small line starts at zero and has its own scale. A gap means that there was no complete reading.'
  const shade = (id, i) => mix(color(id), [.45, .62, .8, 1][i])
  const fleetBar = (id, list, peak) => bar(list.map((n, i) => [n / peak, shade(id, i), count(n, SIZES[i] + ' ship')]))
  const surveyed = s => s.surveyed != null ? 'Fleet survey ' + clock(s.surveyed) : s.lastSurvey != null ? 'Last fleet survey ' + clock(s.lastSurvey) : 'Awaiting fleet survey'
  const profileLink = id => link('Faction profile', () => openProfile(id), 'profile/' + id)
  const FLEET = {name: 'Combat ships', format: n => Math.round(n).toLocaleString('en-US'), missing: 'No comparable survey'}
  const STOCK = {name: 'Value of shortages, Cr', format: n => n ? short(n) : 'None', missing: 'No complete reading'}
  const lineOf = (trend, id, options, gaps) => history(tools, {trend, id, range: range(), tint: color(id), ...options}, gaps)
  const NOFLEET = 'Gaps mark missing or non-comparable fleet surveys.'
  const NOSTOCK = 'Gaps mark incomplete station readings. After a save or interface reload, GalNet waits for a full survey.'
  const veiled = text => ({title: 'Hidden', lines: [text], rows: []})
  // With one row open, every sector counts for that row. Without one, all of them share the map.
  function spread(entries, tint, text) {
    const most = Math.max(1, ...[...entries].map(([, n]) => n))
    for (const [name, n] of entries) marks.set(plain(name), {size: n / most, ...tint(plain(name)), text: text(n, plain(name))})
  }

  function fleets(s, {channel}) {
    const secret = hidden(), found = Object.entries(s.fleet?.sectors ?? {}).map(([name, groups]) => [plain(name), groups])
    hint = secret ? 'Fleet positions are hidden with intelligence.' : 'Circle size shows combat ships in the last survey.'
    // Where one faction has its ships, or everyone's while nothing is open.
    const at = id => found.map(([name, groups]) => [name, sum(Object.entries(groups).filter(([own]) => id ? own === id : !channel || own === channel).map(([, list]) => sum(list)))])
      .filter(([, n]) => n).sort((a, b) => b[1] - a[1])
    const map = id => {
      if (secret) return
      const main = Object.fromEntries(found.map(([name, groups]) => [name, Object.entries(groups).sort((a, b) => sum(b[1]) - sum(a[1]))[0]?.[0]]))
      spread(at(id), name => ({id: id || main[name]}), n => 'about ' + count(n, 'combat ship') + (id ? ' of ' + title(id) : ''))
    }
    return {secret, found, at, map}
  }

  const pages = {
    strength(s, {channel, sector, view}) {
      const {secret, found, at, map} = fleets(s, {channel})
      if (view === 'replacement') return replacements(s, {channel, secret, map})
      // Replacement rates come from deliveries and losses, so only this view needs a survey.
      if (!s.fleet) return s.lastSurvey == null
        ? {title: 'No fleet survey yet', lines: ['The first one takes a few minutes of game time.'], rows: []}
        : {title: 'Last fleet survey is too old', lines: ['It finished at ' + clock(s.lastSurvey) + ', more than an hour ago. Counts return with the next one.'], rows: []}
      if (sector && secret) return veiled('Fleet positions are hidden with intelligence.')
      const estimate = 'Counted from ' + clock(s.fleet.started) + ' to ' + clock(s.fleet.finished) + '. ' +
        (s.fleet.docked ? 'Includes docked ships.' : 'Ships docked in carriers and stations are not counted.')
      const local = sector && (found.find(([name]) => name === sector)?.[1] ?? {})
      const rank = ([, n]) => secret ? roughCount(n) : n
      const list = (sector ? Object.entries(local).map(([id, ships]) => [id, sum(ships), ships])
        : Object.entries(s.powers).filter(([, p]) => ships(p)).map(([id, p]) => [id, ships(p), p.combat]))
        .filter(([id]) => !channel || id === channel).sort((a, b) => rank(b) - rank(a) || a[0].localeCompare(b[0]))
      const every = sum(list.map(([, n]) => n)), top = Math.max(1, ...list.map(([, n]) => n)), id = picked('strength', list.map(([own]) => own), channel)
      map(id)
      const detail = () => {
        const [, n, ships] = list.find(([own]) => own === id), places = at(id), most = places[0]?.[1], power = s.powers[id]
        const moved = !sector && change(power, s.compared)
        return {top: [el('p', 'kicker', who(id)), el('h1', '', secret ? 'Combat ships: ' + rough(n) : 'About ' + count(n, 'combat ship')),
            el('p', 'text', secret ? 'Sizes and positions are hidden with intelligence.' : moved ? moved + '.' : sizes(ships))],
          rest: [...(secret || sector ? [] : lineOf(s.fleetTrend, id, FLEET, NOFLEET)),
            places.length && !secret ? section('Where they are', rows(places.slice(0, SHOWN.sectors).map(([name, here]) =>
              gauge(place_(name), here / most, here.toLocaleString('en-US'), color(id)))),
              places.length > SHOWN.sectors ? el('p', 'fine', 'And ' + count(places.length - SHOWN.sectors, 'other sector') + '.') : null) : null,
            links(link('Its losses', () => openPage('losses', id), 'losses/' + id), profileLink(id))]}
      }
      return {scope: surveyed(s), title: sector ? list.length ? 'About ' + count(every, 'combat ship') + ' here' : 'No combat ships seen here'
          : secret ? 'Combat ships: ' + rough(every) : 'About ' + count(every, 'combat ship'), lines: [estimate],
        about: ['Ships that moved during the survey can be missed or counted twice.', !secret && !sector && s.fleetTrend && SCALE,
          secret ? 'Sizes, changes and production are hidden with intelligence.' : 'Darker parts of a bar are smaller ships. Counts say nothing about how well the ships are equipped.'],
        columns: [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: 'Combat ships', width: 'minmax(0,2fr)', cls: 'val'},
          ...(secret ? [] : [...['XL', 'L', 'M', 'S'].map(size => ({name: size, width: '3.6rem', cls: 'r opt'})),
            ...(sector ? [] : [{name: 'Change', width: '4.6rem', cls: 'r'}, {name: span(state.hours).replace('the l', 'L'), width: '6.5rem', cls: 'opt'}])])],
        rows: list.map(([own, n, ships]) => {
          const power = s.powers[own], gap = !sector && change(power, s.compared) ? n - power.earlier : 0
          return {key: own, open: own === id, pick: () => pick('strength', own, own === id),
            cells: [who(own), secret ? rough(n) : el('span', 'meter', el('b', '', n.toLocaleString('en-US')), fleetBar(own, ships, top)),
              ...(secret ? [] : [...[3, 2, 1, 0].map(i => ships[i] ? ships[i].toLocaleString('en-US') : muted('–')),
                ...(sector ? [] : [gap ? (gap > 0 ? '+' : '−') + Math.abs(gap).toLocaleString('en-US') : muted('–'), small(s.fleetTrend, own)])])],
            note: secret ? null : sizes(ships)}
        }), none: 'No combat ships seen here in the last survey.', ...(id && detail())}
    },

    wars(s, {channel, sector}) {
      const secret = hidden(), options = {since: s.since, secret}
      hint = 'Circle size shows the value destroyed in each sector. Color shows who destroyed more.'
      const side = id => {
        const node = who(id, title(id))
        if (title(id).length < 9) node.classList.add('short')
        return node
      }
      const wars = s.wars.filter(w => (!channel || channel in w.sides) && (!sector || w.sectors.some(n => plain(n) === sector))).map(war => {
        const [a, b] = inOrder(war, measures(war, s.powers, options), channel), sides = {[a]: war.sides[a], [b]: war.sides[b]}
        return {war, a, b, key: warKey(war), rows: measures({sides}, s.powers, options), fought: sum(Object.values(sides).map(v => v.combatCredits ?? 0)), all: sum(Object.values(sides).map(v => v.credits))}
      }).sort((x, y) => y.fought - x.fought || y.all - x.all)
      const id = picked('wars', wars.map(w => w.key)), open = wars.find(w => w.key === id)
      const listed = channel || sector || state.allWars ? [...wars] : wars.slice(0, SHOWN.wars)
      if (open && !listed.includes(open)) listed.unshift(open)
      const rest = wars.length - listed.length
      const places = battlefields(open ? [open.war] : wars.map(w => w.war))
      spread([...places].map(([name, {credits}]) => [name, Math.max(1, credits)]), name => {
        const [first] = Object.entries(places.get(name).by).sort((x, y) => y[1] - x[1])
        return {id: first?.[1] ? first[0] : 'mixed'}
      }, (_, name) => {
        const {wars: here} = places.get(name)
        return 'fighting between ' + here.slice(0, 3).map(w => w.sides.map(title).join(' and ') + (w.credits ? ' (' + compact(w.credits) + ' destroyed)' : '')).join(', ') +
          (here.length > 3 ? ' and ' + count(here.length - 3, 'other pair') : '')
      })
      // Each side is credited with what the other one lost.
      const lost = side => side.combatCredits ? ((side.combatUnpriced ?? side.unpriced) ? '≥ ' : '') + short(side.combatCredits) : side.combat ? 'Unpriced' : '0'
      // The side that is behind on a measure is dimmed.
      const scored = ({a, b, rows}, name, texts) => {
        const row = rows.find(r => r.short === name), tone = id => !row.ahead ? 'even' : row.ahead === id ? '' : 'behind'
        if (!row || texts.every(text => ['0', 'None'].includes(text))) return muted('None')
        return el('span', 'score', el('span', tone(a), texts[0]), ' – ', el('span', tone(b), texts[1]))
      }
      const cut = text => /%$/.test(text) ? text.replace('over 1,000%', '999+%').replace('up to ', '≤ ') : 'n/a'
      const detail = ({war, a, b, rows: measured, key}) => {
        const [x, y] = [war.sides[a], war.sides[b]], of = name => measured.find(r => r.short === name)
        const lead = name => of(name)?.ahead === a ? 0 : of(name)?.ahead === b ? 1 : null
        const [first] = Object.keys(war.sides), fields = war.sectors.map(name => {
          const [m, n] = war.losses?.[name] ?? [0, 0]
          return {name, mine: first === a ? n : m, theirs: first === a ? m : n}
        }).sort((p, q) => q.mine + q.theirs - p.mine - p.theirs)
        const peak = Math.max(1, ...fields.flatMap(f => [f.mine, f.theirs])), known = v => v ? short(v) : '0'
        const rebuilt = of('replacements'), taken = of('territory')
        const attacks = secret ? [] : (data.plans ?? []).filter(p => p.phase === 'attacking' && war.sides[p.faction] && war.sides[holder(plain(p.sector))] && p.faction !== holder(plain(p.sector)))
        return {top: [el('h1', 'pair', who(a, title(a)), muted('v'), who(b, title(b))), el('p', 'text', standing({sides: {[a]: x, [b]: y}}, measured) + '.')],
          rest: [versus([
              [lost(y), 'Warships destroyed, Cr', lost(x), lead('combat losses')],
              (x.capitals || y.capitals) && [String(y.capitals), 'Capital ships destroyed', String(x.capitals), lead('capital ships')],
              (x.stations || y.stations) && [String(y.stations), 'Stations destroyed', String(x.stations), lead('stations')],
              (x.taken || y.taken) && [taken.text[0], 'Sectors taken', taken.text[1], lead('territory')],
              rebuilt && [cut(rebuilt.text[0]), 'Losses rebuilt, all wars', cut(rebuilt.text[1]), lead('replacements')],
              !secret && ships(s.powers[a]) != null && ships(s.powers[b]) != null && [ships(s.powers[a]).toLocaleString('en-US'), 'Combat ships now', ships(s.powers[b]).toLocaleString('en-US'), null],
              (x.ships > x.combat || y.ships > y.combat) && [String(y.ships - y.combat), 'Trading ships destroyed', String(x.ships - x.combat), null]].filter(Boolean)),
            ...attacks.map(p => el('p', 'goal', hex(color(p.faction)), fullName(p.faction) + ' is invading ' + p.sector + '.')),
            fields.length ? section(['Where they fought', el('small', '', 'Everything destroyed, Cr')], rows(fields.slice(0, SHOWN.sectors).map(f =>
              twin(place_(f.name), peak, [f.mine, color(a), known(f.mine)], [f.theirs, color(b), known(f.theirs)]))),
              fields.length > SHOWN.sectors ? el('p', 'fine', 'And ' + count(fields.length - SHOWN.sectors, 'other sector') + '.') : null) : null,
            links(...[a, b].map(side => link(title(side) + ' profile', () => openProfile(side), 'profile/' + side)))]}
      }
      return {title: wars.length ? count(wars.length, 'conflict') : 'No fighting recorded',
        lines: [wars.length ? 'The side in front comes first. More of its color in the bar means it destroyed more.' : null],
        about: ['“Ahead on” counts the measures on which one side clearly does better. No single one decides a war.',
          'Values are estimates at average prices. ≥ means that some losses have no known price.', !secret && 'Rebuilt compares shipyard deliveries with a faction\'s losses in every war, not only this one.'],
        columns: [{name: 'War', width: 'minmax(13rem,1fr)', cls: 'name'}, {name: 'Ahead on', width: '4rem', cls: 'val'}, {name: 'Warships destroyed, Cr', width: 'minmax(11rem,1.1fr)', cls: 'bar'},
          {name: 'Warships', width: '4.6rem', cls: 'r opt'}, {name: 'Capitals', width: '3.7rem', cls: 'r opt'}, ...(secret ? [] : [{name: 'Rebuilt', width: '7.2rem', cls: 'r opt'}])],
        rows: [...listed.map(w => {
          const {war, a, b, key, rows: measured} = w, [x, y] = [war.sides[a], war.sides[b]], decided = measured.filter(r => r.ahead)
          const rebuilt = measured.find(r => r.short === 'replacements')
          return {key, open: w === open, pick: () => pick('wars', key, w === open),
            cells: [el('span', 'pair', side(a), muted('v'), side(b)), decided.length ? decided.filter(r => r.ahead === a).length + ' of ' + decided.length : muted('Even'),
              el('span', 'exchange', el('b', '', lost(y)), duel([a, y.combatCredits ?? 0], [b, x.combatCredits ?? 0]), el('span', '', lost(x))),
              y.combat + ' – ' + x.combat, scored(w, 'capital ships', [y.capitals, x.capitals].map(String)),
              ...(secret ? [] : [scored(w, 'replacements', rebuilt.text.map(cut))])],
            note: standing(war, measured)}
        })],
        body: rest > 0 ? [links(link('Show ' + count(rest, 'smaller conflict'), () => { state.allWars = true; render() }, 'more'))] : [],
        none: 'No confirmed losses between factions here in ' + span(state.hours) + '.', ...(open && detail(open))}
    },

    territory(s, {channel, sector, view}) {
      hint = view === 'held' ? 'Bright sectors belong to the selected faction.' : 'Circles mark sectors that changed hands.'
      const name = id => !id || id === 'ownerless' ? 'Unclaimed' : title(id), side = id => !id || id === 'ownerless' ? muted('Unclaimed') : who(id, title(id))
      const moves = s.changes.filter(c => (!channel || [c.previous, c.current, c.holder].includes(channel)) && (!sector || plain(c.sector) === sector))
      for (const c of [...moves].reverse()) {
        marks.set(plain(c.sector), {size: .35, id: c.current === 'ownerless' ? 'mixed' : c.current,
          text: name(c.previous) + ' to ' + name(c.current) + ' at ' + clock(c.time)})
      }
      const events = list => el('ol', 'beats', ...list.map(c => el('li', '', el('time', '', clock(c.time)),
        el('span', '', name(c.previous) + ' to ' + name(c.current) + (c.previous === 'ownerless' && c.holder && c.holder !== c.current ? '. Last held by ' + fullName(c.holder) + '.' : '')))))
      const changes = moves.length ? count(moves.length, 'change') + ' of control' : 'No changes of control'
      if (view === 'held') {
        const all = Object.entries(s.powers).filter(([id, p]) => (p.sectors || p.gained || p.ceded) && (!channel || id === channel))
          .sort(([a, p], [b, q]) => q.sectors - p.sectors || a.localeCompare(b))
        const peak = Math.max(1, ...all.map(([, p]) => p.sectors)), id = picked('held', all.map(([own]) => own), channel)
        subject = id ?? ''
        const land = Object.entries(data.owners ?? {}).filter(([, own]) => own === id).map(([sector]) => plain(sector)).sort()
        const own = s.changes.filter(c => [c.previous, c.current].includes(id))
        return {title: count(sum(all.map(([, p]) => p.sectors)), 'sector') + ' held', lines: [changes + ' in ' + span(state.hours) + '.'],
          columns: [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: 'Sectors', width: 'minmax(0,2fr)', cls: 'val'}, {name: 'Gained', width: '5rem', cls: 'r'}, {name: 'Lost', width: '5rem', cls: 'r'}],
          rows: all.map(([own, p]) => ({key: own, open: own === id, pick: () => pick('held', own, own === id),
            cells: [who(own), meter(String(p.sectors), p.sectors / peak, color(own)), p.gained ? String(p.gained) : muted('–'), p.ceded ? String(p.ceded) : muted('–')],
            note: [p.gained && 'Gained ' + p.gained, p.ceded && 'Lost ' + p.ceded].filter(Boolean).join(' · ')})),
          none: 'No owner readings yet.', ...(id && {top: [el('p', 'kicker', who(id)), el('h1', '', land.length ? count(land.length, 'sector') : 'No sectors')],
            rest: [own.length ? section('What changed', el('ol', 'beats', ...own.slice(0, 8).map(c => el('li', '', el('time', '', clock(c.time)),
                el('span', '', (c.current === id ? 'Gained ' : 'Lost ') + c.sector + (c.current === id ? c.previous === 'ownerless' ? ', which was unclaimed' : ' from ' + fullName(c.previous)
                  : c.current === 'ownerless' ? ', now unclaimed' : ' to ' + fullName(c.current))))))) : null,
              land.length ? section('Its sectors', el('p', 'names', ...land.map(sector => link(sector, () => tools.pickSector(sector), 'land/' + sector)))) : null, links(profileLink(id))]})}
      }
      const keys = moves.map(c => c.sector + '/' + c.time), id = picked('territory', keys), open = moves[keys.indexOf(id)]
      focus = open ? plain(open.sector) : sector
      const now = open && holder(plain(open.sector))
      return {title: changes, lines: [sector ? (holder(sector) ? 'Now ' + (holder(sector) === 'ownerless' ? 'unclaimed' : 'held by ' + fullName(holder(sector))) + '.' : 'No owner reading yet.')
          : moves.length ? 'The latest one comes first.' : null],
        columns: [{name: 'Sector', width: 'minmax(0,1.5fr)', cls: 'name'}, {name: 'From', width: 'minmax(0,1fr)'}, {name: 'To', width: 'minmax(0,1fr)'}, {name: 'Time', width: '4.5rem', cls: 'val r'}],
        rows: moves.map((c, i) => ({key: 'change/' + keys[i], open: c === open, pick: () => pick('territory', keys[i], c === open),
          cells: [c.sector, side(c.previous), side(c.current), clock(c.time)], note: name(c.previous) + ' to ' + name(c.current)})),
        none: 'No changes here in ' + span(state.hours) + '.',
        ...(open && {top: [el('h1', '', open.sector), el('p', 'text', now ? now === 'ownerless' ? 'Unclaimed now.' : 'Now held by ' + fullName(now) + '.' : 'No owner reading yet.')],
          rest: [section('What happened', events(s.changes.filter(c => plain(c.sector) === plain(open.sector)))),
            links(link('Read its reports', () => tools.pickSector(plain(open.sector)), 'reports'), ...[...new Set([open.previous, open.current])].filter(own => own && own !== 'ownerless')
              .map(own => link(title(own) + ' profile', () => openProfile(own), 'profile/' + own)))]})}
    },

    economies(s, {channel, view}) {
      hint = 'Circles show stock gaps in all wares. Select a sector to see them.'
      if (hidden()) return veiled('Factory readings are hidden with intelligence. Shortages are still listed under Wares.')
      if (!s.resources) return {title: 'No factory readings', lines: ['Factory and resource readings need the current bridge. Shortages are listed under Wares.'], rows: []}
      const result = industryPage({...tools, findWare(id, ware, name) {
        wareNames[ware] = name
        openPage('supply', id, ware)
      }}, s, view, channel, data)
      const own = result.focus || channel
      spread(Object.entries(own ? s.gapsByOwner?.[own] ?? {} : s.gaps ?? {}).map(([name, [credits]]) => [name, credits]), () => ({tint: GAP}),
        n => 'stations short of wares worth ' + compact(n))
      return result
    },

    balance(s, {channel}) {
      hint = 'Bright sectors belong to the selected faction. Select another to see its trade.'
      if (hidden()) return veiled('Trade between factions is hidden with intelligence.')
      const sales = s.market?.sales
      if (!sales) return {title: 'Updating trade balance…', rows: []}
      const all = balances(sales.pairs, '')
      if (!all.length) return {title: 'No trade recorded', lines: ['Balances appear once stations report deliveries.'], rows: []}
      const list = channel ? all.filter(row => row.id === channel) : all, id = picked('balance', list.map(row => row.id), channel), open = list.find(row => row.id === id)
      subject = id ?? ''
      const peak = Math.max(1, ...all.map(row => Math.abs(row.net)))
      const net = row => (row.net > 0 ? '+' : '−') + tradeAmount(Math.abs(row.net))
      const detail = () => {
        const partners = balances(sales.pairs, id), most = Math.max(1, ...partners.flatMap(row => [row.sold, row.bought]))
        return {top: [el('p', 'kicker', who(id)), el('h1', '', !open.net ? 'Trade is even' : tradeCredits(Math.abs(open.net)) + (open.net > 0 ? ' more sold than bought' : ' more bought than sold')),
            el('p', 'text', 'Bought ' + tradeCredits(open.bought) + ' and sold ' + tradeCredits(open.sold) + ' in ' + count(open.trades, 'delivery', 'deliveries') + '.')],
          rest: [section(['Trading partners', el('small', '', 'Bought from, sold to, Cr')], rows(partners.map(row => {
              const name = button('who', () => pick('balance', row.id), hex(color(row.id)), el('span', '', fullName(row.id)))
              name.dataset.key = 'partner/' + row.id
              name.title = 'Show the trade of ' + fullName(row.id)
              return twin(name, most, [row.bought, '#8196ad', tradeAmount(row.bought)], [row.sold, color(id), tradeAmount(row.sold)])
            }))), el('p', 'fine', balanceScope(sales, id, data.hours) + '.'), links(link('Its shortages', () => openPage('supply', id), 'shortages/' + id), profileLink(id))]}
      }
      return {title: tradeCredits(sum(all.map(row => row.sold))) + ' traded between factions', lines: ['Deficits extend left, surpluses right. Values use average ware prices.'],
        about: [balanceScope(sales, '', data.hours) + '.', 'Busiest factions first by total bought and sold. The balance is sales minus purchases, calculated before rounding. A trader who buys cargo and resells it can add to both sides. Trade within a faction is excluded.'],
        columns: [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: 'Bought, Cr', width: '5.6rem', cls: 'r'}, {name: 'Sold, Cr', width: '5.6rem', cls: 'r'}, {name: '', width: 'minmax(0,1.8fr)', cls: 'bar'},
          {name: 'Balance, Cr', width: '6.2rem', cls: 'val r'}, {name: 'Deliveries', width: '5.6rem', cls: 'r opt'}],
        rows: list.map(row => ({key: 'balance/' + row.id, open: row === open, pick: () => pick('balance', row.id, row === open),
          cells: [who(row.id), tradeAmount(row.bought), tradeAmount(row.sold), halves(peak, [-row.net, '#e89087'], [row.net, '#75dab9']), row.net ? net(row) : muted('Even'), row.trades.toLocaleString('en-US')],
          title: ['Bought', 'Sold', 'Balance'].map((label, i) => label + ' ' + [row.bought, row.sold, row.net][i].toLocaleString('en-US') + ' Cr').join(' · '),
          note: 'Bought ' + tradeAmount(row.bought) + ', sold ' + tradeAmount(row.sold)})), none: 'No trade recorded for this faction in ' + span(state.hours) + '.', ...(open && detail())}
    },

    profit: s => profitPage(tools, s.profit, Number(state.hours)),

    supply(s, options) {
      hint = 'Larger circles mean larger shortages. Select a sector to filter.'
      return options.view === 'factions' ? shortfalls(s, options) : options.view === 'stations' ? stations(s, options) : wares(s, options)
    },

    factions(s) {
      hint = 'Select a sector to open the profile of its owner.'
      const secret = hidden(), {major, other} = directory({powers: s.powers, factions: data.factions, owners: data.owners ?? {}, organization: data.playerOrganization}, state.search)
      const peak = Math.max(1, ...major.concat(other).map(id => s.powers[id]?.sectors ?? 0))
      const row = id => {
        const p = s.powers[id], fleet = s.surveyed == null ? 'Unknown' : secret ? rough(ships(p) ?? 0) : ships(p) ? ships(p).toLocaleString('en-US') : 'None seen'
        const toward = id === 'player' ? data.playerOrganization ?? '' : s.standings == null ? '' : FOES[s.foes[id]] ?? 'Not hostile'
        return {key: id, pick: () => openProfile(id), title: 'Open the profile of ' + fullName(id), cells: [who(id), code(id), p?.sectors ? meter(String(p.sectors), p.sectors / peak, color(id)) : muted('None'), fleet, toward],
          note: [s.surveyed != null && 'Combat ships: ' + fleet.toLowerCase(), toward].filter(Boolean).join(' · ')}
      }
      const found = major.length + other.length
      return {scope: surveyed(s), title: state.search ? found ? count(found, 'match', 'matches') : 'No match' : count(found, 'faction'),
        lines: ['Select a faction for everything GalNet News knows about it.'],
        columns: [{name: 'Faction', width: 'minmax(0,1.7fr)', cls: 'name'}, {name: 'Code', width: '4rem', cls: 'opt'}, {name: 'Sectors', width: 'minmax(0,1.2fr)', cls: 'val'}, {name: 'Combat ships', width: '7rem', cls: 'r'}, {name: 'Toward you', width: 'minmax(0,1.3fr)'}],
        rows: [...(major.length ? [{group: 'Major factions'}, ...major.map(row)] : []), ...(other.length ? [{group: 'Smaller groups'}, ...other.map(row)] : [])],
        none: 'No faction has a name or code like this.'}
    }
  }

  function replacements(s, {channel, secret, map}) {
    if (secret) return veiled('Production and replacements are hidden with intelligence.')
    const late = s.since != null && s.since > data.time - Number(state.hours) * 3600 + 60
    const list = Object.entries(s.powers).filter(([id, p]) => (!channel || id === channel) && (p.lost.combat || p.received.combat))
      .sort(([, p], [, q]) => q.lost.combatCredits - p.lost.combatCredits || q.received.combatCredits - p.received.combatCredits)
    const lost = sum(list.map(([, p]) => p.lost.combatCredits)), incomplete = list.some(([, p]) => p.lost.combatUnpriced)
    const value = (credits, unknown, n) => !n ? muted('–') : credits ? (unknown ? '≥ ' : '') + short(credits) : 'Unknown'
    const worth = (credits, unknown) => credits ? 'worth ' + (unknown ? 'at least ' : '') + compact(credits) : 'of unknown value'
    const id = picked('replacement', list.map(([own]) => own), channel), power = s.powers[id]
    map(id)
    const made = power && replacement(power, s.since)
    return {title: incomplete && !lost ? 'Combat losses of unknown value' : (incomplete ? 'At least ' : '') + compact(lost) + ' of warships lost',
      lines: ['The white line marks 100% replacement by value.', late && 'Rates start at ' + clock(s.since) + ', when both deliveries and losses were on record.'],
      about: ['Only combat ships count. Values are estimates. Ships that X4 creates outside shipyards are not counted, so the real rate can be higher.',
        'Bars end at 150%. The green part is what a faction received beyond its losses.'],
      columns: [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: 'Replaced', width: '7rem', cls: 'val r'}, {name: '', width: 'minmax(0,1.6fr)', cls: 'bar'}, {name: 'Lost', width: '4rem', cls: 'r'}, {name: 'Cr', width: '5rem', cls: 'r opt'},
        {name: 'Delivered', width: '5.4rem', cls: 'r'}, {name: 'Cr', width: '5rem', cls: 'r opt'}],
      rows: list.map(([own, p]) => {
        const rate = replacement(p, s.since)
        return {key: own, open: own === id, pick: () => pick('replacement', own, own === id),
          cells: [who(own), rate.rate == null ? el('span', 'muted', /%/.test(rate.text) ? rate.text : 'Not rated') : rate.text,
            rate.rate == null ? muted(/%/.test(rate.text) ? '' : rate.text) : bar(recovery(rate.rate).map(([size, more]) => [size, more ? '#94dbad' : color(own), more ? 'More than it lost' : 'Replaced']), 'goal'),
            p.lost.combat ? String(p.lost.combat) : muted('0'), value(p.lost.combatCredits, p.lost.combatUnpriced, p.lost.combat), p.received.combat ? String(p.received.combat) : muted('0'), value(p.received.combatCredits, p.unpricedDeliveries, p.received.combat)],
          note: 'Lost ' + p.lost.combat + ', delivered ' + p.received.combat}
      }), none: 'No combat ships lost or delivered in ' + span(state.hours) + '.',
      ...(power && {top: [el('p', 'kicker', who(id)), el('h1', '', made.rate == null ? made.text : made.text + ' of its losses replaced')],
        rest: [facts([['Lost', power.lost.combat ? count(power.lost.combat, 'combat ship') + ' ' + worth(power.lost.combatCredits, power.lost.combatUnpriced) : 'No combat ships'],
            power.lost.capitals && ['Of these', count(power.lost.capitals, 'capital ship')], ['Delivered', power.received.combat ? count(power.received.combat, 'combat ship') + ' ' + worth(power.received.combatCredits, power.unpricedDeliveries) : 'No combat ships'],
            power.built.ships && ['Own shipyards', count(power.built.ships, 'ship') + ' built, worth ' + compact(power.built.credits)]]),
          ...lineOf(s.fleetTrend, id, FLEET, NOFLEET), links(link('Its losses', () => openPage('losses', id), 'losses/' + id), profileLink(id))]})}
  }

  const hostile = (s, id) => s.foes[id] === 'all'
  const risky = (s, n) => hostile(s, n.owner) ? el('span', 'warn', 'Attacks you') : n.risk ? el('span', n.risk > 1 ? 'warn' : '', hazard(n)) : muted(hazard(n))
  const bySector = needs => {
    const found = new Map()
    for (const n of needs) found.set(plain(n.sector), (found.get(plain(n.sector)) ?? 0) + n.credits)
    return [...found].sort((a, b) => b[1] - a[1])
  }
  const showGaps = needs => spread(bySector(needs), () => ({tint: GAP}), (n, name) => count(needs.filter(x => plain(x.sector) === name).length, 'shortage') + ' worth ' + compact(n))
  function toStations(ware, name) {
    wareNames[ware] = name
    state.views = {...state.views, supply: 'stations'}
    state.picks = {...state.picks, stations: undefined}
    limit({ware, search: ''})
  }

  function wares(s, {owner, sector}) {
    const secret = hidden(), {trade} = state, found = opportunities(s, {...trade, owner, sector})
    drawMenus(found, owner, sector)
    // Without a filter by place, value or risk, every flagged gap counts. The rest only exist for single stations.
    const local = sector || trade.credits || trade.units || trade.calm
    const list = local ? found.wares.map(w => ({id: w.id, name: w.name, value: w.credits, sites: w.stations}))
      : demand(s.market?.stock ?? [], owner).filter(w => (!trade.search || folded(w.name).includes(folded(trade.search))) && (!trade.ware || w.id === trade.ware))
    const needs = local ? found.rows : s.needs.filter(n => n.owner !== 'player' && (!owner || n.owner === owner)), of = id => needs.filter(n => n.id === id).sort((a, b) => b.credits - a.credits)
    const made = secret ? new Map() : makers(s.factories), names = s.resources?.names, peak = list[0]?.value ?? 1
    const id = picked('wares', list.map(w => w.id)), open = list.find(w => w.id === id)
    showGaps(id ? of(id) : needs)
    const lines = m => el('span', 'lines', breakdown(bar, m.counts, m.total), el('span', '', m.counts[0].toLocaleString('en-US') + ' of ' + m.total.toLocaleString('en-US')))
    const detail = () => {
      const all = of(id), m = made.get(id), [first] = m?.inputs ?? []
      return {top: [el('h1', '', open.name), el('p', 'text', compact(open.value) + ' missing at ' + count(open.sites, 'station') + '.')],
        rest: [section('Who needs it', all.length ? rows(all.slice(0, 6).map(n => el('li', 'need', el('span', 'who', hex(color(n.owner)), el('span', '', n.station, muted(' · ' + n.sector))), risky(s, n), el('b', '', short(n.credits)))))
            : el('p', 'text', 'No single station is short of 100K Cr or more.'),
            all.length ? links(link('All ' + count(all.length, 'station') + ' by value', () => toStations(id, open.name), 'stations')) : null),
          secret ? null : section('Who makes it', !s.factories ? el('p', 'text', 'Waiting for a factory survey.') : !m ? el('p', 'text', 'No factory lines on record.') : [
            el('p', 'text', m.counts[0].toLocaleString('en-US') + ' of ' + count(m.total, 'line') + (m.total === 1 ? ' is' : ' are') + ' running.' + (first && m.counts[1]
              ? ' ' + (first[1] >= m.counts[1] ? 'All ' : first[1].toLocaleString('en-US') + ' of ') + count(m.counts[1], 'waiting line') + ' are at sites short of ' + wareLabel(first[0], names) + '.' : '')),
            rows(m.owners.slice(0, 5).map(o => el('li', 'gauge', who(o.id, title(o.id)), breakdown(bar, o.counts, m.owners[0].total), el('span', '', o.counts[0] + ' of ' + o.total)))),
            m.owners.length > 5 ? el('p', 'fine', 'And ' + count(m.owners.length - 5, 'other faction') + '.') : null])]}
    }
    const total = sum(list.map(w => w.value))
    return {title: total ? compact(total) + ' of wares missing' : 'No open shortages', lines: [list.length ? 'Stock gaps in ' + count(list.length, 'ware') + ', at average prices, after deliveries already on the way.' : null],
      about: ['GalNet News does not read real buy offers yet. It compares each station\'s stock and incoming deliveries with its target.', 'A large stock gap can reflect a large economy. A station can keep producing while it is below its target.',
        !secret && 'Factory lines count production modules, not output. A waiting line is matched to the inputs its station is short of, which does not prove the cause.', local && 'These filters only cover gaps worth 100K Cr or more at a single station.'],
      columns: [{name: 'Ware', width: 'minmax(0,1.2fr)', cls: 'name'}, {name: 'Shortfall, Cr', width: 'minmax(0,1.2fr)', cls: 'val'}, {name: 'Stations', width: '4.8rem', cls: 'r'},
        ...(secret ? [] : [{name: 'Factory lines running', width: 'minmax(0,1.3fr)', cls: 'bar'}, {name: 'Factories wait for', width: 'minmax(0,1.1fr)', cls: 'opt wrap'}]),
        {name: 'Largest gap', width: 'minmax(0,1.3fr)', cls: 'opt wrap'}, {name: 'Cr', width: '4rem', cls: 'r opt'}],
      rows: list.map(w => {
        const m = made.get(w.id), [most] = of(w.id), [first] = m?.inputs ?? []
        return {key: 'ware/' + w.id, open: w === open, pick: () => pick('wares', w.id, w === open),
          cells: [w.name, meter(short(w.value), w.value / peak, GAP), w.sites.toLocaleString('en-US'), ...(secret ? [] : [m ? lines(m) : muted('No factory lines'), first ? wareLabel(first[0], names) : muted('–')]),
            most ? who(most.owner, most.sector) : muted('Below 100K Cr'), most ? short(most.credits) : ''],
          note: count(w.sites, 'station') + (m ? ' · ' + m.counts[0] + ' of ' + count(m.total, 'line') + ' running' : '')}
      }), none: Object.values({...trade, owner, sector}).some(Boolean) ? 'Nothing matches all of these filters.' : 'No station is short of anything X4 flags.', ...(open && detail())}
  }

  function stations(s, {owner, sector}) {
    const filters = {...state.trade, owner, sector}, narrowed = Object.values(filters).some(Boolean)
    const found = opportunities(s, filters), {rows: needs, hostile: left, total} = found, listed = needs.slice(0, SHOWN.supply)
    drawMenus(found, owner, sector)
    showGaps(opportunities(s, {...filters, sector: ''}).rows)
    const rated = needs.filter(n => n.risk).length, peak = needs[0]?.credits ?? 1, keyOf = n => n.code + '/' + n.id
    const id = picked('stations', listed.map(keyOf)), open = listed.find(n => keyOf(n) === id)
    if (open) focus = plain(open.sector)
    const detail = () => {
      const also = s.needs.filter(n => n.code === open.code && n.id !== open.id).sort((a, b) => b.credits - a.credits), most = Math.max(open.credits, ...also.map(n => n.credits))
      return {top: [el('p', 'kicker', who(open.owner)), el('h1', '', open.ware), el('p', 'text', open.station + ' (' + open.code + ') in ' + open.sector + '.')],
        rest: [facts([['Worth', compact(open.credits) + ' at average prices'], ['Missing', units(open.units) + ' at ' + clock(open.time)], ['Risk there', danger(open, s.rated)]]),
          also.length ? section('It also needs', rows(also.slice(0, 6).map(n => gauge(n.ware, n.credits / most, short(n.credits), GAP)))) : null,
          links(!state.trade.ware && link('Everyone short of it', () => toStations(open.id, open.ware), 'only/' + open.id), !sector && link('Only this sector', () => filter(plain(open.sector)), 'here'), profileLink(open.owner))]}
    }
    return {title: narrowed && total ? needs.length.toLocaleString('en-US') + ' of ' + count(total, 'open shortage') : needs.length ? count(needs.length, 'open shortage') : 'No open shortages',
      lines: ['Estimated at average prices. Check the offer before you fly.',
        rated < needs.length ? s.rated ? '“Not rated” means too few losses on record. It does not mean safe.' : 'Risk is not measured yet. That does not mean safe.' : null,
        left ? count(left, 'shortage') + ' left out at stations of factions that attack you.' : null],
      about: ['GalNet News does not read real buy offers yet. It compares each station\'s stock and incoming deliveries with its target.',
        needs.length ? (rated ? rated + ' of ' + needs.length + ' are' : 'None are') + ' in sectors with enough data for a risk rating. It compares losses there with the average for all civilian ships, and says nothing about the way there.' : null],
      columns: [{name: 'Ware', width: 'minmax(0,1.2fr)', cls: 'name'}, {name: 'Worth, Cr', width: 'minmax(0,1fr)', cls: 'val'}, {name: 'Station', width: 'minmax(0,1.5fr)', cls: 'wrap'}, {name: 'Sector', width: 'minmax(0,1.1fr)', cls: 'opt wrap'},
        {name: 'Units missing', width: '6.6rem', cls: 'r opt'}, {name: 'Risk', width: '5.4rem', cls: 'r'}],
      rows: listed.map(n => ({key: keyOf(n), open: n === open, pick: () => pick('stations', keyOf(n), n === open), title: danger(n, s.rated),
        cells: [n.ware, meter(short(n.credits), n.credits / peak, GAP), who(n.owner, n.station), n.sector, n.units.toLocaleString('en-US'), risky(s, n)], note: [n.station + ' · ' + n.sector + ' · ', risky(s, n)]})),
      body: needs.length > listed.length ? [el('p', 'fine', (needs.length - listed.length) + ' smaller ones not shown. Narrow the list to see them.')] : [],
      none: narrowed ? 'Nothing matches all of these filters.' : 'No station is short of wares worth 100K Cr or more.', ...(open && detail())}
  }

  function shortfalls(s, {owner, rank}) {
    const secret = hidden(), all = economies(s.powers, rank, secret).filter(([id]) => !owner || id === owner)
    const worth = RANKS[rank][1], peak = Math.max(1, ...all.map(([, p]) => worth(p)))
    const fleet = p => p.traders == null ? s.lastSurvey == null ? 'Not surveyed' : 'No recent survey' : secret ? rough(p.traders) : p.traders.toLocaleString('en-US')
    const id = picked('shortfalls', all.map(([own]) => own), owner), power = s.powers[id]
    showGaps(s.needs.filter(n => id ? n.owner === id : n.owner !== 'player'))
    return {title: compact(sum(all.map(([, p]) => p.short.credits))) + ' short', lines: ['What stations are missing, at average prices, after deliveries on the way.'],
      about: ['This list covers stations that X4 flags as short.', 'A large stock gap can reflect a large economy. A station can keep producing while it is below its target.', s.shortTrend && SCALE],
      columns: [{name: 'Faction', width: 'minmax(0,1.3fr)', cls: 'name'}, {name: rank === 'short' ? 'Shortfall, Cr' : rank === 'built' ? 'Ships built, Cr' : 'Trade fleet', width: 'minmax(0,1.3fr)', cls: 'val'}, {name: 'Stations', width: '4.8rem', cls: 'r'},
        {name: 'Mostly short of', width: 'minmax(0,1.4fr)'}, {name: 'Trade fleet', width: '6.2rem', cls: 'r opt'}, {name: 'Traders lost', width: '5.6rem', cls: 'r opt'}, {name: span(state.hours).replace('the l', 'L'), width: '6.5rem', cls: 'opt'}],
      rows: all.map(([own, p]) => ({key: own, open: own === id, pick: () => pick('shortfalls', own, own === id),
        cells: [who(own), worth(p) || rank !== 'traders' ? meter(rank === 'traders' ? fleet(p) : worth(p) ? short(worth(p)) : 'None', worth(p) / peak, color(own)) : fleet(p), p.short.stations ? String(p.short.stations) : muted('–'),
          p.short.wares[0]?.[0] ?? muted('–'), fleet(p), p.lost.civil ? String(p.lost.civil) : muted('–'), small(s.shortTrend, own)],
        note: p.short.stations ? count(p.short.stations, 'station') + ', mostly ' + together(p.short.wares.map(([ware]) => ware)) : 'No stations flagged as short'})),
      ...(power && {top: [el('p', 'kicker', who(id)), el('h1', '', power.short.stations ? compact(power.short.credits) + ' short' : 'No shortages flagged'),
          power.short.stations ? el('p', 'text', 'At ' + count(power.short.stations, 'station') + '.') : null],
        rest: [...lineOf(s.shortTrend, id, STOCK, NOSTOCK), power.short.wares.length ? section('Mostly short of', rows(power.short.wares.map(([ware, credits]) => gauge(ware, credits / power.short.wares[0][1], short(credits), GAP)))) : null,
          facts([['Trade fleet', fleet(power)], ['Traders lost', power.lost.civil ? count(power.lost.civil, 'civilian ship') + ', worth ' + compact(power.lost.civilCredits) : 'None'],
            !secret && power.built.ships && ['Ships built', count(power.built.ships, 'ship') + ', worth ' + compact(power.built.credits)]]),
          links(power.short.stations && id !== 'player' && !hostile(s, id) && link('What its stations need', () => { state.views = {...state.views, supply: 'stations'}; tools.pickOperator(id) }, 'needs/' + id),
            !secret && link('Its factories', () => openPage('economies', id), 'factories/' + id), profileLink(id))]})}
  }

  let data = null
  // Each page gets only its own figures. Show the last ones while newer ones load.
  const kept = {}
  function draw(next) {
    data = next
    const page = state.profile ? 'profile' : state.directory ? 'factions' : state.layer, age = data.run + '/' + data.hours
    if (data.strategy) kept[data.strategy.page] = {age, strategy: data.strategy}
    const strategy = kept[page]?.age === age && !data.waiting ? kept[page].strategy : null
    const {channel, hours} = state, sector = ['economies', 'balance', 'profit'].includes(page) ? '' : state.pageSector
    // Replacement rates exist by faction only, not by sector.
    const views = (page === 'strength' && sector) || (page === 'economies' && (hidden() || !strategy?.resources)) ? [] : Object.entries(VIEWS[page] ?? {})
    const view = !views.length ? '' : state.views[page] ?? (page === 'territory' && strategy && !strategy.changes.length ? 'held' : views[0][0])
    const owner = page === 'supply' ? tools.operator() : ''
    const spot = [page, state.profile, sector, view].join('|'), moved = spot !== place
    const drawn = [data.run, page, state.profile, hours, channel, sector, view, state.pageRank, state.picks, narrow.matches, hidden(), strategy, data.waiting,
      page === 'economies' && [state.factoryInput, state.factoryRank, state.resourceRank, data.stale, Math.floor(data.time / 60)],
      page === 'supply' && [owner, state.trade, state.menus], page === 'factions' && [state.search, data.factions, data.owners, data.playerOrganization],
      page === 'territory' && data.owners, page === 'profile' && [data.factions, data.scores, data.plans, data.profile, data.profileReports, data.owners], page === 'wars' && [data.plans, state.allWars]]
    if (!changed('page', drawn)) return !!strategy
    place = spot
    marks = new Map()
    hint = focus = subject = ''
    if (sector) focus = sector
    $('pageViews').replaceChildren(...views.map(([key, label]) => {
      const node = button('', () => { state.views = {...state.views, [page]: key}; if (page === 'supply') state.trade = {...state.trade, ware: ''}; render() }, label)
      node.dataset.key = 'view/' + key
      node.setAttribute('aria-pressed', key === view)
      return node
    }))
    // Hidden figures must not affect sort order, bar widths or which rows appear.
    const rank = hidden() ? 'short' : state.pageRank
    $('factorySort').hidden = view !== 'factories' || !strategy?.factories
    $('factoryRank').value = state.factoryRank ?? 'total'
    $('economySort').hidden = view !== 'factions' || hidden()
    $('pageRank').value = rank
    const search = $('pageSearch'), menus = page === 'supply' && view !== 'factions' && !!strategy
    $('pageViews').hidden = !views.length
    search.hidden = !menus && (page !== 'factions' || !!data.waiting)
    search.placeholder = SEARCH[page] ?? ''
    search.setAttribute('aria-label', page === 'supply' ? 'Search wares' : 'Search factions by name or code')
    if (moved || document.activeElement !== search) search.value = page === 'supply' ? state.trade.search : state.search
    $('pageMenus').hidden = !menus
    $('pageMenus').setAttribute('aria-expanded', state.menus)
    $('tradeFilters').hidden = !menus || !state.menus
    $('pageControls').hidden = !views.length && search.hidden
    const result = data.waiting ? {lines: [waitingFor(data).line]}
      : !strategy ? {lines: ['Waiting for data from the companion…']}
      : page === 'profile' ? profile(state.profile, strategy, data, {...tools, fleetBar, surveyed: surveyed(strategy), fleetTrend: options => lineOf(strategy.fleetTrend, state.profile, FLEET, NOFLEET),
        shortTrend: () => lineOf(strategy.shortTrend, state.profile, STOCK, NOSTOCK), small: trend => small(trend, state.profile)})
      : pages[page](strategy, {channel, owner, sector, view, rank})
    write('page', result, {moved, key: page + view})
    return !!strategy
  }

  return {draw, filter, ware: id => wareNames[id] ?? 'Ware', reading: sector => marks.get(sector) ?? null, key: () => [[...marks], subject, focus],
    subject: () => subject, focus: () => focus, hint: () => hint || 'Waiting for data.'}
}
