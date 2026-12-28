import test from 'node:test'
import assert from 'node:assert/strict'
import {battlefields, change, danger, directory, economies, hazard, inOrder, measures, opportunities, pagesPanel, recovery, replacement, rough, sizes, standing, title, warKey} from './pages.mjs'
import {ties} from './profile.mjs'
import {balances, balanceScope, demand, difference, factories, makers, totals} from './industry.mjs'
import {waiting} from './feed.mjs'
import {top} from './earnings.mjs'
import {testPage, withDocument} from './testpage.mjs'

const M = 1e6
const made = (ships = 0, credits = 0) => ({ships, credits, combat: ships, combatCredits: credits})
const power = (extra = {}) => ({received: made(), built: made(), supplied: true, sectors: 0, gained: 0, ceded: 0, traders: 0, combat: [0, 0, 0, 0], earlier: null,
  lost: {combat: 0, combatCredits: 0, combatUnpriced: 0, capitals: 0, civil: 0, civilCredits: 0, stations: 0}, short: {stations: 0, credits: 0, wares: []}, replaced: null, ...extra})
const side = (extra = {}) => ({credits: 0, unpriced: 0, ships: 0, combat: 0, combatCredits: 0, capitals: 0, stations: 0, taken: 0, ...extra})
const need = (extra = {}) => ({id: 'ore', ware: 'Ore', station: 'Smelter', code: 'AAA-1', sector: 'Reef', owner: 'teladi', units: 10, credits: 5 * M, time: 7000, risk: null, lost: 0, ...extra})

test('a missing rating reads as insufficient data, never as safe', () => {
  assert.equal(danger(need(), true), 'Insufficient risk data')
  assert.equal(danger(need({lost: 2}), true), 'Insufficient risk data · 2 civilian ships lost here')
  assert.equal(danger(need({lost: 1}), false), 'Risk not measured yet · 1 civilian ship lost here')
  assert.match(danger(need({risk: .4}), true), /the average risk$/)
  for (const text of [danger(need(), true), danger(need(), false)]) assert.doesNotMatch(text, /safe|low|no risk/i)
})

test('replacement rates need losses, deliveries and a start time', () => {
  assert.equal(replacement(power({replaced: [27, 100, 0]}), 0).text, '27%')
  assert.equal(replacement(power({replaced: [27, 100, 2]}), 0).text, 'up to 27%')
  assert.equal(replacement(power({replaced: [5000, 100, 0]}), 0).text, 'over 1,000%')
  assert.deepEqual(replacement(power({replaced: [27, 100, 0]}), null), {text: 'Not measured yet'})
  assert.deepEqual(replacement(power({supplied: false, replaced: [0, 100, 0]}), 0), {text: 'No shipyard deliveries on record'})
  assert.deepEqual(replacement(power({replaced: [27, 0, 0]}), 0), {text: 'No combat ships lost'})
  assert.deepEqual(replacement(undefined, 0), {text: 'No shipyard deliveries on record'})
})

test('unknown prices cannot give an advantage on combat losses or replacements', () => {
  const war = {sides: {argon: side({combat: 1, unpriced: 1, combatUnpriced: 1}),
    xenon: side({combat: 1, combatCredits: 100, unpriced: 1, combatUnpriced: 0})}}
  const powers = {argon: power({replaced: [90, 0, 1]}), xenon: power({replaced: [10, 100, 0]})}
  const rows = () => measures(war, powers, {since: 0})
  assert.deepEqual(rows()[3].text, ['Unpriced', '100 Cr'])
  assert.equal(rows()[4].text[0], 'Incomplete valuations')
  assert.deepEqual(rows().slice(3).map(r => r.ahead), [null, null])
  Object.assign(war.sides.argon, {combat: 2, combatCredits: 30})
  powers.argon.replaced = [90, 100, 1]
  assert.equal(rows()[4].text[0], 'up to 90%')
  assert.deepEqual(rows().slice(3).map(r => r.ahead), [null, null])
  assert.doesNotMatch(standing(war, rows()), /ahead/)
  powers.argon.replaced = [90, 100, 0]
  powers.argon.unpricedDeliveries = true
  assert.equal(rows()[4].ahead, null)
  war.sides.argon.combatUnpriced = 0
  assert.equal(rows()[3].ahead, 'argon')
})

test('a war names who is ahead on each measure and never declares a winner', () => {
  const war = {sectors: ['Reef'], sides: {argon: side({credits: 90 * M, combat: 3, combatCredits: 90 * M, capitals: 1}),
    xenon: side({credits: 100 * M, combat: 9, combatCredits: 100 * M, capitals: 4, stations: 1, taken: 1})}}
  const powers = {argon: power({replaced: [20, 100, 0]}), xenon: power({replaced: [90, 100, 0]})}
  const rows = measures(war, powers, {since: 0, secret: false})
  assert.deepEqual(rows.map(r => [r.short, r.ahead]), [['territory', 'xenon'], ['stations', 'argon'], ['capital ships', 'argon'],
    ['combat losses', null], ['replacements', 'xenon']])
  const text = standing(war, rows)
  assert.equal(text, 'Argon ahead on stations and capital ships. Xenon ahead on territory and replacements')
  assert.doesNotMatch(text, /winning|losing|won/i)
  // Production is intelligence.
  assert.equal(measures(war, powers, {since: 0, secret: true}).some(r => r.short === 'replacements'), false)
  assert.equal(measures(war, powers, {since: null, secret: false}).at(-1).ahead, null)
  assert.equal(warKey({sides: {xenon: 1, argon: 1}}), warKey(war))
  assert.equal(standing({sides: {argon: side(), xenon: side()}}, measures({sides: {argon: side(), xenon: side()}}, {}, {since: 0})), 'Nothing separates them yet')
})

test('fleet counts are compared only when the difference is clear', () => {
  assert.equal(change(power({combat: [100, 0, 0, 0], earlier: 102}), 3600), '')
  assert.match(change(power({combat: [100, 0, 0, 0], earlier: 150}), 3600), /^About 50 fewer than at 1:00|^About 50 fewer than at 01:00/)
  assert.equal(change(power({combat: [100, 0, 0, 0], earlier: null}), null), '')
  assert.equal(change(power({combat: null}), 3600), '')
  assert.equal(sizes([860, 241, 0, 64]), '64 XL · 241 M · 860 S')
  assert.deepEqual([0, 7, 14, 1175].map(rough), ['none seen', 'a few', 'about 10', 'about 1,000'])
})

