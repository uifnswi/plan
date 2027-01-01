import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { addDays } from '../src/lib/date.ts'

const folder = new URL('../supabase/migrations/', import.meta.url)
const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'

test('AI plans only add entries, recheck finished work and stay under the free limit', async (t) => {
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
  for (const name of (await readdir(folder)).sort()) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const rows = async (sql, values) => (await db.query(sql, values)).rows
  const one = async (sql, values) => (await rows(sql, values))[0]
  const as = async (role, id = '') => { await db.exec(`reset role; set role ${role}`); await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]) }
  const today = new Date().toISOString().slice(0, 10)
  const day = (n) => addDays(today, n)

  await as('authenticated', alice)
  const { id: project } = await one(`insert into projects (name,"startDate","endDate") values ('Plan',$1,$2) returning id`, [day(-5), day(30)])
  const { id: subject } = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape) values ($1,'수학','','',1,'매일','sky','pebble') returning id`, [project])
  const { id: material } = await one(`insert into materials ("subjectId",kind,title,source,unit,total,completed,sections) values ($1,'youtube','강의','','강',3,1,$2) returning id`, [subject, JSON.stringify([{ id: 'a', title: '1', done: true }, { id: 'b', title: '2', done: false }, { id: 'c', title: '3', done: false }])])
  await db.query(`insert into study_tasks ("subjectId","materialId","sectionId",date,"startTime",title,scope,"plannedMinutes",done,"doneOn") values ($1,$2,'b',$3,'09:00','끝낸 강의','',60,true,$3)`, [subject, material, day(1)])
  const entry = (n, startTime, sectionId) => ({ subjectId: subject, materialId: material, ...(sectionId ? { sectionId } : {}), date: day(n), startTime, title: '강의', scope: '', plannedMinutes: 30 })
  const apply = (entries) => db.query('select apply_ai_plan($1,$2::jsonb,120,$3,$4)', [project, JSON.stringify(entries), day(0), day(30)])
  const count = async () => (await one('select count(*)::int as n from study_tasks')).n

  await assert.rejects(apply([entry(2, '09:00', 'a')]), /already finished/, 'finished in the contents')
  await assert.rejects(apply([entry(2, '09:00', 'b')]), /already finished/, 'finished by a task')
  await assert.rejects(apply([entry(2, '09:00', 'c'), entry(3, '09:00', 'c')]), /already finished/)
  await assert.rejects(apply([entry(2, '09:00', 'x')]), /does not belong/)
  await assert.rejects(apply([entry(2, '09:00', 'c'), entry(1, '09:30')]), /conflicts/, 'an overlap with an existing entry')
  await assert.rejects(apply([entry(2, '09:00'), entry(2, '10:00'), entry(2, '11:00'), entry(2, '12:00'), entry(2, '13:00')]), /conflicts/, 'over the daily limit')
  assert.equal(await count(), 1, 'a rejected plan leaves nothing behind')

  await apply([entry(2, '09:00', 'c'), entry(1, '10:00')])
  assert.equal(await count(), 3)
  assert.deepEqual(await one(`select done,"sectionId" from study_tasks where title = '끝낸 강의'`), { done: true, sectionId: 'b' })
  await db.query('select apply_study_plan($1,$2::jsonb,120,$3,$3)', [project, JSON.stringify([entry(4, '09:00')]), day(4)])
  assert.deepEqual((await rows('select source, cardinality(task_ids) as n from plan_revisions order by n desc')), [{ source: 'ai', n: 2 }, { source: 'import', n: 1 }], 'the label does not leak into the next import')
  await as('authenticated', bob)
  await assert.rejects(apply([entry(5, '09:00')]))

  // 사용량은 서버만 적는다. 한도는 모든 사용자를 더해 센다.
  const reserve = async (owner, amount, limit = 1000) => (await one('select reserve_ai_neurons($1,$2,$3,$4) as r', [owner, 'm', amount, limit])).r
  const settle = (id, used) => db.query('select settle_ai_neurons($1,$2)', [id, used])
  const used = async () => (await one('select ai_neurons_today() as n')).n
  for (const role of ['authenticated', 'anon']) {
    await as(role, alice)
    await assert.rejects(reserve(alice, 1), /permission denied/)
    await assert.rejects(used(), /permission denied/)
    await assert.rejects(rows('select * from ai_requests'), /permission denied/)
  }
  await as('service_role')
  const first = await reserve(alice, 400)
  assert.deepEqual(await reserve(alice, 10), { reason: 'running' })
  assert.deepEqual(await reserve(bob, 700), { reason: 'limit' })
  await settle(first.id, 90)
  await settle(first.id, 0)
  assert.equal(await used(), 90, 'a settled request does not change again')
  const second = await reserve(bob, 700)
  await settle(second.id, null)
  assert.equal(await used(), 790, 'unknown usage keeps the reserved amount')
  assert.deepEqual(await reserve(alice, 211), { reason: 'limit' })
  await assert.rejects(reserve(alice, 10, 10001), /Invalid amount/)
  await db.exec('reset role')
  await db.exec(`update ai_requests set "startedAt" = "startedAt" - interval '1 day'`)
  assert.equal(await used(), 0, 'the limit comes back the next day')
})
