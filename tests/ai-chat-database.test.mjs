import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { addDays } from '../src/lib/date.ts'
import { answerChange } from '../supabase/functions/study-plan/chat.ts'

const folder = new URL('../supabase/migrations/', import.meta.url)
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'

test('an approved chat change is checked again, recorded and undone as one', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, service_role;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, metadata jsonb, updated_at timestamptz);
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `)
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const as = async (role, id = '') => { await db.exec(`reset role; set role ${role}`); await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]) }
  const today = new Date().toISOString().slice(0, 10)
  const day = (n) => addDays(today, n)

  // 021까지 쓰던 데이터에 022를 적용한다.
  const names = (await readdir(folder)).sort()
  const last = names.findIndex((n) => n.startsWith('202701010022'))
  for (const name of names.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  await as('authenticated', alice)
  const { id: project } = await one(`insert into projects (name,"startDate","endDate","autoReplan") values ('Plan',$1,$2,false) returning id`, [day(-5), day(20)])
  const { id: math } = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape,"examDate") values ($1,'수학','','',1,'매일','sky','pebble',$2) returning id`, [project, day(15)])
  const { id: english } = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape) values ($1,'영어','','',2,'매일','lime','clover') returning id`, [project])
  const { id: book } = await one(`insert into materials ("subjectId",kind,title,source,unit,total,completed,sections) values ($1,'textbook','교재','','쪽',200,10,'[]') returning id`, [math])
  const add = async (subject, n, startTime, scope, minutes = 60, more = {}) => (await one(
    `insert into study_tasks ("subjectId","materialId",date,"startTime",title,scope,"plannedMinutes",done,"doneOn",locked) values ($1,$2,$3,$4,'공부',$5,$6,$7,$8,$9) returning id`,
    [subject, subject === math ? book : null, day(n), startTime, scope, minutes, !!more.done, more.done ? day(n) : null, !!more.locked])).id
  const finished = await add(math, -2, '09:00', '1~10쪽', 60, { done: true })
  const late = await add(math, -1, '09:00', '11~20쪽')
  const first = await add(math, 1, '09:00', '21~30쪽')
  const second = await add(math, 2, '09:00', '31~40쪽')
  const words = await add(english, 1, '10:00', '단어')
  const locked = await add(english, 2, '10:00', '독해', 60, { locked: true })
  const timed = await add(english, 3, '10:00', '듣기')
  await db.exec('reset role')
  await db.query(`insert into study_sessions (owner, task_id, started_at, ended_at) values ($1,$2,now() - interval '1 hour',now())`, [alice, timed])
  const snapshot = async () => { await db.exec('reset role'); return JSON.stringify([
    await rows('select * from study_tasks order by id'), await rows('select * from subjects order by id'), await rows('select * from materials order by id'), await rows('select * from study_sessions order by id'),
    await rows('select "restWeekdays","restDates" from planner_settings order by owner')]) }
  const original = await snapshot()
  for (const name of names.slice(last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  assert.equal(await snapshot(), original, 'the migration leaves existing rows alone')

  const load = async () => {
    await as('authenticated', alice)
    const clean = (list) => list.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v])))
    const tasks = clean(await rows(`select t.*, exists (select 1 from study_sessions q where q.task_id = t.id) as recorded from study_tasks t order by id`))
    const settings = await one(`select "restWeekdays", "restDates"::text[] as "restDates" from planner_settings`)
    return {
      project: clean(await rows('select * from projects where id = $1', [project]))[0], subjects: clean(await rows('select * from subjects order by id')), materials: await rows('select * from materials order by id'), tasks,
      events: clean(await rows('select * from personal_events')), settings: settings ?? { restWeekdays: [], restDates: [] }, coding: null,
    }
  }
  const state = async () => { await as('authenticated', alice); return (await one('select plan_state($1) as s', [project])).s }
  /** Edge Function이 하는 것과 같은 순서로 변경안을 만들어 저장한다. */
  const propose = async (ops, edit = (d) => d) => {
    const mark = await state()
    const answer = answerChange(await load(), today, ops)
    assert.notEqual(answer, 'rejected')
    assert.equal(answer.detail.kind, 'change', answer.text)
    await as('service_role')
    const chat = (await one('select save_chat_turn($1,$2,$3,$4,$5,$6::jsonb,$7) as id', [alice, project, room, '부탁', answer.text, JSON.stringify(edit({ ...answer.detail, state: mark })), ''])).id
    room = chat
    await as('authenticated', alice)
    return (await one(`select id from ai_chat_messages where status = 'pending'`)).id
  }
  let room = null
  const apply = async (id, date = today) => { await as('authenticated', alice); return (await one('select apply_plan_change($1,$2) as id', [id, date])).id }
  const undo = async (id) => { await as('authenticated', alice); return db.query('select undo_plan_change($1)', [id]) }
  const status = async (id) => (await one('select status from ai_chat_messages where id = $1', [id])).status
  const task = async (id) => { await as('authenticated', alice); return one('select date::text, "startTime", "plannedMinutes", scope, done from study_tasks where id = $1', [id]) }

  await t.test('an approved note keeps the earlier one, and undo brings it back exactly', async () => {
    await as('authenticated', alice)
    await db.query('update subjects set note = $2 where id = $1', [math, '문법 위주로\n단어는 아침에'])
    const before = await snapshot()
    const revision = await apply(await propose([{ op: 'goal', subjectId: math, field: 'note', value: '기출 먼저' }]))
    await as('authenticated', alice)
    assert.equal((await one('select note from subjects where id = $1', [math])).note, '문법 위주로\n단어는 아침에\n기출 먼저')
    await undo(revision)
    assert.equal(JSON.stringify(JSON.parse(await snapshot())[1]), JSON.stringify(JSON.parse(before)[1]))
  })

  await t.test('moves, limits and rest days apply together and come back exactly', async () => {
    const before = await snapshot()
    const message = await propose([{ op: 'rest', from: day(4), to: day(4) }, { op: 'limit', from: day(1), to: day(1), minutes: 60 }, { op: 'overdue', from: day(1), to: day(10) }])
    assert.equal(await snapshot(), before, 'a preview changes nothing')
    const revision = await apply(message)
    assert.equal(await status(message), 'applied')
    assert.ok((await task(late)).date > today)
    for (const id of [finished, locked, timed]) assert.deepEqual(await task(id), JSON.parse(before)[0].filter((r) => r.id === id).map((r) => ({ date: r.date.slice(0, 10), startTime: r.startTime, plannedMinutes: r.plannedMinutes, scope: r.scope, done: r.done }))[0])
    assert.deepEqual((await one('select "dayLimits" from projects where id = $1', [project])).dayLimits, { [day(1)]: 60 })
    assert.equal((await one('select sum("plannedMinutes")::int as n from study_tasks where date = $1', [day(1)])).n, 60)
    const record = await one('select kind, source, label, moves from plan_revisions where id = $1', [revision])
    assert.deepEqual([record.kind, record.source, record.moves], ['chat', 'ai', [{ id: late, date: day(-1), time: '09:00', minutes: 60 }]], 'only work moved out of a past day is kept for the report')
    await assert.rejects(apply(message), /preview again/, 'the same approval does not run twice')
    await undo(revision)
    const [a, b] = [JSON.parse(await snapshot()), JSON.parse(before)]
    for (const i of [0, 1, 2, 3]) assert.deepEqual(a[i], b[i])
    assert.deepEqual(a[4][0]?.restDates ?? [], [])
    await as('authenticated', alice)
    assert.deepEqual((await one('select "dayLimits" from projects where id = $1', [project])).dayLimits, {})
    assert.equal(await status(message), 'undone')
    await assert.rejects(undo(revision), /Nothing to undo/)
  })

  await t.test('splitting, adding, removing and a new exam date are undone too', async () => {
    const before = await snapshot()
    const message = await propose([{ op: 'goal', subjectId: math, field: 'examDate', value: day(10) }, { op: 'weight', subjectId: english, percent: -60, from: today, to: day(20) }, { op: 'weight', subjectId: math, percent: 50, from: today, to: day(20) }])
    const revision = await apply(message)
    assert.equal((await one('select "examDate"::text as d from subjects where id = $1', [math])).d, day(10))
    assert.notEqual(await snapshot(), before)
    await undo(revision)
    const [a, b] = [JSON.parse(await snapshot()), JSON.parse(before)]
    assert.deepEqual(a.slice(0, 4), b.slice(0, 4))
  })

  await t.test('a focus period, weekly rest days and a reopened rest day pass the same checks and come back', async () => {
    const before = await snapshot()
    const rest = await apply(await propose([{ op: 'rest', from: day(1), to: day(1) }]))
    const message = await propose([{ op: 'limit', from: day(1), to: day(1), minutes: 120 }, { op: 'rest', from: day(4), to: day(18), weekdays: [new Date(day(5)).getUTCDay()] }, { op: 'overdue', from: day(1), to: day(10), gentle: true },
      { op: 'focus', subjectId: english, from: day(1), to: day(3) }, { op: 'weight', subjectId: math, others: true, percent: 30, from: today, to: day(20) }])
    const revision = await apply(message)
    const list = (await one('select "restDates"::text[] as d from planner_settings')).d
    assert.ok(!list.includes(day(1)) && [5, 12].every((n) => list.includes(day(n))) && list.length === 2)
    for (const id of [finished, locked, timed]) assert.deepEqual(JSON.parse(await snapshot())[0].find((r) => r.id === id), JSON.parse(before)[0].find((r) => r.id === id))
    await undo(revision)
    await undo(rest)
    const [a, b] = [JSON.parse(await snapshot()), JSON.parse(before)]
    assert.deepEqual(a.slice(0, 4), b.slice(0, 4))
    assert.deepEqual(a[4][0]?.restDates ?? [], [])
  })

  await t.test('a preview is refused after any change on another device', async () => {
    const edits = [
      ['a schedule', `update study_tasks set scope = scope || ' ' where id = '${second}'`],
      ['a finished schedule', `update study_tasks set done = true, "doneOn" = '${today}' where id = '${words}'`, `update study_tasks set done = false, "doneOn" = null where id = '${words}'`],
      ['progress', `update materials set completed = 12 where id = '${book}'`],
      ['a fixed event', `insert into personal_events (date, title, "startTime", "endTime") values ('${day(5)}', '병원', '09:00', '10:00')`],
      ['a goal', `update subjects set goal = '1등급' where id = '${math}'`],
      ['rest days', `insert into planner_settings ("restWeekdays") values ('{}') on conflict (owner) do update set "restDates" = '{${day(9)}}'`],
      ['the project', `update projects set "endDate" = '${day(19)}' where id = '${project}'`],
    ]
    for (const [name, sql, back] of edits) {
      const message = await propose([{ op: 'limit', from: day(1), to: day(1), minutes: 60 }])
      await db.exec(sql)
      const before = await snapshot()
      await assert.rejects(apply(message), /preview again/, name)
      assert.equal(await snapshot(), before, name)
      await as('authenticated', alice)
      if (back) await db.exec(back)
    }
    const tomorrow = await propose([{ op: 'limit', from: day(1), to: day(1), minutes: 60 }])
    await assert.rejects(apply(tomorrow, day(1)), /preview again/, 'a preview from another day')
    await assert.rejects(apply(tomorrow, day(3)), /Invalid local date/)
  })

  await t.test('the database does not trust the saved preview', async () => {
    const before = await snapshot()
    const bad = async (edit, error) => {
      const message = await propose([{ op: 'move', tasks: [first], date: day(6) }], edit)
      await assert.rejects(apply(message), error)
      assert.equal(await snapshot(), before)
    }
    const change = (edit) => (d) => { edit(d.changes[0], d); return d }
    for (const id of [finished, locked, timed]) await bad(change((c) => { c.taskId = id }), /Protected/)
    await bad(change((c) => { c.after.date = day(-1) }), /conflicts/)
    await bad(change((c) => { c.after.date = day(16) }), /conflicts/)
    await bad(change((c) => { c.after.date = day(9) }), /conflicts/)
    await bad(change((c) => { c.after.date = day(5); c.after.startTime = '09:30' }), /conflicts/)
    await bad(change((c) => { c.after.date = day(2) }), /conflicts/)
    await bad(change((c) => { c.after.plannedMinutes = 700 }), /conflicts/)
    await bad(change((c, d) => { d.subjects = [{ subjectId: math, field: 'owner', before: '', after: bob }] }), /Invalid goal/)
    await bad(change((c, d) => { d.changes.push({ kind: 'add', taskId: '20000000-0000-4000-8000-000000000001', subjectId: bob, materialId: null, sectionId: null, title: 'x', before: null, after: { date: day(7), startTime: '09:00', plannedMinutes: 30, scope: '' } }) }), /conflicts/)
  })

  await t.test('undo refuses to cover later work', async () => {
    const revision = await apply(await propose([{ op: 'move', tasks: [first], date: day(6) }]))
    await db.exec(`update study_tasks set done = true, "doneOn" = '${today}' where id = '${first}'`)
    const before = await snapshot()
    await assert.rejects(undo(revision), /changed after approval/)
    assert.equal(await snapshot(), before)
    await as('authenticated', alice)
    await db.exec(`update study_tasks set done = false, "doneOn" = null where id = '${first}'`)
    // 원래 자리에 다른 일정이 생겼다.
    const other = await add(english, 1, '09:00', '새 일정')
    await assert.rejects(undo(revision), /changed after approval/)
    await as('authenticated', alice)
    await db.query('delete from study_tasks where id = $1', [other])
    await undo(revision)
    assert.equal((await task(first)).date, day(1))
  })

  await t.test('cancel, a new preview and recalculation close the old one', async () => {
    const before = await snapshot()
    const old = await propose([{ op: 'rest', from: day(1), to: day(1) }])
    const next = await propose([{ op: 'rest', from: day(2), to: day(2) }])
    assert.equal(await status(old), 'replaced')
    await assert.rejects(apply(old), /preview again/)
    const mark = await state()
    const answer = answerChange(await load(), today, [{ op: 'limit', from: day(1), to: day(1), minutes: 60 }])
    await as('service_role')
    await db.query('select replace_chat_change($1,$2,$3,$4::jsonb)', [alice, next, answer.text, JSON.stringify({ ...answer.detail, state: mark })])
    await as('authenticated', alice)
    assert.equal((await one('select text from ai_chat_messages where id = $1', [next])).text, answer.text)
    await db.query('select dismiss_plan_change($1)', [next])
    assert.equal(await status(next), 'dismissed')
    await assert.rejects(apply(next), /preview again/)
    assert.equal(await snapshot(), before)
  })

  await t.test('only the last 12 facts are kept', async () => {
    await as('service_role')
    for (let i = 1; i <= 15; i++) await db.query('select save_chat_turn($1,$2,$3,$4,$5,$6::jsonb,$7)', [alice, project, room, '말', '답', '{"kind":"advice"}', `사정 ${i}`])
    await as('authenticated', alice)
    const { memory } = await one('select memory from ai_chats where id = $1', [room])
    assert.deepEqual([memory.length, memory[0], memory.at(-1)], [12, '사정 4', '사정 15'])
  })

  await t.test('chats are private and only the server writes them', async () => {
    const message = await propose([{ op: 'rest', from: day(1), to: day(1) }])
    const write = [`insert into ai_chats ("projectId", owner, title) values ('${project}','${alice}','x')`, `update ai_chats set title = 'x'`, `update ai_chat_messages set status = 'pending'`, 'delete from ai_chat_messages',
      `select save_chat_turn('${alice}','${project}',null,'a','b','{}','')`, `select replace_chat_change('${alice}','${message}','b','{}')`, `select write_plan_goals('${alice}','[]','after')`]
    for (const sql of write) { await as('authenticated', alice); await assert.rejects(db.exec(sql), /permission denied/, sql) }
    await as('authenticated', bob)
    assert.deepEqual(await rows('select id from ai_chats'), [])
    assert.deepEqual(await rows('select id from ai_chat_messages'), [])
    await assert.rejects(db.query('select apply_plan_change($1,$2)', [message, today]), /preview again/)
    await db.query('select dismiss_plan_change($1)', [message])
    await db.query('delete from ai_chats where id = $1', [room])
    await as('anon')
    for (const sql of ['select * from ai_chats', 'select * from ai_chat_messages', `select apply_plan_change('${message}','${today}')`, `select plan_state('${project}')`, `select dismiss_plan_change('${message}')`]) await assert.rejects(db.query(sql), /permission denied/, sql)
    await as('service_role')
    await assert.rejects(db.query('select save_chat_turn($1,$2,null,$3,$4,$5::jsonb,$6)', [bob, project, '말', '답', '{}', '']), /foreign key/)
    await assert.rejects(db.query('select save_chat_turn($1,$2,$3,$4,$5,$6::jsonb,$7)', [bob, project, room, '말', '답', '{}', '']), /Chat not found/)
    await as('authenticated', alice)
    assert.equal(await status(message), 'pending')
  })

  await t.test('deleting a chat keeps the schedule and its undo', async () => {
    const message = (await one(`select id from ai_chat_messages where status = 'pending'`)).id
    const revision = await apply(message)
    await db.query('delete from ai_chats where id = $1', [room])
    assert.equal((await one('select count(*)::int as n from ai_chat_messages')).n, 0)
    await undo(revision)
    assert.equal((await task(first)).date, day(1))
  })

  await t.test('automatic replanning respects the limit of a single day', async () => {
    await as('authenticated', alice)
    await db.query(`update projects set "autoReplan" = true, "availableMinutes" = '{600,600,600,600,600,600,600}', "dayLimits" = $2 where id = $1`, [project, JSON.stringify({ [today]: 30, [day(1)]: 120 })])
    await db.query('select replan_missed_tasks($1,$2)', [project, today])
    assert.notEqual((await task(late)).date, today)
    assert.notEqual((await task(late)).date, day(1))
  })
})
