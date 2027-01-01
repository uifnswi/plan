import assert from 'node:assert/strict'
import test from 'node:test'
import { clearPlaces, createPlaces, mergePlaces, startSecond, syncPlaces } from '../src/data/places.ts'

const storage = () => {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i] ?? null, get length() { return map.size } }
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

function setup(t, { local = { store: storage(), account: 'me' }, entries = new Map() } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const sent = []
  const state = { fail: false, hold: null }
  const send = async (materialId, item, place, age) => {
    sent.push([item, place, age])
    if (state.hold) await state.hold
    if (state.fail) throw new Error('offline')
  }
  return { sent, state, send, local, places: createPlaces({ materialId: 'book', entries, local, send }) }
}

test('quick page turns become one save of the last page', async (t) => {
  const { places, sent } = setup(t)
  for (let page = 2; page <= 20; page++) { places.note('pdf', page, 3000); t.mock.timers.tick(100) }
  assert.equal(sent.length, 0)
  t.mock.timers.tick(3000); await settle()
  assert.deepEqual(sent.map(([, page]) => page), [20])
  assert.equal(places.get('pdf'), 20)
})

test('playing saves at most every interval and a pause saves sooner', async (t) => {
  const { places, sent } = setup(t)
  for (let s = 5; s <= 60; s += 5) { places.note('video:a', s + 0.7, 15000); t.mock.timers.tick(5000); await settle() }
  assert.ok(sent.length <= 4, `sent ${sent.length} times in a minute`)
  const before = sent.length
  places.note('video:a', 63, 15000)
  places.note('video:a', 64, 1000)
  t.mock.timers.tick(1000); await settle()
  assert.deepEqual(sent.slice(before), [['video:a', 64, 1000]])
})

test('a screen left open does not claim to be newer', async (t) => {
  const { places, sent } = setup(t, { entries: new Map([['pdf', { place: 10, at: 1, saved: true }]]) })
  places.note('pdf', 10, 0); await places.flush()
  assert.equal(sent.length, 0)
  // 나중에 보내도 실제로 본 때를 알린다.
  places.note('pdf', 11, 60_000)
  t.mock.timers.tick(40_000)
  await places.flush()
  assert.deepEqual(sent, [['pdf', 11, 40_000]])
})

test('a place seen during a save is sent after it, in order', async (t) => {
  const { places, sent, state } = setup(t)
  let release
  state.hold = new Promise((resolve) => { release = resolve })
  places.note('pdf', 2, 0); await settle()
  places.note('pdf', 3, 0); await settle()
  assert.equal(sent.length, 1)
  release(); await settle()
  assert.deepEqual(sent.map(([, page]) => page), [2, 3])
})

test('unsent places survive a reload and are sent later with their age', async (t) => {
  const { places, sent, state, local, send } = setup(t)
  state.fail = true
  places.note('pdf', 7, 0); await settle()
  assert.equal(mergePlaces(null, local, 'book').get('pdf').place, 7)
  assert.equal(mergePlaces(null, local, 'other').size, 0)
  state.fail = false
  t.mock.timers.tick(5000)
  await syncPlaces(local, send)
  assert.deepEqual(sent.at(-1), ['pdf', 7, 5000])
  const count = sent.length
  await syncPlaces(local, send)
  assert.equal(sent.length, count, 'a saved place is not sent again')
  // 보낸 기록은 서버의 것을 따르고, 서버를 읽지 못할 때만 쓴다.
  assert.equal(mergePlaces([{ item: 'pdf', place: 30, seenAt: '1970-01-01T00:00:01Z' }], local, 'book').get('pdf').place, 30)
  assert.equal(mergePlaces(null, local, 'book').get('pdf').place, 7)
  local.store.setItem('planner-places-v1:someone:book:pdf', '{}')
  clearPlaces(local)
  assert.equal(local.store.length, 1)
})

test('the latest item is known and a nearly finished video starts over', (t) => {
  const { places } = setup(t, { entries: new Map([['video:a', { place: 5, at: 20, saved: true }], ['video:b', { place: 9, at: 10, saved: true }]]) })
  assert.equal(places.latest(), 'video:a')
  assert.deepEqual([startSecond(undefined, 100), startSecond(50, 100), startSecond(95, 100), startSecond(95)], [0, 50, 0, 95])
})