test('opportunities leave out your enemies and your own stations', () => {
  const strategy = {foes: {xenon: 'all', argon: 'warships'}, needs: [need(), need({owner: 'xenon', code: 'X'}), need({owner: 'player', code: 'P'}),
    need({owner: 'argon', code: 'B', id: 'ice', ware: 'Ice', sector: 'Edge', credits: 9 * M}), need({code: 'C', sector: 'Edge', credits: M})]}
  const all = opportunities(strategy, {channel: '', sector: '', ware: ''})
  assert.deepEqual(all.rows.map(n => n.code), ['AAA-1', 'B', 'C'])
  assert.equal(all.hostile, 1)
  assert.deepEqual(all.wares.map(w => [w.id, w.credits, w.stations, w.units]), [['ice', 9 * M, 1, 10], ['ore', 6 * M, 2, 20]])
  assert.deepEqual(opportunities(strategy, {owner: 'teladi', sector: 'Edge', ware: 'ore'}).rows.map(n => n.code), ['C'])
})

test('trade filters combine, keep unrated places and count what each choice would leave', () => {
  const strategy = {foes: {xenon: 'all'}, needs: [need({units: 900}), need({code: 'B', id: 'cafe', ware: 'Café Beans', credits: 9 * M, units: 5000, sector: 'Edge', risk: 3}),
    need({code: 'C', owner: 'pioneers', credits: .2 * M, units: 7000, risk: .5}), need({code: 'X', owner: 'xenon', credits: 9 * M}), need({code: 'Y', owner: 'xenon', credits: .3 * M})]}
  const codes = filters => opportunities(strategy, filters).rows.map(n => n.code)
  assert.deepEqual(codes({credits: M}), ['AAA-1', 'B'])
  assert.deepEqual(codes({credits: M, units: 1000}), ['B'])
  assert.deepEqual(codes({search: 'cafe b'}), ['B'])
  assert.deepEqual(codes({search: 'ORE', owner: 'pioneers'}), ['C'])
  // A place without a rating is unknown, not dangerous. Only a known higher risk leaves the list.
  assert.deepEqual(codes({calm: true}), ['AAA-1', 'C'])
  const found = opportunities(strategy, {owner: 'teladi', credits: M})
  assert.deepEqual([found.total, found.hostile, found.rated], [3, 0, true])
  assert.equal(opportunities(strategy, {credits: M}).hostile, 1)
  assert.deepEqual(found.owners, {teladi: 2})
  assert.deepEqual(opportunities(strategy, {owner: 'teladi', sector: 'Edge'}).sectors, {Reef: 1, Edge: 1})
  assert.deepEqual(opportunities(strategy, {owner: 'teladi', sector: 'Edge'}).owners, {teladi: 1})
})

test('the directory finds every faction by name or code, but no label without a faction', () => {
  const known = {powers: {argon: power({sectors: 3}), khaak: power(), civilian: power(), player: power(), scaleplate: power()}, organization: 'Free Frontier',
    factions: [{id: 'argon'}, {id: 'teladi'}], owners: {Reef: 'argon', Void: 'ownerless', Edge: 'pioneers'}}
  assert.deepEqual(directory(known), {major: ['argon', 'teladi'], other: ['khaak', 'scaleplate', 'pioneers', 'player']})
  const find = query => { const {major, other} = directory(known, query); return [...major, ...other] }
  assert.deepEqual(find('khaak'), ['khaak'])
  assert.deepEqual(find("Kha'"), ['khaak'])
  assert.deepEqual(find('TEL'), ['teladi'])
  assert.deepEqual(find('segaris'), ['pioneers'])
  assert.deepEqual(find('free fr'), ['player'])
  assert.deepEqual(find('nobody at all'), [])
  // An exact code goes first.
  assert.equal(directory({...known, powers: {...known.powers, scavenger: power({sectors: 9})}}, 'sca').other[0], 'scaleplate')
})

test('economies are ranked by the chosen figure', () => {
  const powers = {argon: power({traders: 50, short: {stations: 1, credits: 5, wares: []}}), teladi: power({traders: 90, short: {stations: 1, credits: 2, wares: []}}),
    boron: power({built: made(3, 70)}), khaak: power({traders: 1}), xenon: power({traders: null})}
  assert.deepEqual(economies(powers, 'short').map(([id]) => id), ['argon', 'teladi', 'boron'])
  assert.deepEqual(economies(powers, 'traders').map(([id]) => id), ['teladi', 'argon', 'boron'])
  assert.deepEqual(economies(powers, 'built').map(([id]) => id)[0], 'boron')
})

test('relations are partial: smaller factions have none to show', () => {
  const factions = [{id: 'argon', relations: {xenon: 'W', antigone: 'A', teladi: 'N'}}, {id: 'xenon', relations: {}}, {id: 'antigone', relations: {}}, {id: 'teladi', relations: {}}]
  const bonds = Object.fromEntries(ties('argon', factions, {argon: {xenon: -30, teladi: 0}}))
  assert.deepEqual(Object.values(bonds).flat().sort(), ['Antigone', 'Teladi (0)', 'Xenon (-30)'])
  assert.equal(ties('khaak', factions, {}), null)
  assert.equal(title('argon'), 'Argon')
  assert.notEqual(title('scaleplate'), 'scaleplate')
})

function harness(state) {
  const page = testPage(state)
  let secret = false, opened = null
  page.panel = pagesPanel({...page.tools, openProfile: id => { opened = id }, intentions: () => [['argon', 'Preparing to invade Reef']], hidden: () => secret, holder: () => 'argon',
    pickSector() {}, openWar: key => { opened = key }, openPage: (...args) => { opened = args.join('/') },
    operator: () => state.trade.owner || state.channel, pickOperator: id => { state.trade = {...state.trade, owner: id} }})
  // Everything a page writes: its list and what is open beside it.
  const parts = ['pageSummary', 'pageList', 'pageTop', 'pageRest']
  return Object.assign(page, {hide: on => { secret = on }, opened: () => opened, whole: () => parts.map(page.read).join(' '), everywhere: () => parts.flatMap(page.nodes),
    details: () => page.read('pageTop') + ' ' + page.read('pageRest')})
}
const pageState = extra => ({channel: '', hours: '2', layer: 'strength', profile: null, pageSector: '', pageRank: 'short', picks: {}, directory: false, search: '', menus: false,
  trade: {search: '', ware: '', owner: '', credits: 0, units: 0, calm: false}, views: {strength: 'fleets', supply: 'stations'}, ...extra})
const strategy = (page, extra = {}) => ({page, since: 3600, surveyed: 7060, compared: 4060, foes: {khaak: 'all'}, standings: 7000, rated: true,
  powers: {argon: power({combat: [8, 0, 1, 0], traders: 412, built: made(4, 60 * M), received: made(5, 80 * M), replaced: [80, 100, 0], lost: {...power().lost, combat: 6, combatCredits: 100 * M}}),
    khaak: power({combat: [66, 53, 0, 0], supplied: false})}, ...extra})
