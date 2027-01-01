import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
const folder = new URL('../supabase/migrations/', import.meta.url)

test('archive periods are recorded by the server and readable only by their owner', async (t) => {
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
  const last = files.findIndex((name) => name.includes('archive_periods'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  const newProject = async (name) => (await one(`insert into projects (name,"startDate","endDate") values ($1,'2027-01-01','2027-12-31') returning id`, [name])).id
  const newSubject = async (projectId, name) => (await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape)
    values ($1,$2,'','',1,'매일','sky','clover') returning id`, [projectId, name])).id
  const archive = (id, on = true) => db.query('update subjects set "archivedAt" = $2 where id = $1', [id, on ? '2000-01-01' : null])
  const close = (id, status = 'completed') => db.query('update projects set status = $2 where id = $1', [id, status])
  await login(alice)
  await db.exec('set role authenticated')
  const plan = await newProject('Plan')
  const old = await newProject('Old')
  const math = await newSubject(plan, 'Math')
  const english = await newSubject(plan, 'English')
  const history = await newSubject(plan, 'History')
  await archive(math)
  await archive(english)
  await archive(english, false)
  await close(old)

  const names = ['projects', 'subjects', 'study_tasks']
  const snapshot = async () => Promise.all(names.map((name) => rows(`select * from ${name} order by id`)))
  const before = await snapshot()
  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  assert.deepEqual(await snapshot(), before, 'the migration changes no existing rows')

  // 아는 것만 옮긴다.
  const periods = (id) => rows('select * from archive_periods where "subjectId" = $1 or "projectId" = $1 order by "recordedAt", "endedAt" nulls last', [id])
  const [known] = await periods(math)
  assert.deepEqual(known.startedAt, (await one('select "archivedAt" from subjects where id = $1', [math])).archivedAt)
  assert.equal(known.endedAt, null)
  assert.equal((await periods(english)).length, 0, 'a period that was never saved is not invented')
  const [unknown] = await periods(old)
  assert.equal(unknown.startedAt, null, 'the day an old project was archived stays unknown')
  assert.ok(unknown.recordedAt)

  // 보관할 때마다 한 줄. 같은 상태로 다시 저장해도 늘지 않는다.
  await archive(history)
  await archive(history)
  assert.equal((await periods(history)).length, 1)
  await archive(history, false)
  await archive(history, false)
  await db.query(`update subjects set name = 'History 2', "archivedAt" = null where id = $1`, [history])
  const [closed] = await periods(history)
  assert.ok(closed.endedAt >= closed.startedAt && Date.now() - closed.startedAt < 60_000, 'the server decides both times')
  await archive(history)
  assert.deepEqual((await periods(history)).map((p) => p.endedAt !== null).sort(), [false, true])
  await archive(math, false)
  assert.ok((await periods(math))[0].endedAt)
  await close(old, 'active')
  assert.ok((await periods(old))[0].endedAt)
  await close(old)
  await db.query(`update projects set name = 'Old 2', status = 'completed' where id = $1`, [old])
  assert.deepEqual((await periods(old)).map((p) => [p.startedAt !== null, p.endedAt !== null]).sort(), [[false, true], [true, false]])

  // 직접 쓰거나 다른 계정의 이력을 보지 못한다.
  await assert.rejects(db.query(`insert into archive_periods (owner,"subjectId") values ($1,$2)`, [alice, math]), /permission denied/)
  await assert.rejects(db.query('update archive_periods set "endedAt" = null'), /permission denied/)
  await assert.rejects(db.query('delete from archive_periods'), /permission denied/)
  await login(bob)
  assert.equal((await rows('select id from archive_periods')).length, 0)
  await archive(english)
  await login(alice)
  assert.equal((await periods(english)).length, 0)
  await db.exec('reset role; set role anon')
  await assert.rejects(db.query('select * from archive_periods'), /permission denied/)
  await db.exec('reset role; set role authenticated')

  // 영구 삭제하면 이력도 지운다.
  await db.query('delete from subjects where id = $1', [history])
  assert.equal((await periods(history)).length, 0)
  await db.query('select delete_project($1)', [old])
  assert.equal((await periods(old)).length, 0)
  assert.equal((await rows('select id from archive_periods')).length, 1)
})
