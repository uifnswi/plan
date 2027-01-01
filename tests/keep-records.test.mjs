import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
const folder = new URL('../supabase/migrations/', import.meta.url)

test('deleting a schedule keeps its study records for the owner only', async (t) => {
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
  const last = files.findIndex((name) => name.includes('keep_study_records'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const one = async (sql, values) => (await db.query(sql, values)).rows[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await db.exec('set role authenticated')
  const project = await one(`insert into projects (name,"startDate","endDate") values ('Plan','2027-01-01','2027-12-31') returning id`)
  await db.query(`insert into projects (name,"startDate","endDate") values ('Other','2027-01-01','2027-12-31')`)
  const newSubject = () => one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape)
    values ($1,'Math','','',1,'매일','sky','clover') returning id`, [project.id])
  const subject = await newSubject()
  const add = async (title, values = {}) => (await one(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes","studiedSeconds",done,"doneOn","loggedSeconds")
    values ($1,'2027-02-01','09:00',$2,'',30,$3,$4,$5,$6) returning id`, [values.subjectId ?? subject.id, title, values.studied ?? 0, Boolean(values.logged), values.logged ? '2027-02-02' : null, values.logged ?? 0])).id
  const timer = (action, id) => db.query('select control_study_timer($1,$2)', [action, id])
  const remove = (id) => db.query('delete from study_tasks where id = $1', [id])
  const kept = async () => (await db.query('select * from deleted_task_records order by title')).rows

  // 마이그레이션 전에 있던 기록은 그대로 남는다.
  const timed = await add('timed', { studied: 50 })
  await timer('start', timed); await timer('break', timed); await timer('pause', timed)
  const before = [await one('select count(*)::int n, sum("studiedSeconds")::int s from study_tasks'), await one('select count(*)::int n from study_sessions')]
  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual([await one('select count(*)::int n, sum("studiedSeconds")::int s from study_tasks'), await one('select count(*)::int n from study_sessions')], before)

  const session = await one("select id from study_sessions where kind = 'study'")
  await db.query('select correct_study_session($1,120,0)', [session.id])
  await remove(timed)
  await remove(await add('logged', { logged: 600 }))
  await remove(await add('unused'))
  let rows = await kept()
  assert.deepEqual(rows.map((r) => [r.title, r.studiedSeconds, r.loggedSeconds]), [['logged', 0, 600], ['timed', 170, 0]])
  assert.deepEqual(rows[1].sessions.map((s) => [s.kind, s.creditedSeconds]), [['study', 120], ['break', null]])
  assert.equal((await db.query('select id from study_sessions')).rows.length, 0)

  // 재는 중에 지워도 그때까지의 시간이 남고, 다른 타이머를 시작할 수 있다.
  const running = await add('running')
  await timer('start', running)
  await db.exec('reset role')
  await db.query("update study_sessions set started_at = now() - interval '90 seconds' where task_id = $1", [running])
  await db.exec('set role authenticated')
  await remove(running)
  rows = await kept()
  assert.ok(rows[1].studiedSeconds >= 90 && rows[1].studiedSeconds < 100)
  assert.ok(rows[1].sessions[0].endedAt)
  const next = await add('next')
  await timer('start', next); await timer('pause', next)

  await assert.rejects(db.query('delete from deleted_task_records'), /permission denied/)
  await assert.rejects(db.query('update deleted_task_records set "studiedSeconds" = 1'), /permission denied/)
  await login(bob)
  assert.equal((await kept()).length, 0)
  await login(alice)

  // 과목, 프로젝트, 계정을 지우는 것은 막지 않고 기록도 함께 지운다.
  const other = await newSubject()
  await remove(await add('kept', { subjectId: other.id, logged: 60 }))
  await add('remaining', { subjectId: other.id, logged: 60 })
  assert.equal((await kept()).length, 4)
  await db.query('delete from subjects where id = $1', [other.id])
  assert.equal((await kept()).length, 3)
  await add('last', { logged: 60 })
  await db.query('select delete_project($1)', [project.id])
  assert.equal((await kept()).length, 0)
  const alone = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape)
    select id,'S','','',1,'매일','sky','clover' from projects limit 1 returning id`)
  await remove(await add('a', { subjectId: alone.id, logged: 60 }))
  await add('b', { subjectId: alone.id, logged: 60 })
  await db.exec('reset role')
  await db.query('delete from auth.users where id = $1', [alice])
  assert.equal((await one('select count(*)::int n from deleted_task_records')).n, 0)
})