const frame = s => ({run: 'r', hours: 2, time: 7200, factions: [{id: 'argon', relations: {}}], scores: {}, owners: {Reef: 'argon'}, plans: [], strategy: s})

const factorySurvey = {source:'survey', time:7140, owners: {
  boron:{sites:2,products:{hullparts:{counts:[9,13,0,0,0],missing:{refinedmetals:13}},
    refinedmetals:{counts:[6,0,0,0,0],missing:{}}}},
  argon:{sites:1,products:{khaakscrapmetal:{counts:[25,0,1,2,1],missing:{}}}}
}}

test('trade balance keeps the selected faction’s perspective on both sides of a deal', () => {
  const pairs = [['argon','scavenger',2,550,0],['scavenger','argon',1,100,0],['teladi','argon',1,30,1],
    ['argon','argon',1,900,0],['boron','argon',0,0,2]]
  const all = balances(pairs,'')
  assert.deepEqual(all[0],{id:'argon',sold:550,bought:130,trades:4,net:420})
  assert.equal(all.reduce((n,r)=>n+r.net,0),0)
  assert.equal(all.length,3)
  assert.deepEqual(balances(pairs,'argon')[0],{id:'scavenger',sold:550,bought:100,trades:3,net:450})
  assert.equal(balances(pairs,'scavenger')[0].net,-450)
  assert.deepEqual(balances(pairs,'boron'),[])
})

test('the balance page compares every faction and opens the partners of one', t => {
  withDocument(t)
  const pairs=[['argon','boron',1,160,1],['boron','teladi',1,400,0]], page = harness(pageState({layer:'balance'}))
  const draw = () => page.panel.draw(frame(strategy('balance',{market:{sales:{first:3600,through:7200,pairs}}})))
  draw()
  assert.match(page.read('pageSummary'),/560 Cr traded between factions/)
  assert.match(page.read('pageList'),/Queendom of Boron 160 400 \+240 2.*Teladi Company 400 0 −400 1.*Argon Federation 0 160 \+160 1/)
  assert.match(page.details(),/Queendom of Boron 240 Cr more sold than bought.*Trading partners.*Teladi Company 0 400.*Argon Federation 160 0/)
  assert.match(page.details(),/1 delivery excluded for missing prices/)
  page.row('pageList','balance/teladi').click()
  draw()
  assert.match(page.details(),/400 Cr more bought than sold/)
  assert.equal(page.panel.subject(),'teladi')
  page.hide(true)
  draw()
  assert.doesNotMatch(page.whole(),/\d Cr/)
})

test('trade bars show the unrounded net, including equal and near-equal gross amounts', t => {
  withDocument(t)
  const page = harness(pageState({layer:'balance'}))
  const draw = market => page.panel.draw(frame(strategy('balance',{market})))
  draw(null)
  assert.match(page.read('pageSummary'), /Updating trade balance/)
  draw({sales:{pairs:[]}})
  assert.match(page.read('pageSummary'), /No trade recorded/)
  draw({sales:{pairs:[['argon','boron',1,212647948],['boron','argon',1,198287022],
    ['argon','teladi',1,300],['teladi','argon',1,300]]}})
  const widths = id => page.row('pageList','balance/'+id).children.find(cell => cell.className === 'bar')
    .children[0].children.map(side => side.children[0].style.width)
  assert.deepEqual(widths('boron'), ['max(2px,100%)', '0'])
  assert.deepEqual(widths('argon'), ['0', 'max(2px,100%)'])
  assert.deepEqual(widths('teladi'), ['0', '0'])
  assert.match(page.read('pageList'), /212.6M 198.3M −14.4M/)
  assert.match(page.row('pageList','balance/boron').title, /Balance -14,360,926 Cr/)
})

test('trade balance explains average prices and limits missing deliveries to the current selection', () => {
  const sales = {first:3600,through:7200,gap:true,pairs:[['argon','boron',1,160,1],['teladi','terran',0,0,2]]}
  assert.match(balanceScope(sales,'',2), /Estimated at average ware prices · 01:00–02:00 · 3 deliveries excluded.*Incomplete records/)
  assert.match(balanceScope(sales,'boron',2), /1 delivery excluded for missing prices/)
  assert.doesNotMatch(balanceScope(sales,'split',2), /excluded/)
})

test('supply groups reported stock gaps by ware, independently of sales', () => {
  const stock=[['argon','ore','Ore',3,200],['boron','ore','Ore',1,400],['argon','ice','Ice',1,300]]
  assert.deepEqual(demand(stock,'')[0],{id:'ore',name:'Ore',sites:4,value:600,largest:400,owner:'boron'})
  assert.equal(demand(stock,'argon')[0].id,'ice')
})

test('makers counts the lines of a ware and what the waiting ones are short of', () => {
  const made = makers(factorySurvey)
  assert.deepEqual([made.get('hullparts').total, made.get('hullparts').inputs, made.get('hullparts').owners.map(o => o.id)], [22, [['refinedmetals', 13]], ['boron']])
  assert.equal(makers(null).size, 0)
})

test('factory rankings default to all lines while product details lead with waiting lines', () => {
  const rows = factories(factorySurvey)
  assert.deepEqual(rows.map(r => [r.id,r.total]), [['argon',29],['boron',28]])
  assert.deepEqual(rows[1].counts,[15,13,0,0,0])
  assert.equal(rows[1].products[0].ware,'hullparts')
  assert.equal(rows[0].products[0].title,'Allographyne Fragments')
  assert.equal(factories(factorySurvey,'argon',{khaakscrapmetal:'Fragments'})[0].products[0].title,'Fragments')
})

test('each factory status ranks by count, then total lines and name, including factions with zero', () => {
  const entry = counts => ({sites:1, products:{water:{counts, missing:{}}}})
  const reading = {owners:{
    teladi:entry([10,0,2,0,1]), boron:entry([10,0,2,0,1]), argon:entry([3,7,0,6,0]),
    split:entry([0,6,8,0,4]), terran:entry([1,0,0,0,9])
  }}
  const order = rank => factories(reading,'',{},rank).map(r=>r.id)
  assert.deepEqual(order('total'),['split','argon','boron','teladi','terran'])
  assert.deepEqual(order('run'),['boron','teladi','argon','terran','split'])
  assert.deepEqual(order('wait'),['argon','split','boron','teladi','terran'])
  assert.deepEqual(order('full'),['split','boron','teladi','argon','terran'])
  assert.deepEqual(order('paused'),['argon','split','boron','teladi','terran'])
  assert.deepEqual(order('other'),['terran','split','boron','teladi','argon'])
})

