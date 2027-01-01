import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { findSlots } from '../src/data/coding.ts'
import { addDays } from '../src/lib/date.ts'

const folder = new URL('../supabase/migrations/', import.meta.url)
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'

test('problem recommendation keeps old problems and links schedules, results and limits', async (t) => {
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
  const last = files.findIndex((name) => name.includes('problem_recommendation'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await db.exec('set role authenticated')
  const today = new Date().toISOString().slice(0, 10)
  const day = (n) => addDays(today, n)
  const { id: projectId } = await one(`insert into projects (name,"startDate","endDate","availableMinutes") values ('Plan',$1,$2,array_fill(200,array[7])) returning id`, [day(-30), day(60)])
  const { id: subject } = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape) values ($1,'코딩','','',1,'매일','lilac','hexagon') returning id`, [projectId])
  await db.query(`insert into planner_settings ("restDates") values (array[$1::date])`, [day(3)])
  await db.query(`insert into baekjoon_problems ("projectId",number,title,difficulty,category,"solvedOn") values ($1,1000,'A+B','브론즈 V','수학',$2), ($1,1001,'A-B','브론즈 V','수학',null)`, [projectId, day(-5)])
  const oldFields = 'owner,"projectId",number,title,difficulty,category,url,"solvedOn"::text'
  const before = await rows(`select ${oldFields} from baekjoon_problems order by number`)

  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual(await rows(`select ${oldFields} from baekjoon_problems order by number`), before, 'old problems and solved dates stay')
  assert.deepEqual(await one('select level,tags,kind,"assignedFor","taskId","solvedId",label,link from baekjoon_problems where number = 1000'), { level: null, tags: [], kind: null, assignedFor: null, taskId: null, solvedId: null, label: null, link: null })

  // 설정: 실력을 바꿀 때만 기준 시각이 바뀐다.
  const save = (rest = {}) => {
    const s = { subjectId: subject, language: 'Python', currentLevel: null, targetLevel: 10, mode: 'auto', tags: [], ...rest }
    return db.query(`insert into coding_settings (owner,"projectId","subjectId",language,"currentLevel","targetLevel",mode,tags) values ($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict (owner,"projectId") do update set language = excluded.language, "currentLevel" = excluded."currentLevel", "targetLevel" = excluded."targetLevel", mode = excluded.mode, tags = excluded.tags`,
    [alice, projectId, s.subjectId, s.language, s.currentLevel, s.targetLevel, s.mode, s.tags])
  }
  const stamp = async () => (await one('select "levelSetAt"::text as at from coding_settings')).at
  await save()
  const first = await stamp()
  await save({ language: 'Java' })
  assert.equal(await stamp(), first)
  await save({ currentLevel: 8 })
  assert.notEqual(await stamp(), first)
  await assert.rejects(save({ mode: 'pick' }), /check constraint/)
  await assert.rejects(save({ currentLevel: 12 }), /check constraint/)

  // 배정: 모두 넣거나 하나도 넣지 않는다.
  const entry = (number, date, startTime, rest = {}) => ({ number, title: `문제 ${number}`, difficulty: '실버 III', category: '동적 계획법', level: 8, tags: ['dp'], kind: 'fit', subjectId: subject, date, startTime, plannedMinutes: 40, scope: '실버 III, Python', ...rest })
  const assign = (entries) => db.query('select assign_problems($1,$2::jsonb)', [projectId, JSON.stringify(entries)])
  const counts = () => one('select (select count(*)::int from study_tasks) as tasks, (select count(*)::int from baekjoon_problems) as problems')
  const start = await counts()
  for (const bad of [
    [entry(2000, day(1), '19:00'), entry(1000, day(1), '20:00')], [entry(2000, day(1), '19:00'), entry(2000, day(1), '20:00')],
    [entry(2000, day(1), '19:00'), entry(2001, day(1), '19:20')], [entry(2000, day(3), '19:00')], [entry(2000, day(90), '19:00')], [], {},
    [entry(1_000_000_005, day(1), '19:00')], [entry(2000, day(1), '19:00', { label: 'x 1', link: 'https://x.example' })], [entry(1_000_000_005, day(1), '19:00', { label: 'x 1', link: 'javascript:x' })],
    [entry(2000, day(1), '19:00', { kind: 'hard' })], [entry(2000, day(1), '19:00', { level: 31 })],
  ]) await assert.rejects(assign(bad))
  assert.deepEqual(await counts(), start, 'a rejected assignment leaves nothing behind')
  await assign([entry(2000, day(0), '19:00'), entry(2001, day(1), '19:00'), entry(2002, day(1), '19:40')])
  const linked = await rows(`select p.number, t.title, t.scope, t."plannedMinutes", p."assignedFor" = t.date as same from baekjoon_problems p join study_tasks t on t.id = p."taskId" order by p.number`)
  assert.deepEqual(linked[0], { number: 2000, title: '백준 2000번 문제 2000', scope: '실버 III, Python', plannedMinutes: 40, same: true })
  assert.equal(linked.length, 3)
  await assert.rejects(assign([entry(2000, day(5), '19:00')]), /already assigned/)
  // 백준이 아닌 문제는 원본 사이트의 이름과 주소를 쓴다.
  await assign([entry(1_000_000_005, day(6), '19:00', { solvedId: 5, label: '정올 1234', link: 'https://jungol.example/1234' })])
  assert.deepEqual(await one('select p.url, t.title from baekjoon_problems p join study_tasks t on t.id = p."taskId" where p.number = 1000000005'), { url: 'https://jungol.example/1234', title: '정올 1234 문제 1000000005' })

  // 결과: 재던 타이머를 멈추고 일정을 끝낸다.
  const record = (number, outcome, on = today, seconds = 0) => db.query('select record_problem_result($1,$2,$3,$4,$5)', [projectId, number, outcome, on, seconds])
  const taskOf = async (number) => (await one('select "taskId" from baekjoon_problems where number = $1', [number])).taskId
  const solvedOn = async (number) => (await one('select "solvedOn"::text as d from baekjoon_problems where number = $1', [number])).d
  const task = await taskOf(2000)
  await db.query("select control_study_timer('start',$1)", [task])
  await record(2000, 'failed', today, 600)
  assert.deepEqual(await one('select done,"doneOn"::text as d,"loggedSeconds" as s from study_tasks where id = $1', [task]), { done: true, d: today, s: 600 })
  assert.equal((await one('select count(*)::int as n from study_sessions where ended_at is null')).n, 0)
  assert.equal(await solvedOn(2000), null, 'a failure is not solved')
  await record(2000, 'hint', day(-1), 999)
  assert.equal(await solvedOn(2000), day(-1))
  assert.equal((await one('select "loggedSeconds" as s from study_tasks where id = $1', [task])).s, 600, 'a finished task keeps its time')
  await record(2000, 'alone')
  assert.equal(await solvedOn(2000), day(-1), 'the first solved date stays')
  const attempts = await rows('select id,result from baekjoon_attempts order by "createdAt"')
  const undo = (result) => db.query('select remove_problem_result($1)', [attempts.find((a) => a.result === result).id])
  await undo('hint')
  assert.equal(await solvedOn(2000), today, 'the next success takes over')
  await undo('alone')
  assert.equal(await solvedOn(2000), null)
  await record(1000, 'alone')
  assert.equal(await solvedOn(1000), day(-5), 'results never change an old solved date')
  await db.query('select remove_problem_result(id) from baekjoon_attempts where number = 1000')
  assert.equal(await solvedOn(1000), day(-5))
  await assert.rejects(record(2001, 'maybe'), /Invalid result/)
  await assert.rejects(record(2001, 'alone', day(5)), /Invalid result/)
  await assert.rejects(record(9999, 'alone'), /not found/)
  await assert.rejects(db.query(`insert into baekjoon_attempts ("projectId",number,result,"triedOn") values ($1,2001,'alone',$2)`, [projectId, today]), /permission denied/)

  // 일정을 지워도 문제와 기록은 남고, 공부 시간도 남는다.
  await db.query('delete from study_tasks where id = $1', [task])
  assert.equal(await taskOf(2000), null)
  assert.equal((await one('select count(*)::int as n from baekjoon_attempts where number = 2000')).n, 1)
  assert.equal((await one('select count(*)::int as n from deleted_task_records')).n, 1)

  // 요청 제한
  const take = async (n) => (await one('select take_solved_requests($1) as ok', [n])).ok
  assert.deepEqual([await take(12), await take(12), await take(1)], [true, true, false])
  await assert.rejects(db.query('select * from solved_requests'), /permission denied/)
  await assert.rejects(take(13), /Invalid amount/)

  // 다른 계정은 보거나 바꿀 수 없다.
  await login(bob)
  for (const table of ['coding_settings', 'baekjoon_attempts', 'baekjoon_problems']) assert.equal((await rows(`select * from ${table}`)).length, 0)
  await assert.rejects(record(2001, 'alone'), /not found/)
  await assert.rejects(assign([entry(3000, day(6), '19:00')]))
  await assert.rejects(undo('failed'), /not found/)
  assert.deepEqual([await take(12), await take(1)], [true, false], 'everyone shares one limit')
  await db.exec('reset role; set role anon')
  for (const call of [`take_solved_requests(1)`, `remove_problem_result('${task}')`, `assign_problems('${projectId}','[]')`, `record_problem_result('${projectId}',1,'alone','${today}')`]) await assert.rejects(db.query(`select ${call}`), /permission denied/)
  await db.exec('reset role; set role authenticated')
  await login(alice)

  // 미리 찾은 빈 시간은 서버도 모두 받아들인다.
  let seed = 7
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const clock = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
  for (let round = 0; round < 12; round++) {
    await db.query('delete from baekjoon_problems where number >= 2000')
    await db.query('delete from study_tasks'); await db.query('delete from personal_events')
    for (let i = 0; i < 6; i++) await db.query(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes") values ($1,$2,$3,'x','',$4)`, [subject, day(random(5)), clock(1020 + random(30) * 10), 10 + random(5) * 10])
    for (let i = 0; i < 4; i++) { const at = 1020 + random(30) * 10; await db.query(`insert into personal_events (title,date,"startTime","endTime") values ('e',$1,$2,$3)`, [day(random(5)), clock(at), clock(at + 30)]) }
    const tasks = await rows('select id,"subjectId",date::text,"startTime","plannedMinutes",done from study_tasks')
    const fixedEvents = await rows('select date::text,"startTime","endTime" from personal_events')
    const { slots } = findSlots({ project: { startDate: day(-30), endDate: day(60), availableMinutes: Array(7).fill(200) }, settings: { restWeekdays: [], restDates: [day(3)] }, subjects: [{ id: subject, examDate: null, archivedAt: null }], tasks, fixedEvents },
      { subjectId: subject, from: today, days: 4, perDay: 2, startTime: clock(1080 + random(6) * 10), minutes: 30, assigned: new Map() })
    assert.ok(slots.length > 0)
    await assign(slots.map((s, i) => entry(3000 + i, s.date, s.startTime, { plannedMinutes: 30 })))
  }

  // 보관한 과목에는 넣을 수 없고, 프로젝트를 지우면 설정과 기록도 사라진다.
  await db.query('update subjects set "archivedAt" = now() where id = $1', [subject])
  await assert.rejects(assign([entry(5000, day(7), '10:00')]))
  await db.query(`insert into projects (name,"startDate","endDate") values ('Other',$1,$2)`, [today, day(9)])
  await db.query('select delete_project($1)', [projectId])
  for (const table of ['coding_settings', 'baekjoon_attempts', 'baekjoon_problems']) assert.equal((await rows(`select * from ${table}`)).length, 0)
})
