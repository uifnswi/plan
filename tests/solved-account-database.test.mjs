import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { addDays } from '../src/lib/date.ts'

const folder = new URL('../supabase/migrations/', import.meta.url)
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'

test('a solved.ac account syncs without duplicates, keeps the past and can be forgotten', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    -- Supabase가 새 표와 함수에 기본으로 주는 권한. 거두지 않은 권한이 있으면 아래 검사에서 드러난다.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, service_role;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, metadata jsonb, updated_at timestamptz);
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `)
  for (const name of (await readdir(folder)).sort()) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const as = async (role, id = '') => { await db.exec(`reset role; set role ${role}`); await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]) }
  // 한국 시간의 오늘
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
  const day = (n) => addDays(today, n)
  await as('authenticated', alice)
  const { id: projectId } = await one(`insert into projects (name,"startDate","endDate") values ('Plan',$1,$2) returning id`, [day(-60), day(60)])
  const { id: subject } = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape) values ($1,'코딩','','',1,'매일','lilac','hexagon') returning id`, [projectId])
  await db.query(`insert into baekjoon_problems ("projectId",number,title,difficulty,category,"solvedOn") values ($1,1000,'A+B','브론즈 V','수학',$2), ($1,1001,'A-B','브론즈 V','수학',null)`, [projectId, day(-5)])
  const entry = (number, n, startTime) => ({ number, title: `문제 ${number}`, difficulty: '실버 III', category: 'x', level: 8, tags: ['dp'], kind: 'fit', subjectId: subject, date: day(n), startTime, plannedMinutes: 40, scope: 'x' })
  await db.query('select assign_problems($1,$2::jsonb)', [projectId, JSON.stringify([entry(2000, 0, '10:00'), entry(2001, 0, '11:00'), entry(2002, 2, '10:00'), entry(2003, 0, '12:00'), entry(2004, 1, '12:00')])])
  await db.exec('reset role')
  // 2001번의 일정은 사흘 전 것이고, 모두 열흘 전에 배정했다.
  await db.query(`update study_tasks set date = $1 where id = (select "taskId" from baekjoon_problems where number = 2001)`, [day(-3)])
  await db.query(`update baekjoon_problems set "assignedAt" = now() - interval '10 days' where "taskId" is not null`)
  await db.query(`insert into catalog_cache (owner,key,value) values ($1,'solved4:dp:1-2:1','{}'), ($1,'book:1','{}')`, [alice])

  const connect = (owner, id = 7, auto = false) => db.query('select connect_solved_account($1,$2,$3,$4,$5,$6,$7)', [owner, id, 'me', 'sealed-a', new Date(Date.now() + 3_600_000).toISOString(), 'sealed-r', auto])
  const solve = (problemId, at, rest = {}) => ({ problemId, subId: '', number: problemId, title: `문제 ${problemId}`, label: null, level: 8, at, solved: true, ...rest })
  const apply = async (events, owner = alice) => (await one('select apply_solved_events($1,$2::jsonb) as n', [owner, JSON.stringify(events)])).n
  const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString()
  const taskOf = (number) => one('select t.date::text, t.done, t."doneOn"::text as on, t."studiedSeconds" as s, t."loggedSeconds" as l from baekjoon_problems p join study_tasks t on t.id = p."taskId" where p.number = $1', [number])
  const solvedOn = async (number) => (await one('select "solvedOn"::text as d from baekjoon_problems where number = $1', [number])).d

  // 서버만 연결을 저장하고, 토큰은 본인도 브라우저에서 읽을 수 없다.
  await as('authenticated', alice)
  await assert.rejects(connect(alice), /permission denied/)
  await assert.rejects(apply([]), /permission denied/)
  await as('service_role')
  await assert.rejects(apply([]), /Not connected/)
  await connect(alice, 7, true)
  assert.deepEqual((await rows('select key from catalog_cache')).map((r) => r.key), ['book:1'], 'pools saved before connecting are dropped')
  await as('authenticated', alice)
  assert.deepEqual(await one('select handle,"syncedAt" from solved_accounts'), { handle: 'me', syncedAt: null })
  for (const table of ['solved_tokens', 'solved_states']) await assert.rejects(rows(`select * from ${table}`), /permission denied/)
  for (const change of [`update solved_accounts set tier = 30`, `delete from solved_solves`, `update solved_settings set "startedOn" = '2020-01-01'`, `insert into solved_settings values ('${alice}',true,'2020-01-01')`]) await assert.rejects(db.exec(change), /permission denied/)
  await db.exec('update solved_settings set "autoSync" = false')
  assert.deepEqual(await one('select "autoSync" as a,"startedOn"::text as d from solved_settings'), { a: false, d: today })

  // 한국 시간으로 날짜를 정하고, 같은 기록을 여러 번 받아도 한 번만 남긴다.
  await db.query("select control_study_timer('start',(select \"taskId\" from baekjoon_problems where number = 2000))")
  await as('service_role')
  const now = new Date(Date.now() - 1000).toISOString()
  const history = [
    solve(9000, '2026-12-01T15:30:00Z'), solve(9000, '2026-12-20T00:00:00Z'), solve(9001, '2026-12-01T14:59:00Z'), solve(9002, ago(1), { number: null, subId: 'b', label: 'x 1' }),
    solve(1000, ago(20)), solve(1001, ago(20)), solve(2000, now), solve(2001, ago(1)), solve(2002, now), solve(2003, ago(40)),
  ]
  assert.equal(await apply(history), 2, 'only tasks from today on that were solved after the assignment are finished')
  const saved = () => rows('select "problemId" as id,"subId" as sub,"solvedOn"::text as d from solved_solves order by 1')
  const before = await saved()
  assert.equal(before.length, 9)
  assert.deepEqual(before.filter((s) => s.id === 9000 || s.id === 9001).map((s) => s.d), ['2026-12-02', '2026-12-01'], 'Korean midnight separates the days, and the first solve is kept')
  assert.equal(await apply(history), 0)
  assert.deepEqual(await saved(), before)

  // 목록에서만 안 풀이는 날짜가 없고, 나중에 날짜를 받으면 채워진다. 이미 있는 날짜는 덮지 않는다.
  const list = (ids) => db.query(`insert into solved_solves (owner,"problemId","subId",number,title,level) select $1,x,'',x,'목록',3 from unnest($2::int[]) x on conflict (owner,"problemId","subId") do nothing`, [alice, ids])
  await list([9000, 9500, 2004])
  const unknown = () => rows('select "problemId" as id from solved_solves where "solvedAt" is null and "clearedAt" is null order by 1')
  assert.deepEqual(await unknown(), [{ id: 2004 }, { id: 9500 }])
  assert.equal(await apply([]), 0)
  assert.deepEqual([await solvedOn(2004), (await taskOf(2004)).done], [null, false], 'no date is made up and no task is finished')
  await apply([solve(9500, '2026-12-05T00:00:00Z')])
  assert.deepEqual(await unknown(), [{ id: 2004 }])
  await db.query('delete from solved_solves where "problemId" in (9500, 2004)')
  assert.deepEqual(await saved(), before)

  const first = await taskOf(2000)
  assert.deepEqual([first.date, first.done, first.on, first.l], [today, true, today, 0])
  assert.equal((await one('select count(*)::int as n from study_sessions where ended_at is null')).n, 0, 'the running timer stops and keeps its time')
  assert.deepEqual([(await taskOf(2002)).done, (await taskOf(2002)).date], [true, day(2)], 'the planned date stays')
  assert.equal((await taskOf(2001)).done, false, 'a past plan waits for the user')
  assert.equal((await taskOf(2003)).done, false, 'a solve before the assignment does not finish the task')
  assert.deepEqual([await solvedOn(1000), await solvedOn(2001), await solvedOn(2004)], [day(-5), new Date(Date.parse(ago(1)) + 9 * 3_600_000).toISOString().slice(0, 10), null], 'a date the user wrote is never replaced')

  // 사용자가 완료를 취소하면 다시 끝내지 않고, 직접 적은 결과와 시간은 그대로다.
  await as('authenticated', alice)
  await db.query(`update study_tasks set done = false, "doneOn" = null where id = (select "taskId" from baekjoon_problems where number = 2002)`)
  await db.query(`select record_problem_result($1,2001,'hint',$2,1200)`, [projectId, day(-1)])
  await db.query(`select record_problem_result($1,2000,'alone',$2,0)`, [projectId, today])
  await as('service_role')
  assert.equal(await apply(history), 0)
  assert.equal((await taskOf(2002)).done, false)
  assert.equal((await taskOf(2001)).l, 1200)

  // 취소된 풀이는 빠지고, 다시 맞히면 그 뒤의 날짜가 남는다.
  await apply([solve(9001, ago(2), { solved: false })])
  assert.equal((await one('select "solvedOn" as d from solved_solves where "problemId" = 9001')).d, null)
  await apply([solve(9001, ago(1)), solve(9001, ago(2), { solved: false }), solve(9001, '2026-12-01T14:59:00Z'), solve(1001, ago(3), { solved: false })])
  assert.ok((await one('select "solvedAt" as d from solved_solves where "problemId" = 9001')).d > new Date(ago(2)))
  assert.equal(await solvedOn(1001), null)
  await apply([solve(1001, ago(1))])
  assert.notEqual(await solvedOn(1001), null)

  // 다른 계정은 보지 못하고, 다른 사람의 연결을 끊지 못한다.
  await connect(bob, 7)
  await as('authenticated', bob)
  assert.equal((await rows('select * from solved_solves')).length, 0)
  assert.equal((await rows('select * from solved_accounts')).length, 1)
  await assert.rejects(db.query('select forget_solved_account($1)', [alice]), /permission denied/)
  await as('anon')
  for (const table of ['solved_accounts', 'solved_settings', 'solved_solves']) await assert.rejects(rows(`select * from ${table}`), /permission denied/)

  // 끊으면 받은 것만 사라진다.
  await as('service_role')
  await db.query(`insert into solved_states (owner,state,verifier,"redirectUri","autoSync") values ($1,'s','v','u',true)`, [alice])
  await db.exec('reset role')
  const own = () => rows(`select id,date::text,done,"doneOn"::text as on,"studiedSeconds","loggedSeconds" from study_tasks order by id`)
  const records = () => rows('select id,number,result,"triedOn"::text from baekjoon_attempts order by id')
  const [tasks, attempts] = [await own(), await records()]
  await as('service_role')
  await db.query('select forget_solved_account($1)', [alice])
  await db.exec('reset role')
  for (const table of ['solved_accounts', 'solved_tokens', 'solved_states', 'solved_solves']) assert.equal((await rows(`select * from ${table} where owner = $1`, [alice])).length, 0, table)
  assert.equal((await rows('select * from solved_tokens')).length, 1, 'another account stays connected')
  assert.deepEqual([await own(), await records()], [tasks, attempts], 'schedules, results and study time stay')
  assert.deepEqual([await solvedOn(1000), await solvedOn(1001), await solvedOn(2000), await solvedOn(2001), await solvedOn(2002)], [day(-5), null, today, day(-1), null], 'only dates the user wrote remain')
  assert.equal((await one('select count(*)::int as n from baekjoon_problems')).n, 7)

  // 다시 연결하면 기록이 돌아오고 시작한 날과 일정은 그대로다.
  await db.query(`update solved_settings set "startedOn" = $1 where owner = $2`, [day(-30), alice])
  await as('service_role')
  await connect(alice)
  assert.equal(await apply(history), 0)
  await db.exec('reset role')
  assert.equal((await saved()).length, 9)
  assert.deepEqual([await own(), await records()], [tasks, attempts])
  assert.equal((await one('select "startedOn"::text as d from solved_settings where owner = $1', [alice])).d, day(-30))
  // 다른 solved.ac 계정으로 바꾸면 앞 계정의 기록이 섞이지 않는다.
  await as('service_role')
  await connect(alice, 8)
  assert.equal((await rows('select * from solved_solves where owner = $1', [alice])).length, 0)
  await db.exec('reset role')
  await db.query('delete from auth.users where id = $1', [alice])
  assert.equal((await rows('select * from solved_tokens where owner = $1', [alice])).length, 0)
})
