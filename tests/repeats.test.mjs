import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { eventChangeOf, planEvents, planNewEvents, planNewTasks, planTasks, taskChangeOf } from '../src/data/repeats.ts'
import { addDays } from '../src/lib/date.ts'

const folder = new URL('../supabase/migrations/', import.meta.url)
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'

// 2027-03-01은 월요일
const project = { startDate: '2027-02-01', endDate: '2027-04-30', availableMinutes: null }
const task = (id, date, rest = {}) => ({ id, date, subjectId: 's', startTime: '09:00', title: id, scope: '', plannedMinutes: 60, studiedSeconds: 0, loggedSeconds: 0, done: false, doneOn: null, locked: false, repeatId: 'r', ...rest })
const event = (id, date, rest = {}) => ({ id, date, title: id, startTime: '13:00', endTime: '14:00', repeatId: 'e', ...rest })
const source = (rest = {}) => ({
  today: '2027-03-01', project, settings: { restWeekdays: [], restDates: [] }, subjects: [{ id: 's', examDate: null, archivedAt: null }, { id: 'exam', examDate: '2027-03-10', archivedAt: null }],
  tasks: [], fixedEvents: [], guards: { recorded: [], replanned: [] }, ...rest,
})
const ids = (plan) => plan.targets.map((x) => x.target.id)
const why = (plan) => plan.excluded.map((x) => [x.date, x.reason])

test('new repeats skip blocked days and keep the rest', () => {
  const days = Array.from({ length: 8 }, (_, i) => addDays('2027-03-01', i))
  const plan = planNewTasks(source({
    project: { ...project, endDate: '2027-03-07', availableMinutes: [600, 600, 600, 600, 30, 600, 600] },
    settings: { restWeekdays: [0], restDates: ['2027-03-02'] },
    tasks: [task('other', '2027-03-03', { startTime: '09:30', repeatId: null })],
    fixedEvents: [event('work', '2027-03-05', { startTime: '08:00', endTime: '09:01' })],
  }), { subjectId: 's', title: 'new', startTime: '09:00', plannedMinutes: 60 }, days)
  assert.deepEqual(plan.targets.map((x) => x.target), ['2027-03-01', '2027-03-06'])
  assert.deepEqual(why(plan), [['2027-03-02', 'rest'], ['2027-03-03', 'overlap'], ['2027-03-04', 'capacity'], ['2027-03-05', 'overlap'], ['2027-03-07', 'rest'], ['2027-03-08', 'outside']])
  assert.equal(plan.excluded[1].with, 'other')

  const fixed = (allow) => planNewEvents(source({ settings: { restWeekdays: [1], restDates: [] }, tasks: [task('study', '2027-03-08')] }),
    { title: 'job', date: '2027-03-01', startTime: '09:00', endTime: '10:00' }, ['2027-03-01', '2027-03-08'], allow)
  assert.deepEqual(why(fixed(false)), [['2027-03-08', 'overlap']], 'a fixed event is not study, so rest days do not matter')
  assert.equal(fixed(true).targets.length, 2)
})

test('bulk edits protect finished, recorded, locked, replanned and past schedules', () => {
  const tasks = [
    task('past', '2027-02-22'), task('done', '2027-03-01', { done: true, doneOn: '2027-03-01' }), task('a', '2027-03-08'), task('locked', '2027-03-15', { locked: true }),
    task('timed', '2027-03-22', { studiedSeconds: 5 }), task('break', '2027-03-29'), task('moved', '2027-04-05'), task('b', '2027-04-12'),
    task('old', '2027-04-12', { repeatId: null }), task('stranger', '2027-04-12', { repeatId: 'x', startTime: '15:00' }),
  ]
  const now = source({ tasks, guards: { recorded: ['break'], replanned: ['moved'] } })
  for (const change of [null, { title: 'new' }]) {
    const plan = planTasks(now, tasks[2], 'all', change)
    assert.deepEqual(ids(plan), ['a', 'b'])
    assert.deepEqual(plan.excluded.map((x) => x.reason), ['past', 'done', 'locked', 'recorded', 'recorded', 'replanned'])
  }
  assert.deepEqual(ids(planTasks(now, tasks[7], 'following', null)), ['b'])
  // 묶음 정보가 없는 일정끼리는 묶지 않는다.
  assert.deepEqual(ids(planTasks(source({ tasks: [task('x', '2027-03-08', { repeatId: null }), task('y', '2027-03-15', { repeatId: null })] }), task('x', '2027-03-08', { repeatId: null }), 'all', null)), [])
})

