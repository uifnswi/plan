import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
const folder = new URL('../supabase/migrations/', import.meta.url)

test('archiving hides a subject or project from planning and alerts but keeps every record', async (t) => {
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
  const last = files.findIndex((name) => name.includes('archive'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await db.exec('set role authenticated')

  const today = new Date().toISOString().slice(0, 10)
  const day = (n) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
  const newProject = async (name) => (await one(`insert into projects (name,"startDate","endDate","availableMinutes","autoReplan")
    values ($1,$2,$3,array[60,60,60,60,60,60,60],true) returning id`, [name, day(-10), day(10)])).id
  const newSubject = async (projectId, name) => (await one(`insert into subjects ("projectId",name,goal,"currentLevel","examDate",priority,"minimumFrequency",color,shape)
    values ($1,$2,'','',$3,1,'매일','sky','clover') returning id`, [projectId, name, day(3)])).id
  const newTask = async (subjectId, title, date, startTime = '09:00') => (await one(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes")
    values ($1,$2,$3,$4,'',60) returning id`, [subjectId, date, startTime, title])).id
  const plan = await newProject('Plan')
  const other = await newProject('Other')
  const math = await newSubject(plan, 'Math')
  const english = await newSubject(plan, 'English')
  const history = await newSubject(other, 'History')
  const mathMissed = await newTask(math, 'math missed', day(-1))
  const mathToday = await newTask(math, 'math today', today)
  const englishMissed = await newTask(english, 'english missed', day(-1))
  const historyToday = await newTask(history, 'history today', today)
  await db.query(`insert into materials ("subjectId",kind,title,source,unit,total,completed) values ($1,'textbook','Book','','쪽',100,40)`, [math])
  await db.query(`insert into baekjoon_problems ("projectId",number,title,difficulty,category,"solvedOn") values ($1,1000,'A+B','B','M',$2)`, [plan, today])
  const deleted = await newTask(math, 'deleted', day(-2))
  await db.query('select add_study_time($1,600)', [deleted])
  await db.query('delete from study_tasks where id = $1', [deleted])

  const kept = ['projects', 'subjects', 'materials', 'study_tasks', 'study_sessions', 'deleted_task_records', 'baekjoon_problems']
  const snapshot = async () => Object.fromEntries(await Promise.all(kept.map(async (name) => [name, await rows(`select to_jsonb(x) - 'archivedAt' as row from ${name} x order by 1`)])))
  const before = await snapshot()
  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual(await snapshot(), before, 'the migration changes no rows')
  assert.equal((await rows('select id from subjects where "archivedAt" is not null')).length, 0)

  // 다른 계정은 보관하지도, 보관된 것을 보지도 못한다.
  const archive = (id, on = true) => rows('update subjects set "archivedAt" = $2 where id = $1 returning "archivedAt"', [id, on ? '2000-01-01' : null])
  const close = (id, status = 'completed') => rows('update projects set status = $2 where id = $1 returning id', [id, status])
  await login(bob)
  assert.equal((await archive(math)).length, 0)
  assert.equal((await close(plan)).length, 0)
  await login(alice)

  // 재던 타이머는 보관하는 순간 멈추고 시간이 남는다.
  await db.query("select control_study_timer('start',$1)", [mathToday])
  await db.exec('reset role')
  await db.query("update study_sessions set started_at = now() - interval '90 seconds'")
  await db.exec('set role authenticated')
  const [{ archivedAt }] = await archive(math)
  assert.ok(Date.now() - archivedAt.getTime() < 60_000, 'the server decides when it was archived')
  assert.deepEqual((await archive(math))[0].archivedAt, archivedAt, 'archiving twice keeps the first time')
  assert.equal((await rows('select id from study_sessions where ended_at is null')).length, 0)
  assert.ok((await one('select "studiedSeconds" s from study_tasks where id = $1', [mathToday])).s >= 90)
  const counts = async () => Object.fromEntries(await Promise.all(kept.map(async (name) => [name, (await rows(`select 1 from ${name}`)).length])))
  assert.deepEqual(await counts(), { projects: 2, subjects: 3, materials: 1, study_tasks: 4, study_sessions: 1, deleted_task_records: 1, baekjoon_problems: 1 })
  await login(bob)
  assert.deepEqual(Object.values(await counts()), kept.map(() => 0))
  await login(alice)

  // 새 일정은 직접 넣기, 과목 바꾸기, 계획 가져오기 모두 막는다. 이미 있는 일정은 고칠 수 있다.
  await assert.rejects(newTask(math, 'new', today, '20:00'), /Archived/)
  await assert.rejects(db.query('update study_tasks set "subjectId" = $1 where id = $2', [math, englishMissed]), /Archived/)
  await db.query('update study_tasks set "subjectId" = $1, scope = $2 where id = $3', [math, 'edited', mathMissed])
  const entry = { date: day(1), startTime: '09:00', title: 'Imported', scope: '', plannedMinutes: 30 }
  const apply = (subjectId, date = day(1), ids = []) => db.query('select apply_study_plan($1,$2,60,$3,$3,$4)', [plan, JSON.stringify([{ ...entry, subjectId, date }]), date, ids])
  await assert.rejects(apply(math), /conflicts/)
  await apply(english)
  await assert.rejects(apply(english, day(-1), [mathMissed]), /changed/)

  // 재조정은 보관한 과목을 옮기지 않고, 그 과목의 남은 일정을 피하지도 않는다.
  assert.deepEqual((await one('select replan_missed_tasks($1,$2) r', [plan, today])).r, { moved: 1, unplaced: 0 })
  const where = async (id) => one('select date::text, "startTime" from study_tasks where id = $1', [id])
  assert.deepEqual(await where(englishMissed), { date: today, startTime: '09:00' })
  assert.deepEqual(await where(mathMissed), { date: day(-1), startTime: '09:00' })
  const [move] = (await one("select moves from plan_revisions where kind = 'replan' and restored_at is null")).moves
  assert.deepEqual([move.id, move.date, move.time], [englishMissed, day(-1), '09:00'], 'reports read where the plan was before')

  // 알림
  await db.query(`insert into push_subscriptions (endpoint,p256dh,auth_key,time_zone,daily_time,weekly)
    values ('https://fcm.googleapis.com/test-not-a-live-subscription',repeat('a',87),repeat('a',22),'UTC','09:00',false)`)
  const alerts = async (at = `${today}T09:02:00Z`) => {
    await db.exec('reset role')
    const found = (await rows('select kind from claim_push_notifications($1)', [at])).map((r) => r.kind).sort()
    await db.exec('delete from push_deliveries')
    await db.exec('set role authenticated')
    return found
  }
  const exam = `${today}T09:02:00Z`
  // 재조정 알림은 10분 안의 기록만 보낸다. 테스트를 돌린 시각이 아래 결과에 섞이지 않게 기록 시각을 정해 둔다.
  await db.exec('reset role')
  await db.query("update plan_revisions set created_at = $1 where kind = 'replan'", [`${today}T12:00:00Z`])
  await db.exec('set role authenticated')
  assert.deepEqual(await alerts(exam), ['daily', 'exam', 'exam', 'start', 'start'], 'English and History only')
  await archive(english)
  assert.deepEqual(await alerts(exam), ['daily', 'exam', 'start'], 'History only')
  const replanned = `${today}T12:00:00Z`
  assert.ok(!(await alerts(replanned)).includes('replan'))
  await archive(english, false)
  assert.ok((await alerts(replanned)).includes('replan'))

  // 프로젝트 보관은 기존 끝내기와 같은 상태를 쓴다.
  await db.query("select control_study_timer('start',$1)", [historyToday])
  await close(other)
  assert.equal((await rows('select id from study_sessions where ended_at is null')).length, 0)
  await assert.rejects(newTask(history, 'new', today, '20:00'), /Archived/)
  assert.deepEqual(await alerts(exam), ['daily', 'exam', 'start'], 'English only')
  await close(other, 'active')
  await newTask(history, 'new', today, '20:00')

  // 다시 활성화하면 처음처럼 쓴다.
  const archivedRows = await snapshot()
  await archive(math, false)
  assert.deepEqual(await snapshot(), archivedRows, 'reactivating changes no record')
  assert.equal((await rows('select id from study_sessions where ended_at is null')).length, 0, 'the stopped timer stays stopped')
  await newTask(math, 'again', today, '21:00')
  assert.equal((await alerts(exam)).filter((kind) => kind === 'exam').length, 3)

  // 영구 삭제는 보관한 뒤에도 그대로 동작한다.
  await archive(math)
  await db.query('delete from subjects where id = $1', [math])
  assert.equal((await rows('select id from deleted_task_records')).length, 0)
  assert.equal((await rows('select number from baekjoon_problems')).length, 1)
  await close(plan)
  await db.query('select delete_project($1)', [plan])
  assert.equal((await rows('select number from baekjoon_problems')).length, 0)
  assert.equal((await rows('select id from projects')).length, 1)
})
