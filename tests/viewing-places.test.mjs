import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
const folder = new URL('../supabase/migrations/', import.meta.url)

test('viewing places keep the newest record and leave study progress alone', async (t) => {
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
  const last = files.findIndex((name) => name.includes('viewing_places'))
  for (const name of files.slice(0, last)) await db.exec(await readFile(new URL(name, folder), 'utf8'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  const one = async (sql, values) => (await db.query(sql, values)).rows[0]
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await db.exec('set role authenticated')
  const project = await one(`insert into projects (name,"startDate","endDate") values ('Plan','2027-01-01','2027-12-31') returning id`)
  const subject = await one(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape)
    values ($1,'Math','','',1,'매일','sky','clover') returning id`, [project.id])
  const book = await one(`insert into materials ("subjectId",kind,title,source,unit,total,completed,sections)
    values ($1,'textbook','Book','','쪽',300,42,'[{"id":"a","title":"1","range":"","done":true}]') returning *`, [subject.id])

  // 기존 자료와 진도는 마이그레이션 전후가 같다.
  await db.exec('reset role')
  await db.exec(await readFile(new URL(files[last], folder), 'utf8'))
  await db.exec('set role authenticated')
  const save = (item, place, age, id = book.id) => db.query('select save_viewing_place($1,$2,$3,$4)', [id, item, place, age])
  const places = async () => (await db.query('select item, place from viewing_places order by item')).rows.map((r) => [r.item, r.place])

  await save('pdf', 10, 60_000)
  await save('pdf', 50, 1_000)
  await save('pdf', 11, 30_000)
  assert.deepEqual(await places(), [['pdf', 50]], 'an older record sent late is ignored')
  // 기기 시계가 미래여도 서버 시각보다 뒤로 가지 않아 다음 저장을 막지 않는다.
  await save('pdf', 51, -86_400_000)
  await save('pdf', 52, 0)
  assert.deepEqual(await places(), [['pdf', 52]])
  await save('video:abcdefghi-_', 125, 0)
  assert.deepEqual(await places(), [['pdf', 52], ['video:abcdefghi-_', 125]])
  assert.deepEqual(await one('select * from materials where id = $1', [book.id]), book, 'study progress is untouched')

  await assert.rejects(save('page', 1, 0), /viewing_places_item_check/)
  await assert.rejects(save('pdf', -1, 0), /viewing_places_place_check/)
  await assert.rejects(db.query('update viewing_places set place = 1'), /permission denied/)
  await assert.rejects(db.query('delete from viewing_places'), /permission denied/)

  await login(bob)
  assert.deepEqual(await places(), [])
  await save('pdf', 1, 0)
  await login(alice)
  assert.deepEqual((await places())[0], ['pdf', 52], 'another account cannot change it')
  await db.exec('reset role; set role anon')
  await assert.rejects(save('pdf', 1, 0), /permission denied/)
  await db.exec('reset role; set role authenticated')

  await db.query('delete from materials where id = $1', [book.id])
  assert.deepEqual(await places(), [])
  await save('pdf', 5, 0)
  assert.deepEqual(await places(), [], 'a deleted material is ignored without an error')
})