test('moving a repeat leaves out only the days that do not fit', () => {
  const weekly = ['2027-03-01', '2027-03-08', '2027-03-15', '2027-04-26'].map((date, i) => task(`w${i}`, date))
  const plan = planTasks(source({ tasks: [...weekly, task('busy', '2027-03-10', { repeatId: null })], settings: { restWeekdays: [], restDates: ['2027-03-17'] }, project: { ...project, endDate: '2027-04-27' } }), weekly[0], 'all', { dayShift: 2 })
  assert.deepEqual(plan.targets.map((x) => [x.from, x.to]), [['2027-03-01', '2027-03-03']])
  assert.deepEqual(why(plan), [['2027-03-08', 'overlap'], ['2027-03-15', 'rest'], ['2027-04-26', 'outside']])
  // 뺀 일정이 차지한 자리로는 옮기지 않는다.
  const daily = ['2027-03-01', '2027-03-02', '2027-03-03'].map((date, i) => task(`d${i}`, date))
  assert.equal(planTasks(source({ tasks: daily }), daily[0], 'all', { dayShift: 1 }).targets.length, 3)
  assert.equal(planTasks(source({ tasks: daily, settings: { restWeekdays: [], restDates: ['2027-03-04'] } }), daily[0], 'all', { dayShift: 1 }).targets.length, 0)
  // 전부터 겹친 일정은 제목만 고칠 때 막지 않는다.
  const crossed = [task('c', '2027-03-08'), task('other', '2027-03-08', { repeatId: null })]
  assert.equal(planTasks(source({ tasks: crossed }), crossed[0], 'all', { title: 'x' }).targets.length, 1)
  assert.deepEqual(why(planTasks(source({ tasks: weekly }), weekly[0], 'all', { subjectId: 'exam', materialId: null, sectionId: null })), [['2027-03-15', 'exam'], ['2027-04-26', 'exam']])
  const events = ['2027-03-06', '2027-03-13'].map((date, i) => event(`e${i}`, date))
  const taken = source({ fixedEvents: events, tasks: [task('t', '2027-03-13')] })
  assert.deepEqual(why(planEvents(taken, events[0], 'all', { startTime: '09:30', endTime: '10:30' }, false)), [['2027-03-13', 'overlap']])
  assert.equal(planEvents(taken, events[0], 'all', { startTime: '09:30', endTime: '10:30' }, true).targets.length, 2)
  assert.deepEqual(ids(planEvents(taken, events[1], 'following', null, false)), ['e1'])
})

test('only edited fields are sent', () => {
  const before = task('a', '2027-03-08', { materialId: 'm' })
  assert.equal(taskChangeOf(before, { ...before, sectionId: undefined }), null)
  assert.deepEqual(taskChangeOf(before, { date: '2027-03-10', startTime: '09:00', title: 'b' }), { dayShift: 2, title: 'b' })
  assert.deepEqual(taskChangeOf(before, { ...before, materialId: undefined }), { subjectId: 's', materialId: null, sectionId: null })
  assert.deepEqual(eventChangeOf(event('e', '2027-03-06'), { endTime: '15:00' }), { startTime: '13:00', endTime: '15:00' })
  assert.equal(eventChangeOf(event('e', '2027-03-06'), { date: '2027-03-06' }), null)
})

