import assert from 'node:assert/strict'
import test from 'node:test'
import {analyse, building, chain, money, rate, status, troubles} from './station.mjs'

const ware = (id, stock, target, more) => ({id, name: id[0].toUpperCase() + id.slice(1), stock, target, incoming: 0, made: false, price: 1, ...more})
const line = (makes, state, count, uses, missing = []) => ({makes: [makes], state, count, uses, missing})
const site = more => ({name: 'Plant', workers: 0, needed: 0, free: 1, capacity: 2, money: 0, lines: [], wares: [], build: null, ...more})
const plant = site({
  lines: [line('graphene', 'wait', 2, ['energy', 'methane'], ['methane']), line('graphene', 'run', 1, ['energy', 'methane']), line('hulls', 'run', 2, ['energy', 'graphene'])],
  wares: [ware('energy', 900, 1000), ware('methane', 20, 1000), ware('graphene', 120, 1000, {made: true}), ware('hulls', 400, 1000, {made: true})]})

test('a small station has resources, intermediate wares and products', () => {
  const found = analyse(plant)
  assert.deepEqual(found.columns.map(c => c.title), ['Resources', 'Made and used here', 'Products'])
  assert.deepEqual(Object.fromEntries(found.wares.map(w => [w.id, w.column])), {energy: 0, methane: 0, graphene: 1, hulls: 2})
  assert.deepEqual([found.running, found.total, found.big], [3, 5, false])
  assert.deepEqual(found.edges.filter(e => e.late), [{from: 'methane', to: 'graphene', late: true}])
})

test('the root cause is named once', () => {
  assert.deepEqual(troubles(plant, 3), [
    ['Graphene slowed down.', '2 of 3 lines wait for Methane. Nothing is on the way.'],
    ['Hulls could stop next.', 'Graphene stock is at 12% of its target.']])
  assert.deepEqual(status(plant), [['low', 'Waiting for Methane']])
  const deep = site({lines: [line('coolant', 'wait', 3, ['helium'], ['helium']), line('tubes', 'wait', 1, ['coolant'], ['coolant']), line('coils', 'wait', 1, ['tubes'], ['tubes'])],
    wares: [ware('helium', 0, 100, {incoming: 40}), ...['coolant', 'tubes', 'coils'].map(id => ware(id, 0, 100, {made: true}))]})
  assert.deepEqual(troubles(deep, 1), [['3 wares wait for Helium.', '5 lines wait for it, directly or further down the chain. 40 on the way.']])
  assert.deepEqual(analyse(deep).columns.map(c => c.title), ['Resources', 'Stage 1', 'Stage 2', 'Stage 3'])
})

test('a healthy station reports nothing', () => {
  const well = site({lines: [line('metals', 'run', 4, ['ore'])], wares: [ware('ore', 5, 10), ware('metals', 5, 10, {made: true})]})
  assert.deepEqual(troubles(well, 0), [])
  assert.deepEqual(status(well), [['', 'All lines running']])
})

test('full storage only matters when it stops the whole station', () => {
  const full = site({lines: [line('energy', 'full', 3, [])], wares: [ware('energy', 10, 10, {made: true})]})
  assert.deepEqual(troubles(full, 0), [['Storage is full.', 'Energy cannot be made until some is sold. No ship works for this station.']])
  assert.deepEqual(troubles(site({...full, lines: [...full.lines, line('ice', 'run', 1, [])]}), 0), [])
})

test('wares made from each other and unlisted wares do not break the chart', () => {
  const loop = analyse(site({lines: [line('a', 'run', 1, ['b', 'a']), line('b', 'run', 1, ['a', 'x'])], wares: [ware('a', 1, 0)]}))
  assert.deepEqual(loop.wares.map(w => w.id).sort(), ['a', 'b', 'x'])
  assert.ok(loop.wares.every(w => Number.isFinite(w.column)))
  assert.deepEqual([...chain(loop.edges, 'x').wares].sort(), ['a', 'b', 'x'])
  assert.deepEqual(analyse(site()).wares, [])
})

const need = (name, total, missing, stock, incoming) => ({id: name, name, total, missing, stock, incoming})
test('construction', () => {
  const parts = [{state: 'built', count: 2, name: 'Dock'}, {state: 'now', count: 1, name: 'Habitat'}, {state: 'plan', count: 2, name: 'Plant'}]
  const build = {wait: 'resources', progress: 0, money: 1, wanted: 2, placed: true, builder: '', parts, needs: [need('Hulls', 900, 0, 900, 0), need('Energy', 2000, 500, 1500, 500), need('Claytronics', 400, 214, 186, 60)]}
  const b = building(site({build}))
  assert.deepEqual([b.built, b.total], [2, 5])
  assert.deepEqual(b.needs.map(n => [n.name, n.have, n.short]), [['Claytronics', 186, 154], ['Energy', 1500, 0], ['Hulls', 900, 0]])
  assert.deepEqual(status(site({build})), [['build', 'Building 3 of 5, needs Claytronics']])
  assert.deepEqual(troubles(site({build}), 1), [['Building is on hold.', 'It needs 214 more Claytronics.']])
  assert.deepEqual(status(site({build: {...build, wait: 'start', needs: [], parts: parts.filter(p => p.state !== 'now')}})), [['build', '2 modules planned']])
  assert.equal(building(site({build: {...build, needs: [], parts: parts.slice(0, 1)}})), null)
})

test('amounts of money', () => {
  assert.deepEqual([money(5100000), money(-1250), rate(8.2e6), rate(0), rate(-3000)], ['5.1M', '−1.3K', '+8.2M Cr/h', '0 Cr/h', '−3K Cr/h'])
})
