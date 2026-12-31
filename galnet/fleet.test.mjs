import assert from 'node:assert/strict'
import test from 'node:test'
import {arrange, attacked, average, civil, clock, doing, endangered, fortresses, groupsOf, raids, remembered, signs, tone} from './fleet.mjs'

const item = (id, extra = {}) => ({id, name: id, size: 's', role: 'fight', hull: 100, shield: 100, hit: null, leader: '', group: 0, job: '', docked: false, command: '', action: '', ...extra})

test('sorts property into stations, fleets and unassigned ships', () => {
  const {sections} = arrange([item('LONE'), item('LEAD', {size: 'l'}), item('WING', {leader: 'LEAD', group: 1}), item('DEEP', {leader: 'WING', group: 1}),
    item('BASE', {size: 'station'}), item('MINER', {leader: 'BASE', group: 2}), item('LOST', {leader: 'GONE', group: 1})])
  assert.deepEqual(sections.map(([name, list]) => [name, list.map(e => [e.head.id, ...e.ships.map(s => s.id)])]), [
    ['Stations & Subordinates', [['BASE', 'MINER']]], ['Fleets', [['LEAD', 'WING', 'DEEP']]], ['Unassigned Ships', [['LONE'], ['LOST']]]])
})

test('keeps groups in order and puts the most damaged ship first', () => {
  const groups = groupsOf([item('A', {group: 2}), item('B', {group: 0}), item('C', {group: 1, hull: 80, job: 'Defence'}), item('D', {group: 1, hull: 20, job: 'Defence'})])
  assert.deepEqual(groups.map(g => [g.name, g.ships.map(s => s.id)]), [['Alpha', ['D', 'C']], ['Beta', ['A']], ['No group', ['B']]])
  assert.equal(groups[0].job, 'Defence')
})

test('reads health and actions', () => {
  assert.deepEqual([34, 35, 74, 75].map(tone), ['bad', 'low', 'low', ''])
  assert.deepEqual([null, 0, 15, 16].map(hit => attacked({hit})), [false, true, true, false])
  assert.equal(average([{shield: 100}, {shield: null}, {shield: 99}], 'shield'), 99)
  assert.equal(average([{shield: null}], 'shield'), null)
  assert.equal(doing(item('A', {command: 'Patrol', action: 'Flying'})), 'Patrol · Flying')
  assert.equal(doing(item('A', {docked: true})), 'Docked')
  assert.equal(clock(39363), '10:56')
})

test('picks the order icons that the game shows', () => {
  const at = extra => signs(item('A', extra))
  assert.deepEqual(at({order: 'escort', behaviour: 'escort'}), [['escort', 'auto']])
  assert.deepEqual(at({order: 'attack', behaviour: 'patrol'}), [['patrol', 'auto'], ['attack', '']])
  assert.deepEqual(at({order: 'dockat', behaviour: 'traderoutine', passing: true, docked: true}), [['traderoutine', 'auto'], ['dockat', 'auto']])
  assert.deepEqual(at({order: 'movewait', behaviour: 'wait', docked: true}), [['movewait', ''], ['dockat', '']])
  assert.deepEqual(at({order: 'follow', behaviour: 'follow', failed: true}), [['follow', 'failed']])
  assert.deepEqual(at({}), [])
})

test('raises one alarm for each attack', () => {
  const known = new Set(), at = (ship, base = null) => {
    const {now, fresh} = raids([item('BASE', {size: 'station', hit: base}), item('LEAD', {size: 'l'}), item('WING', {leader: 'LEAD', hit: ship})], known)
    return [now, fresh].map(list => list.map(e => e.head.id).join())
  }
  assert.deepEqual(at(null), ['', ''])
  assert.deepEqual(at(2, 2), ['LEAD,BASE', 'LEAD,BASE'])
  assert.deepEqual(at(3), ['LEAD', ''])
  assert.deepEqual(at(40), ['', ''])
  assert.deepEqual(at(1), ['LEAD', ''])
  assert.deepEqual(at(61), ['', ''])
  assert.deepEqual(at(1), ['LEAD', 'LEAD'])
})

test('marks an attacked ship and every leader above it', () => {
  const ids = (...items) => [...endangered(items)].join()
  assert.equal(ids(item('LEAD'), item('WING', {leader: 'LEAD'}), item('DEEP', {leader: 'WING', hit: 3}), item('SAFE', {leader: 'LEAD', hit: 40})), 'DEEP,WING,LEAD')
  assert.equal(ids(item('A', {leader: 'B', hit: 1}), item('B', {leader: 'A'}), item('LOST', {leader: 'GONE', hit: 1})), 'A,B,LOST')
})

test('knows defence platforms by name until the game tells', () => {
  const station = (id, name) => item(id, {size: 'station', name})
  assert.deepEqual([...fortresses([station('A', 'Fate Defence Platform I'), station('B', 'Defense Platform'), station('C', 'Fate High Tech Factory I'), item('D', {name: 'Defence Platform'})])], ['A', 'B'])
})

test('hides defence platforms unless they are attacked', () => {
  const entry = (id, extra, ...ships) => ({head: item(id, {size: 'station', ...extra}), ships}), ids = (...list) => civil(list, new Set(['FORT', 'WALL'])).map(e => e.head.id).join()
  assert.equal(ids(entry('MINE'), entry('FORT'), entry('WALL', {hit: 2})), 'MINE,WALL')
  assert.equal(ids(entry('MINE'), entry('FORT', {}, item('SHIP', {hit: 2}))), 'MINE,FORT')
  assert.equal(ids(entry('FORT')), 'FORT')
  assert.equal(ids(entry('FORT'), entry('WALL'), {head: item('LEAD'), ships: []}), 'LEAD')
})

test('reads the stored selection and ignores a broken one', () => {
  assert.deepEqual(remembered('{"many":true,"picked":"B","picks":["A","B"]}'), {many: true, picked: 'B', picks: ['A', 'B']})
  for (const text of [null, '', '{', 'null', '5', '{"picks":7}']) assert.deepEqual(remembered(text), {many: false, picked: null, picks: []})
})

test('sorts fleets by their own names', () => {
  const fleet = (id, name, title) => [item(id, {name, fleet: title}), item(id + '1', {leader: id, group: 1})]
  const {sections: [[, list]]} = arrange([...fleet('A', 'Asgard', 'Fleet 10'), ...fleet('B', 'Behemoth', 'Fleet 2'), ...fleet('C', 'Zeus', 'Fleet 1')])
  assert.deepEqual(list.map(e => e.head.id), ['C', 'B', 'A'])
})