test('all lines fill the summary while faction bars share a scale independent of the filter', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies'}))
  const data = frame(strategy('economies',{gaps:{}, resources:{}, factories:factorySurvey}))
  const lengths = id => page.nodes(id).filter(n=>n.className==='track' && n.children.length).map(n=>
    Math.round(n.children.reduce((length,part)=>length+parseFloat(part.style.width),0)*100)/100)
  page.panel.draw(data)
  assert.deepEqual(lengths('pageSummary'), [100])
  assert.deepEqual(lengths('pageList'), [100,96.55])
  assert.match(page.read('pageSummary'), /Running 40.*Needs inputs 13.*Storage full 1.*Paused 2.*Other 1/)
  const menu = page.$('factoryRank')
  assert.equal(menu.value,'total')
  assert.equal(page.read('factoryRank'),'Total lines Running Needs inputs Storage full Paused Other')
  assert.equal(page.$('factorySort').hidden,false)
  page.$('pageList').scrollTop = 100
  menu.value = 'wait'
  menu.onchange()
  page.panel.draw(data)
  assert.equal(page.$('pageList').scrollTop,0)
  assert.match(page.read('pageList'),/Queendom of Boron 15 of 28 13 .*Argon Federation 25 of 29 0 /)
  assert.deepEqual(lengths('pageList'), [96.55,100])
  assert.deepEqual(lengths('pageSummary'), [100])
  // Sorting by another status shows its count.
  menu.value = 'paused'
  menu.onchange()
  page.panel.draw(data)
  assert.match(page.read('pageList'),/^Faction Factory lines Running Paused .*Argon Federation 25 of 29 2 /)
  menu.value = 'wait'
  menu.onchange()
  page.state.views.economies = 'resources'
  page.panel.draw(frame(strategy('economies',{gaps:{}, resources:{state:'waiting',wares:[],volumes:[],owners:{}}, factories:factorySurvey})))
  assert.equal(page.$('factorySort').hidden,true)
  page.state.views.economies = 'factories'
  page.state.channel='boron'
  page.panel.draw(data)
  assert.equal(menu.value,'wait')
  assert.deepEqual(lengths('pageList'), [96.55])
  assert.match(page.read('pageSummary'), /40 of 57 factory lines are running/)
})

test('recycling is one production line and its feedstock is separate from mined cargo', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies',views:{economies:'factories'}}))
  const factories={time:7199,source:'survey',owners:{scavenger:{sites:2,products:{
    scraprecycler:{counts:[9,0,0,0,0],missing:{}}}}}}
  const resources={state:'ready',finished:7199,wares:['energycells','ore','silicon','ice','hydrogen','helium','methane','scrapmetal'],
    volumes:[1,10,10,8,6,6,6,10],owners:{scavenger:{rates:[837000,0,0,0,0,0,0,20250],produced:1811940,
      gaps:Array.from({length:8},(_,i)=>i===7?[1,42]:[0,0])}}}
  const data=frame(strategy('economies',{gaps:{},resources,factories}))
  page.panel.draw(data)
  assert.match(page.read('pageSummary'),/9 of 9 factory lines are running/)
  assert.equal(page.row('pageList','industry/scavenger').title,'Scrap recycling · Hull Parts and Claytronics')
  page.state.views.economies='resources'
  page.panel.draw(data)
  assert.match(page.read('pageList'),/Riptide Rakers 837,000 0 0 – Scrap Metal · 1 site/)
  assert.deepEqual(totals(resources.owners.scavenger.rates,resources.volumes),[837000,0,0])
  assert.match(page.details(),/It recycles scrap.*Scrap Metal 20,250 an hour 42 units short at 1 site.*Energy Cells produced 1,811,940 an hour.*Production minus use 974,940 an hour/)
})

test('economies opens on factories, links to the right input and respects intelligence', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies'}))
  const data = frame(strategy('economies',{gaps:{}, resources:{}, factories:factorySurvey}))
  page.panel.draw(data)
  assert.match(page.read('pageSummary'),/40 of 57 factory lines are running Refined Metals is the most common gap\. 13 of 13 waiting lines are at sites short of it/)
  assert.match(page.read('pageList'),/Queendom of Boron 15 of 28 13 Refined Metals · 13/)
  assert.match(page.details(),/Argon Federation No lines waiting for inputs/)
  page.row('pageList','industry/boron').click()
  page.panel.draw(data)
  assert.match(page.details(),/13 of 28 lines are waiting.*Biggest problem Refined Metals Short at sites with 13 waiting lines: Hull Parts 13 Own Refined Metals lines: 6 of 6 running/)
  page.find('pageRest', s=>s==='Stations short of it').click()
  assert.equal(page.opened(),'supply/boron/refinedmetals')
  assert.equal(page.panel.ware('refinedmetals'),'Refined Metals')
  page.hide(true)
  page.panel.draw(data)
  assert.equal(page.$('pageViews').hidden,true)
  assert.equal(page.$('factorySort').hidden,true)
  assert.doesNotMatch(page.whole(),/Hull Parts|Refined Metals|13 |Factory survey/)
})

test('factory details group the same input across products and change the buyer search with the selection', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies'}))
  const products = {
    medicalsupplies:{counts:[16,15,0,0,0],missing:{sunriseflowers:15}},
    nostropoil:{counts:[17,11,0,0,0],missing:{sunriseflowers:10,spices:1}},
    claytronics:{counts:[5,13,0,0,0],missing:{microchips:10,quantumtubes:3}},
    sunriseflowers:{counts:[13,1,0,0,0],missing:{}}
  }
  const factories = {source:'survey',time:7199,owners:{teladi:{sites:20,products}}}
  const draw = () => page.panel.draw(frame(strategy('economies',{gaps:{},resources:{},factories})))
  draw()
  const inputs = () => page.nodes('pageRest').map(n=>n.dataset.key).filter(k=>k?.startsWith('input/'))
  assert.match(page.details(),/40 of 91 lines are waiting 20 sites · 51 running.*Biggest problem Sunrise Flowers.*25 waiting lines: Medical Supplies 15 Nostrop Oil 10 Own Sunrise Flowers lines: 13 of 14 running/)
  assert.deepEqual(inputs(),['input/microchips','input/quantumtubes','input/spices'])
  assert.doesNotMatch(page.details(),/Claytronics/)
  const shares = () => page.nodes('pageRest').filter(n=>n.className==='track bare').map(n=>Math.round(parseFloat(n.children[0].style.width)))
  assert.deepEqual(shares(),[100,67,40,12,4])
  page.row('pageRest','input/quantumtubes').click()
  draw()
  assert.match(page.details(),/Also short Quantum Tubes Short at sites with 3 waiting lines: Claytronics 3 No lines of its own make this/)
  assert.deepEqual(inputs(),['input/sunriseflowers','input/microchips','input/spices'])
  page.find('pageRest',s=>s==='Stations short of it').click()
  assert.equal(page.opened(),'supply/teladi/quantumtubes')
  delete products.claytronics.missing.quantumtubes
  draw()
  assert.match(page.details(),/Biggest problem Sunrise Flowers/)
})