test('repeat groups change in one transaction and keep records, reports and alerts', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, metadata jsonb, updated_at timestamptz);
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `)
  const files = (await readdir(folder)).sort()
  const last = files.findIndex((name) => name.includes('repeat_groups'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await db.exec('set role authenticated')
  const today = new Date().toISOString().slice(0, 10)
  const day = (n) => addDays(today, n)
  const { id: projectId } = await one(`insert into projects (name,"startDate","endDate","availableMinutes","autoReplan") values ('Plan',$1,$2,array_fill(300,array[7]),true) returning id`, [day(-30), day(60)])
  const newSubject = async (exam = null) => (await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape,"examDate")
    values ($1,'Math','','',1,'매일','sky','clover',$2) returning id`, [projectId, exam])).id
  const subject = await newSubject()
  const soon = await newSubject(day(10))
  await db.query(`insert into planner_settings ("restDates") values (array[$1::date])`, [day(21)])
  await db.query(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes") values ($1,$2,'20:00','old','',30), ($1,$3,'20:00','old','',30)`, [subject, day(1), day(8)])

  // 기존 행은 그대로이고 묶이지 않는다.
  const before = await rows('select * from study_tasks order by id')
  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual(await rows('select * from study_tasks order by id'), before.map((row) => ({ ...row, repeatId: null })))

  const entry = { subjectId: subject, startTime: '09:00', title: 'weekly', scope: 'a', plannedMinutes: 60 }
  const create = async (dates, input = entry) => (await one('select create_repeated_tasks($1,$2) as id', [projectId, JSON.stringify(dates.map((date) => ({ ...input, date })))])).id
  const weeks = [0, 7, 14, 28, 35, 42]
  await assert.rejects(create([...weeks, 21].map(day)), /conflicts/)
  assert.equal((await one('select count(*)::int n from study_tasks')).n, 2, 'nothing is created when one day is blocked')
  const group = await create(weeks.map(day))
  const members = () => rows(`select id, date::text, "startTime", "plannedMinutes", title, scope, "subjectId", locked from study_tasks where "repeatId" = $1 order by date`, [group])
  const list = await members()
  assert.equal(list.length, 6)
  const target = ({ id, date, startTime, plannedMinutes }) => ({ id, date, startTime, plannedMinutes })
  const change = (targets, patch, when = today) => db.query('select change_repeated_tasks($1,$2,$3,$4)', [projectId, JSON.stringify(targets.map(target)), patch && JSON.stringify(patch), when])

  // 하나라도 보호 대상이거나 달라졌거나 넣을 수 없으면 아무것도 바뀌지 않는다.
  await db.query(`update study_tasks set locked = true where id = $1`, [list[1].id])
  await db.query(`update study_tasks set done = true, "doneOn" = $2 where id = $1`, [list[2].id, today])
  await db.query("select control_study_timer('break',$1)", [list[3].id])
  await db.query("select control_study_timer('pause',$1)", [list[3].id])
  const frozen = await rows('select * from study_tasks order by id')
  const free = [list[0], list[4], list[5]]
  for (const held of [list[1], list[2], list[3]]) {
    await assert.rejects(change([list[0], held], { title: 'x' }), /preview again/)
    await assert.rejects(change([list[0], held], null), /preview again/)
  }
  await assert.rejects(change([{ ...list[0], startTime: '08:00' }, list[4]], { title: 'x' }), /preview again/)
  await assert.rejects(change([list[0]], { title: 'x' }, day(5)), /local date/)
  await assert.rejects(change([list[0], { ...before[0], date: day(1) }], null), /preview again/, 'schedules without a group are never included')
  await assert.rejects(change(free, { dayShift: 1, startTime: '19:45' }), /conflicts/)
  await assert.rejects(change([list[4]], { dayShift: -14 }), /conflicts/, 'rest day')
  await assert.rejects(change(free, { plannedMinutes: 301 }), /conflicts/, 'daily capacity')
  await assert.rejects(change(free, { startTime: '23:30' }), /conflicts/)
  await assert.rejects(change(free, { dayShift: 30 }), /conflicts/, 'outside the project')
  await assert.rejects(change(free, { subjectId: soon, materialId: null, sectionId: null }), /conflicts/, 'after the exam')
  await assert.rejects(change(free, { subjectId: soon }), /Invalid/)
  await assert.rejects(change(free, { done: true }), /Invalid/)
  await assert.rejects(change(free, {}), /Invalid/)
  await assert.rejects(change(free, { title: '' }), /check constraint/)
  assert.deepEqual(await rows('select * from study_tasks order by id'), frozen)

  await change(free, { dayShift: 1, startTime: '10:00', plannedMinutes: 90, title: 'new', scope: 'b' })
  let now = await members()
  assert.deepEqual(now.filter((x) => free.some((f) => f.id === x.id)).map((x) => [x.date, x.startTime, x.plannedMinutes, x.title, x.scope]), [1, 36, 43].map((n) => [day(n), '10:00', 90, 'new', 'b']))
  assert.equal(now.filter((x) => x.title === 'weekly').length, 3)
  const first = now.find((x) => x.id === list[0].id)
  const { id: material } = await one(`insert into materials ("subjectId",kind,title,source,unit,total,completed,sections) values ($1,'course','C','','강',1,0,'[{"id":"l","title":"L","range":"","done":false}]') returning id`, [soon])
  await assert.rejects(change([first], { subjectId: soon, materialId: material, sectionId: 'none' }), /Study unit/)
  await change([first], { subjectId: soon, materialId: material, sectionId: 'l' })

  // 알림은 바뀐 시각을 따른다.
  await db.query(`insert into push_subscriptions (endpoint,p256dh,auth_key,time_zone,daily_time,weekly) values ('https://fcm.googleapis.com/test-not-a-live-subscription',repeat('a',87),repeat('a',22),'UTC','23:00',false)`)
  const claim = async (at) => { await db.exec('reset role'); const found = await rows('select kind from claim_push_notifications($1)', [at]); await db.exec('set role authenticated'); return found.map((x) => x.kind) }
  assert.deepEqual(await claim(`${day(1)}T09:01:00Z`), [])
  assert.deepEqual(await claim(`${day(1)}T10:01:00Z`), ['start'])

  // 다른 계정은 바꾸지 못한다.
  await login(bob)
  await assert.rejects(change([list[4]], null), /no rows/)
  await login(alice)
  await assert.rejects(db.query('select change_repeated_tasks($1,$2,null,$3)', [projectId, '[]', today]), /Invalid/)

  // 자동 재조정으로 옮긴 일정은 묶음에 남지만 일괄 변경하지 않아, 복구와 지난 리포트가 그대로다.
  const missed = await create([day(-2), day(3)], { ...entry, title: 'missed', startTime: '06:00' })
  assert.equal((await one('select replan_missed_tasks($1,$2) as r', [projectId, today])).r.moved >= 1, true)
  const moved = await one(`select id, date::text, "startTime", "plannedMinutes" from study_tasks where "repeatId" = $1 and date < $2`, [missed, day(3)])
  assert.equal(moved.date >= today, true)
  await assert.rejects(change([moved], null), /preview again/)
  const revision = await one("select id from plan_revisions where kind = 'replan'")
  await db.query('select restore_replan($1)', [revision.id])

  // 삭제: 기록이 없는 일정만 지우므로 남길 기록도 생기지 않는다.
  now = await members()
  await change(now.filter((x) => [list[4].id, list[5].id].includes(x.id)), null)
  assert.deepEqual((await members()).map((x) => x.id).sort(), [list[0], list[1], list[2], list[3]].map((x) => x.id).sort())
  assert.equal((await one('select count(*)::int n from deleted_task_records')).n, 0)
  assert.equal((await one("select count(*)::int n from study_tasks where title = 'old'")).n, 2)

  // 화면의 미리보기가 고른 일정은 서버도 받아들인다. 정해진 순서의 난수로 여러 배치를 비교한다.
  let seed = 7
  const pick = (n) => (seed = (seed * 48271) % 2147483647) % n
  const clock = () => `${String(8 + pick(5)).padStart(2, '0')}:${pick(2) ? '30' : '00'}`
  let compared = 0
  for (let round = 0; round < 40; round++) {
    await db.exec('begin')
    await db.query('delete from study_tasks'); await db.query('delete from personal_events')
    await db.query('update planner_settings set "restDates" = array[$1::date,$2::date]', [day(pick(20)), day(pick(20))])
    const series = crypto.randomUUID()
    const step = pick(2) ? 1 : 7
    for (let i = 0; i < 9; i++) await db.query(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes",locked,"repeatId") values ($1,$2,$3,'r','',$4,$5,$6)`,
      [subject, day(i * step - step), pick(4) ? '09:00' : clock(), 60 + pick(3) * 30, pick(6) === 0, series])
    for (let i = 0; i < 12; i++) await db.query(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes") values ($1,$2,$3,'o','',$4)`, [subject, day(pick(25)), clock(), 30 + pick(4) * 30])
    for (let i = 0; i < 4; i++) await db.query(`insert into personal_events (title,date,"startTime","endTime") values ('e',$1,$2,'14:00')`, [day(pick(25)), clock()])
    const live = {
      today, project: await one('select "startDate"::text, "endDate"::text, "availableMinutes" from projects where id = $1', [projectId]),
      settings: { restWeekdays: [], restDates: (await rows('select unnest("restDates")::text d from planner_settings')).map((x) => x.d) },
      subjects: await rows('select id, "examDate"::text, "archivedAt" from subjects'), tasks: await rows('select *, date::text as date from study_tasks'),
      fixedEvents: await rows('select *, date::text as date from personal_events'), guards: { recorded: [], replanned: [] },
    }
    const anchor = live.tasks.filter((x) => x.repeatId === series).sort((a, b) => a.date.localeCompare(b.date))[pick(4)]
    const patch = [{ dayShift: pick(7) - 3 || 1 }, { startTime: clock() }, { plannedMinutes: 30 + pick(6) * 30 }, { dayShift: 1, startTime: clock(), plannedMinutes: 120 }, { subjectId: soon, materialId: null, sectionId: null }][round % 5]
    const plan = planTasks(live, anchor, pick(2) ? 'all' : 'following', patch)
    if (plan.targets.length) { await change(plan.targets.map((x) => x.target), patch); compared += plan.targets.length }
    // 막힌 일정을 하나 더 넣으면 서버도 거절한다.
    const own = plan.targets.length === 0 && plan.excluded.length === 1 && live.tasks.find((x) => x.repeatId === series && x.date === plan.excluded[0].date)
    if (own) await assert.rejects(change([own], patch), /conflicts|preview again/)
    await db.exec('rollback')
  }
  assert.ok(compared > 60, `only ${compared} schedules were compared`)

  // 고정 일정
  const repeat = '00000000-0000-0000-0000-0000000000aa'
  await db.query(`insert into personal_events (title,date,"startTime","endTime","repeatId") values ('job',$1,'13:00','14:00',$3), ('job',$2,'13:00','14:00',$3), ('solo',$1,'15:00','16:00',null)`, [day(2), day(9), repeat])
  const events = () => rows('select id, date::text, title, "startTime", "endTime" from personal_events order by title, date')
  const list2 = await events()
  const changeEvents = (targets, patch) => db.query('select change_repeated_events($1,$2)', [JSON.stringify(targets), patch && JSON.stringify(patch)])
  await assert.rejects(changeEvents(list2, { title: 'x' }), /preview again/, 'an event without a group is never included')
  await assert.rejects(changeEvents(list2.slice(0, 2), { startTime: '18:00', endTime: '17:00' }), /check constraint/)
  await assert.rejects(changeEvents(list2.slice(0, 2), { startTime: '18:00' }), /Invalid/)
  assert.deepEqual(await events(), list2)
  await changeEvents(list2.slice(0, 2), { dayShift: 1, title: 'work', startTime: '18:00', endTime: '19:00' })
  const changed = (await events()).filter((x) => x.title === 'work')
  assert.deepEqual(changed.map((x) => [x.date, x.startTime]), [[day(3), '18:00'], [day(10), '18:00']])
  await login(bob)
  await assert.rejects(changeEvents(changed, null), /preview again/)
  await login(alice)
  await changeEvents(changed, null)
  assert.deepEqual((await events()).map((x) => x.title), ['solo'])
  await db.exec('reset role; set role anon')
  await assert.rejects(changeEvents(changed, null), /permission denied/)
})