test('a long factory roster stays bounded and a save distinguishes a known missing input from an unknown cause', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies',channel:'boron'}))
  const products = Object.fromEntries(Array.from({length:32},(_,i)=>['product'+i,
    {counts:[0,1,0,0,0],missing:{water:1}}]))
  const factories = {source:'save',time:7199,owners:{boron:{sites:1,products}}}
  const draw = () => page.panel.draw(frame(strategy('economies',{gaps:{},resources:{},factories})))
  draw()
  assert.equal(page.nodes('pageRest').filter(n=>n.className==='gauge').length,5)
  assert.match(page.details(),/Water 32 waiting lines are missing it:.*28 other products 28/)
  assert.doesNotMatch(page.details(),/Next in line/)
  factories.owners.boron.products={water:{counts:[1,1,0,0,0],missing:{}}}
  draw()
  assert.match(page.details(),/No specific input shortage/)
  assert.doesNotMatch(page.details(),/Stations short of it/)
  factories.owners.boron.products.water.counts=[1,0,0,0,0]
  draw()
  assert.match(page.details(),/No lines waiting for inputs/)
  assert.doesNotMatch(page.details(),/No specific input shortage|Stations short of it/)
})

test('resources combine cargo by volume, keep cells separate and avoid bogus growth from zero', () => {
  assert.deepEqual(totals([42,1,2,3,4,5,6],[9,10,10,8,6,6,6]),[42,54,90])
  assert.equal(totals(null,[]),null)
  assert.deepEqual([difference(3,null),difference(3,0),difference(0,0),difference(3,2),difference(0,2)],
    ['','Started','','+50%','-100%'])
})

test('resources distinguish a stock gap with unknown use from a current survey', t => {
  withDocument(t)
  const page = harness(pageState({layer:'economies',views:{economies:'resources'}}))
  const resources = {state:'waiting',wares:['energycells'],volumes:[1,10,10,8,6,6,6],owners:{
    boron:{rates:null,gaps:[[1,5]]}}}
  const data = frame(strategy('economies',{gaps:{},resources}))
  page.panel.draw(data)
  assert.match(page.read('pageSummary'),/No current rates/)
  assert.match(page.read('pageList'),/Queendom of Boron — — — – Energy Cells · 1 site/)
  assert.match(page.details(),/No current reading.*Energy Cells No reading 5 units short at 1 site/)
  Object.assign(resources,{state:'ready',finished:7110,stations:1220,skipped:1})
  resources.owners.boron.rates=[100,0,0,0,0,0,0]
  page.panel.draw(data)
  assert.match(page.read('pageSummary'),/1,220 stations surveyed, 1 site skipped/)
  assert.match(page.read('pageList'),/Queendom of Boron 100 0 0/)
  assert.match(page.details(),/Latest survey/)
  resources.owners.boron = {rates:[0,0,0,0,0,0,0],previous:[100,0,0,0,0,0,0],gaps:[[0,0]]}
  page.panel.draw(data)
  assert.match(page.read('pageList'),/-100%/)
  assert.match(page.details(),/Period average/)
  page.hide(true)
  page.panel.draw(data)
  assert.doesNotMatch(page.whole(),/an hour|Energy Cells/)
})

test('a page never draws from the figures of another page', t => {
  withDocument(t)
  const page = harness(pageState())
  assert.equal(page.panel.draw(frame(strategy('strength', {fleet: {started: 7000, finished: 7060, sectors: {Reef: {argon: [8, 0, 1, 0]}}}}))), true)
  assert.match(page.read('pageSummary'), /About 128 combat ships/)
  page.state.layer = 'wars'
  assert.equal(page.panel.draw(frame(strategy('strength', {fleet: null}))), false)
  assert.match(page.read('pageSummary'), /Waiting for data/)
  assert.equal(page.panel.draw(frame(strategy('wars', {wars: []}))), true)
  assert.match(page.read('pageList'), /No confirmed losses between factions/)
  page.panel.draw(waiting())
  assert.match(page.read('pageSummary'), /^\s*Loading the latest reports…\s*$/)
  page.panel.draw(waiting('game'))
  assert.match(page.read('pageSummary'), /Load a save to start receiving news\./)
})

test('an expired survey reads as old, not as missing, and leaves the replacement rates', t => {
  withDocument(t)
  const page = harness(pageState()), gone = {fleet: null, surveyed: null, compared: null}
  const blind = Object.fromEntries(Object.entries(strategy('strength').powers).map(([id, p]) => [id, {...p, combat: null, traders: null}]))
  page.panel.draw(frame(strategy('strength', {...gone, powers: blind, lastSurvey: null})))
  assert.match(page.read('pageSummary'), /No fleet survey yet.*The first one takes/)
  page.panel.draw(frame(strategy('strength', {...gone, powers: blind, lastSurvey: 3600})))
  assert.match(page.read('pageSummary'), /Last fleet survey is too old.*finished at 0?1:00, more than an hour ago/)
  assert.doesNotMatch(page.read('pageSummary'), /first one/)
  page.state.views.strength = 'replacement'
  page.panel.draw(frame(strategy('strength', {...gone, powers: blind, lastSurvey: 3600})))
  assert.match(page.read('pageList'), /Argon Federation 80% 6 100M/)
  Object.assign(page.state, {layer: 'supply', views: {supply: 'factions'}})
  page.panel.draw(frame(strategy('supply', {...gone, powers: blind, lastSurvey: 3600, needs: []})))
  assert.match(page.details(), /Trade fleet No recent survey/)
  page.state.profile = 'argon'
  page.panel.draw({...frame(strategy('profile', {...gone, powers: blind, lastSurvey: 3600, wars: [], changes: []})), profile: 'argon', profileReports: []})
  assert.match(page.read('pageList'), /Combat ships No survey since 0?1:00.*Trade fleet No survey since 0?1:00/)
})

test('hidden intelligence removes sizes, production and positions', t => {
  withDocument(t)
  const page = harness(pageState()), data = frame(strategy('strength', {fleet: {started: 7000, finished: 7060, sectors: {Reef: {argon: [8, 0, 1, 0]}}}}))
  page.panel.draw(data)
  assert.match(page.read('pageList'), /Argon Federation 9 – 1 – 8/)
  assert.match(page.details(), /53 M · 66 S/)
  // The map shows the ships of the open faction.
  assert.equal(page.panel.reading('Reef'), null)
  page.row('pageList', 'argon').click()
  page.panel.draw(data)
  assert.ok(page.panel.reading('Reef'))
  page.hide(true)
  page.panel.draw(data)
  assert.doesNotMatch(page.whole(), /1 L · 8 S|\b119\b|\b9\b/)
  assert.match(page.read('pageList'), /a few.*about 100|about 100.*a few/)
  assert.equal(page.panel.reading('Reef'), null)
  page.state.views.strength = 'replacement'
  page.panel.draw(data)
  assert.doesNotMatch(page.whole(), /M Cr|%/)
  Object.assign(page.state, {layer: 'supply', pageRank: 'built', views: {supply: 'factions'}})
  page.panel.draw(frame(strategy('supply', {needs: []})))
  assert.doesNotMatch(page.whole(), /60M|412/)
  page.state.profile = 'argon'
  page.panel.draw({...frame(strategy('profile', {wars: [], changes: []})), profile: 'argon', profileReports: [{id: 1, title: 'Contested', tag: 'Contest'}]})
  assert.doesNotMatch(page.whole(), /60M Cr|80M Cr|80%|1 L|Preparing to invade|Contested/)
  assert.match(page.read('pageList'), /Hidden with intelligence/)
})

test('a smaller faction gets a partial profile that names the gaps', t => {
  withDocument(t)
  const page = harness(pageState({profile: 'khaak'}))
  page.panel.draw({...frame(strategy('profile', {wars: [], changes: []})), profile: 'khaak', profileReports: []})
  const text = page.read('pageList')
  assert.match(text, /About 119/)
  assert.match(text, /No shipyard deliveries on record/)
  assert.match(text, /Attacks you on sight/)
  assert.match(text, /Not available\. GalNet News reads relations between 1 major factions only/)
  assert.match(text, /Trade fleet None seen in the last survey/)
  assert.doesNotMatch(text, /Production/)
  assert.doesNotMatch(page.whole(), /Only news about them/)
  page.state.profile = 'boron'
  page.panel.draw({...frame(strategy('profile', {wars: [], changes: []})), profile: 'boron', profileReports: []})
  assert.match(page.read('pageList'), /Combat ships None seen in the last survey.*Lost No combat ships/)
})

test('replacement only compares combat losses and deliveries, and the details open the profile', t => {
  withDocument(t)
  const page = harness(pageState({views: {strength: 'replacement', supply: 'stations'}}))
  page.panel.draw(frame(strategy('strength', {fleet: {started: 7000, finished: 7060, sectors: {}}})))
  assert.match(page.read('pageList'), /Argon Federation 80% 6 100M 5 80M/)
  assert.doesNotMatch(page.read('pageList'), /60M/)
  assert.match(page.details(), /80% of its losses replaced Lost 6 combat ships worth 100M Cr Delivered 5 combat ships worth 80M Cr Own shipyards 4 ships built, worth 60M Cr/)
  page.find('pageRest', text => text === 'Faction profile').click()
  assert.equal(page.opened(), 'argon')
  page.state.pageSector = 'Reef'
  page.panel.draw(frame(strategy('strength', {fleet: {started: 7000, finished: 7060, sectors: {Reef: {argon: [8, 0, 1, 0]}}}})))
  assert.equal(page.read('pageViews'), '')
  assert.match(page.read('pageSummary'), /About 9 combat ships here/)
})

test('trade opportunities are labelled as estimates', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'supply'}))
  page.panel.draw(frame(strategy('supply', {gaps: {}, needs: [need(), need({code: 'B', risk: 2, sector: 'Edge'})]})))
  assert.match(page.read('pageSummary'), /Estimated at average prices\. Check the offer.*“Not rated” means too few losses on record\. It does not mean safe/)
  const about = page.nodes('pageSummary').find(n => n.className === 'about')
  assert.match(about.children.join(' '), /does not read real buy offers.*1 of 2 are in sectors with enough data/)
  // The reason for a missing rating is on the row itself and in its details.
  assert.match(page.read('pageList'), /Smelter Reef 10 Not rated.*Smelter Edge 10 2×/)
  assert.deepEqual(page.nodes('pageList').filter(n => n.className === 'tr').map(n => n.title), ['Insufficient risk data', '2× the average risk'])
  assert.match(page.details(), /Risk there Insufficient risk data/)
  assert.equal(page.panel.focus(), 'Reef')
  page.row('pageList', 'B/ore').click()
  page.panel.draw(frame(strategy('supply', {gaps: {}, needs: [need(), need({code: 'B', risk: 2, sector: 'Edge'})]})))
  assert.match(page.details(), /Risk there 2× the average risk/)
  assert.match(page.panel.reading('Reef').text, /1 shortage worth 5M Cr/)
})

test('trade filters apply before the row limit and to the totals, the wares and the map', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'supply'})), data = frame(strategy('supply', {gaps: {}, needs: [
    ...Array.from({length: 70}, (_, i) => need({code: 'N' + i})), need({code: 'LAST', id: 'ice', ware: 'Ice', sector: 'Edge', credits: M, owner: 'argon'})]}))
  page.panel.draw(data)
  assert.match(page.read('pageSummary'), /71 open shortages/)
  assert.match(page.read('pageList'), /11 smaller ones not shown\. Narrow the list/)
  assert.ok(page.panel.reading('Reef'))
  page.$('pageSearch').value = ' ice '
  page.$('pageSearch').oninput()
  assert.deepEqual([page.state.trade.search, page.state.trade.ware], ['ice', ''])
  page.panel.draw(data)
  assert.match(page.read('pageSummary'), /1 of 71 open shortages/)
  assert.match(page.details(), /Ice Smelter \(LAST\) in Edge/)
  assert.equal(page.panel.reading('Reef'), null)
  assert.ok(page.panel.reading('Edge'))
  page.state.views.supply = 'wares'
  page.panel.draw(data)
  assert.doesNotMatch(page.read('pageList'), /Ore/)
  page.state.trade = {...page.state.trade, search: '', calm: true}
  page.panel.draw(data)
  page.row('pageList', 'ware/ice').click()
  page.panel.draw(data)
  page.find('pageRest', text => text === 'All 1 station by value').click()
  assert.deepEqual([page.state.trade.search, page.state.trade.ware, page.panel.ware('ice'), page.state.views.supply], ['', 'ice', 'Ice', 'stations'])
  page.state.trade = {...page.state.trade, calm: false}
  // A menu keeps a choice that no longer matches anything.
  page.state.trade = {...page.state.trade, owner: 'boron'}
  page.panel.draw(data)
  assert.match(page.read('pageList'), /Nothing matches all of these filters/)
  assert.match(page.read('tradeOwner'), /Any operator.*Argon Federation \(1\).*Queendom of Boron \(0\)/)
  assert.equal(page.$('tradeCalm').hidden, true)
})

test('the directory hides exact fleets with intelligence and opens profiles', t => {
  withDocument(t)
  const page = harness(pageState({directory: true})), data = frame(strategy('factions'))
  page.panel.draw(data)
  assert.match(page.read('pageList'), /Major factions Argon Federation ARG .*9 .*Smaller groups Kha'ak KHK .*119 Attacks you on sight/)
  page.hide(true)
  page.panel.draw(data)
  assert.doesNotMatch(page.read('pageList'), /\b119\b|\b9\b/)
  assert.match(page.read('pageList'), /ARG None a few.*KHK None about 100/)
  page.state.search = 'arg'
  page.panel.draw(data)
  assert.match(page.read('pageSummary'), /1 match/)
  page.find('pageList', text => text.includes('Argon')).click()
  assert.equal(page.opened(), 'argon')
})

test('a profile leads with four figures and opens the page behind each section', t => {
  withDocument(t)
  const page = harness(pageState({profile: 'argon'})), short = {stations: 2, credits: 5 * M, wares: [['Ore', 5 * M]]}
  const base = strategy('profile'), powers = {...base.powers, argon: {...base.powers.argon, short, gained: 1}}
  const lines = {fleetTrend: {times: [0, 3600, 7060], values: {argon: [12, null, 9]}}, shortTrend: {times: [3600, 3900, 7200], values: {argon: [M, null, 5 * M]}}}
  const data = {...frame({...base, powers, ...lines, wars: [], changes: []}), profile: 'argon', profileReports: []}
  page.panel.draw(data)
  assert.match(page.read('pageSummary'), /Sectors 1 Gained 1 Combat fleet 9.*Shortages 5M Cr.*At 2 stations Fighting Nobody/)
  assert.equal(page.nodes('pageSummary').filter(n => n.className === 'spark').length, 2)
  assert.equal(page.nodes('pageList').filter(n => n.className === 'plot').length, 2)
  assert.match(page.read('pageList'), /Gaps mark incomplete station readings/)
  for (const [text, target] of [['What its stations need', 'supply/argon'], ['Its fleets on the map', 'strength/argon'], ['Its losses by sector', 'losses/argon'], ['Its factories', 'economies/argon'], ['Its trade balance', 'balance/argon']]) {
    page.find('pageList', t => t.includes(text)).click()
    assert.equal(page.opened(), target)
  }
  page.hide(true)
  page.panel.draw(data)
  assert.equal(page.nodes('pageSummary').filter(n => n.className === 'spark').length, 1)
  assert.equal(page.nodes('pageList').filter(n => n.className === 'plot').length, 1)
  assert.doesNotMatch(page.read('pageList'), /fleets on the map|factories|trade balance|1 L · 8 S/)
  // Nobody can sell to a faction that shoots on sight.
  page.hide(false)
  page.panel.draw({...data, strategy: {...data.strategy, foes: {argon: 'all'}}})
  assert.equal(page.find('pageList', t => t.includes('What its stations need')), undefined)
})

test('lines appear beside current totals only', t => {
  withDocument(t)
  const trend = {times: [3600, 7200], values: {argon: [8, 9]}}
  const page = harness(pageState()), sparks = () => page.nodes('pageList').filter(n => n.className === 'spark').length
  page.panel.draw(frame(strategy('strength', {fleetTrend: trend, fleet: {started: 7000, finished: 7060, sectors: {}, docked: true}})))
  assert.equal(sparks(), 1)
  assert.match(page.read('pageSummary'), /starts at zero and has its own scale/)
  page.hide(true)
  page.panel.draw(frame(strategy('strength', {fleetTrend: trend, fleet: {started: 7000, finished: 7060, sectors: {}, docked: true}})))
  assert.equal(sparks(), 0)
  page.hide(false)
  Object.assign(page.state, {layer: 'supply', pageRank: 'short', views: {supply: 'factions'}})
  page.panel.draw(frame(strategy('supply', {needs: [], shortTrend: trend})))
  assert.equal(sparks(), 1)
  assert.match(page.read('pageSummary'), /starts at zero and has its own scale/)
})

test('a profile link opens and reveals a conflict below the first fifteen', t => {
  withDocument(t)
  const wars = Array.from({length: 20}, (_, i) => ({sides: {xenon: side({credits: M}), ['other' + i]: side()}, sectors: ['Edge']}))
  wars.push({sides: {argon: side({credits: 1}), holyorder: side()}, sectors: ['Reef']})
  const page = harness(pageState({profile: 'argon'}))
  page.panel.draw(frame(strategy('profile', {wars, changes: []})))
  page.find('pageList', text => text.includes('Holy Order')).click()
  assert.equal(page.opened(), 'argon+holyorder')
  Object.assign(page.state, {profile: null, layer: 'wars', picks: {wars: page.opened()}})
  const data = frame(strategy('wars', {wars}))
  page.panel.draw(data)
  // The picked conflict joins the list above the first ones.
  assert.equal(page.nodes('pageList').filter(n => n.className === 'tr').length, 16)
  assert.equal(page.nodes('pageList').find(n => n.className === 'tr').dataset.key, 'argon+holyorder')
  assert.match(page.details(), /(Argon v Holy Order|Holy Order v Argon)/)
  assert.match(page.panel.reading('Reef').text, /(Argon and Holy Order|Holy Order and Argon)/)
  assert.equal(page.panel.reading('Edge'), null)
  page.find('pageList', text => text === 'Show 5 smaller conflicts').click()
  page.panel.draw(data)
  assert.equal(page.nodes('pageList').filter(n => n.className === 'tr').length, 21)
})

test('war map and sector filter include sectors outside the eight named in the detail', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'wars'}))
  const wars = [{sides: {argon: side(), xenon: side()}, sectors: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Reef']}]
  const data = frame(strategy('wars', {wars}))
  page.panel.draw(data)
  assert.ok(page.panel.reading('Reef'))
  page.state.pageSector = 'Reef'
  page.panel.draw(data)
  assert.match(page.read('pageSummary'), /1 conflict/)
  assert.match(page.details(), /And 1 other sector\./)
})

test('the factory map shows the stock gaps of the open faction, on its own scale', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'economies', channel: 'argon'}))
  const data = frame(strategy('economies', {resources: {}, factories: factorySurvey, gaps: {Reef: [8 * M, 3], Edge: [10 * M, 1]}, gapsByOwner: {argon: {Reef: [M, 1]}}}))
  page.panel.draw(data)
  assert.equal(page.panel.reading('Reef').size, 1)
  assert.match(page.panel.reading('Reef').text, /stations short of wares worth 1M Cr/)
  assert.equal(page.panel.reading('Edge'), null)
  page.state.channel = 'boron'
  page.panel.draw(data)
  assert.equal(page.panel.reading('Reef'), null)
})

test('hiding intelligence disables production and fleet ranking, even for a previously selected sort', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'supply', views: {supply: 'factions'}}))
  const powers = {
    boron: power({traders: 119, built: made(5, 5 * M), short: {stations: 1, credits: M, wares: []}}),
    argon: power({traders: 111, built: made(2, M), short: {stations: 1, credits: 2 * M, wares: []}}),
    xenon: power({built: made(6, 9 * M)})}
  const data = frame(strategy('supply', {powers, needs: []}))
  const lines = () => page.nodes('pageList').filter(n => n.className === 'tr')
  for (const rank of ['built', 'traders']) {
    page.state.pageRank = rank
    page.hide(true)
    page.panel.draw(data)
    assert.equal(page.$('economySort').hidden, true)
    assert.deepEqual(lines().map(n => n.dataset.key), ['argon', 'boron'])
    assert.deepEqual(page.nodes('pageList').filter(n => n.tag === 'i').map(n => n.style.width).filter(Boolean), ['100%', '50%'])
    assert.doesNotMatch(page.whole(), /111|119|built|Hidden|Xenon/i)
    page.hide(false)
    page.panel.draw(data)
    assert.equal(page.$('economySort').hidden, false)
    assert.equal(lines()[0].dataset.key, rank === 'built' ? 'xenon' : 'boron')
  }
})

test('the table says what one faction has, and a war gives each side what the other lost', t => {
  withDocument(t)
  const page = harness(pageState({layer: 'wars'}))
  const wars = [{sides: {argon: side({credits: 9 * M, combat: 3, combatCredits: 9 * M, capitals: 1}), xenon: side({credits: 2 * M, combat: 5, combatCredits: 2 * M})}, sectors: ['Reef'], losses: {Reef: [9 * M, 2 * M]}}]
  page.panel.draw(frame(strategy('wars', {wars})))
  assert.match(page.read('pageList'), /Xenon v Argon 2 of 2 9M 2M 3 – 5 1 – 0/)
  assert.match(page.details(), /9M Warships destroyed, Cr 2M 1 Capital ships destroyed 0.*Where they fought.*Reef 9M 2M/)
  assert.equal(page.panel.reading('Reef').id, 'xenon')
})

test('war circles compare each sector by its own losses, over every war fought there', () => {
  const wars = [{sides: {holyorder: side(), paranid: side()}, sectors: ['Claim', 'Vision'], losses: {Claim: [60 * M, 130 * M], Vision: [2 * M, 0]}},
    {sides: {paranid: side(), xenon: side()}, sectors: ['Vision', 'Edge'], losses: {Vision: [0, 5 * M]}}]
  const places = battlefields(wars)
  assert.deepEqual([...places].map(([name, p]) => [name, p.credits / M]), [['Claim', 190], ['Vision', 7], ['Edge', 0]])
  assert.deepEqual(places.get('Vision').wars.map(w => w.sides[1]), ['xenon', 'paranid'])
  // Each side is credited with what the other one lost.
  assert.deepEqual([places.get('Vision').by.xenon, places.get('Vision').by.paranid], [0, 7 * M])
})

test('a war lists the faction you follow first, otherwise the side that is ahead on more measures', () => {
  const war = {sides: {holyorder: side({credits: 110 * M}), paranid: side({credits: 290 * M})}}, ahead = (...ids) => ids.map(id => ({ahead: id}))
  assert.deepEqual(inOrder(war, ahead('holyorder', null, 'holyorder', 'paranid'), ''), ['holyorder', 'paranid'])
  assert.deepEqual(inOrder(war, ahead('holyorder'), 'paranid'), ['paranid', 'holyorder'])
  // With nothing to choose between them, the one that lost less comes first.
  assert.deepEqual(inOrder(war, [], 'xenon'), ['holyorder', 'paranid'])
  assert.equal(hazard(need()), 'Not rated')
  assert.equal(hazard(need({risk: 82, lost: 2})), '82×')
})

test('replacement bars keep a surplus apart from break-even', () => {
  const [full, more] = recovery(1.32), [even, none] = recovery(1)
  assert.equal(full[0], even[0])
  assert.ok(more[0] > 0 && none[0] === 0)
  assert.ok(recovery(20).reduce((n, [size]) => n + size, 0) <= 1 + 1e-9)
  assert.deepEqual(recovery(null), [])
})

test('the profit page shows income, spending and each station', t => {
  withDocument(t)
  const account = {sales: 22.8 * M, purchases: 6.4 * M, building: 12.5 * M, profit: 16.4 * M, rate: 8.2 * M, sold: [['Hull Parts', 9.8 * M], ['Ore', M]], bought: [['Methane', 1.4 * M]]}
  const profit = {...account, covered: 7200, begin: 0, step: 900, columns: Array.from({length: 8}, () => [2 * M, M]), names: {A: 'Alpha'},
    sites: {A: {profit: 10 * M, rate: 5 * M}, B: {profit: -M}, '': {profit: 2 * M}, C: {profit: 0}}, ships: {count: 1, credits: 8.4 * M}, lost: {count: 0, credits: 0}}
  const page = harness(pageState({layer: 'profit'})), draw = extra => page.panel.draw(frame(strategy('profit', {profit: {...profit, ...extra}})))
  draw()
  assert.match(page.read('pageSummary'), /\+8\.2M Cr\/h.*22\.8M Cr sold and 6\.4M Cr bought in the last 2 hours/)
  assert.match(page.read('pageList'), /every 15 minutes.*Station building 12\.5M Cr.*1 ship, 8\.4M Cr.*Ships lost None/)
  assert.match(page.details(), /Cr\/h Alpha 5M.*Ships without a station 2M.*B −1M.*Hull Parts 9\.8M.*Methane 1\.4M/)
  draw({covered: 300, rate: null})
  assert.match(page.read('pageSummary'), /Measuring your profit.*the last 5 minutes.*after 10 minutes/)
  draw({covered: 0})
  assert.match(page.read('pageSummary'), /No trade recorded yet/)
  assert.deepEqual(top(Array.from({length: 8}, (_, i) => ['w' + i, 1])).at(-1), ['Other', 3])
})
