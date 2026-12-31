import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { checkFile, FileError, fileErrorCode, fileSize, limitLabel, serverRefusal } from '../src/data/fileRules.ts'

const values = new Map()
globalThis.localStorage = { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) }
const local = await import('../src/data/localFiles.ts')

const MB = 1024 * 1024
const usage = { usedBytes: 0, ownBytes: 0, quotaBytes: 1_000_000_000, fileLimitBytes: 50 * MB }

test('refuses files over the server limit or the remaining shared space', () => {
  assert.equal(serverRefusal(50 * MB, usage), null)
  assert.equal(serverRefusal(50 * MB + 1, usage), 'too-large')
  assert.equal(serverRefusal(11 * MB, null), 'too-large', 'before the migration the old 10MB limit applies')
  assert.equal(serverRefusal(20 * MB, { ...usage, usedBytes: 990_000_000 }), 'no-space')
  assert.equal(limitLabel(50 * MB), '50MB')
  assert.equal(fileSize(1_038_071), '1MB')
  assert.equal(fileSize(800_000_000), '800MB')
})

test('separates upload failures from opening failures', () => {
  assert.equal(fileErrorCode({ status: 400, statusCode: '413' }), 'too-large')
  assert.equal(fileErrorCode({ status: 400, statusCode: '404' }), 'missing')
  assert.equal(fileErrorCode({ status: 403 }), 'auth')
  assert.equal(fileErrorCode({ status: 402 }), 'blocked')
  assert.equal(fileErrorCode(new TypeError('Failed to fetch')), 'network')
  assert.notEqual(new FileError('upload', 'network').message, new FileError('open', 'network').message)
})

test('checks PDF contents and fills in a type the browser left empty', async () => {
  const pdf = await checkFile(new File(['%PDF-1.7'], '교재.PDF', { type: '' }))
  assert.equal(pdf.type, 'application/pdf')
  assert.equal(typeof await checkFile(new File(['<html>'], 'a.pdf', { type: 'application/pdf' })), 'string')
  assert.equal(typeof await checkFile(new File(['x'], 'a.svg', { type: 'image/svg+xml' })), 'string')
  assert.equal(typeof await checkFile(new File([], 'a.png', { type: 'image/png' })), 'string')
})

test('keeps device files per account and clears only copies on sign-out', async () => {
  const blob = new Blob(['data'])
  await local.saveLocalFile('alice', 'm1', 'v1', 'cache', blob)
  await local.saveLocalFile('alice', 'm2', 'v1', 'only', blob)
  await local.saveLocalFile('bob', 'm1', 'v1', 'cache', blob)
  assert.equal(await local.readLocalFile('bob', 'm2', 'v1'), null)
  assert.equal(await local.readLocalFile('alice', 'm1', 'v2'), null, 'a replaced file must not be served from an old copy')
  assert.equal(await (await local.readLocalFile('alice', 'm1', 'v1')).text(), 'data')
  await local.clearOtherCaches('alice')
  assert.equal((await local.localUsage('bob')).cache.count, 0)
  await local.clearCachedFiles('alice')
  assert.deepEqual(await local.localUsage('alice'), { cache: { count: 0, bytes: 0 }, only: { count: 1, bytes: 4 } })
  assert.equal(local.keepsFiles('alice'), null)
  await local.setKeepsFiles('alice', true)
  assert.equal(local.keepsFiles('alice'), true)
  await local.removeLocalFiles('alice', ['m2'])
  assert.equal((await local.localUsage('alice')).only.count, 0)
})

test('reports shared usage and lists only the caller’s unlinked files', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  const migration = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, metadata jsonb, updated_at timestamptz default now() - interval '2 hours');
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `)
  await db.exec(await migration('202612310001_core.sql'))
  await db.exec(await migration('202612310012_material_files.sql'))
  const [alice, bob] = ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002']
  await db.query('insert into auth.users values ($1),($2)', [alice, bob])
  await assert.rejects(db.exec('set role anon; select public.storage_usage()'), /permission denied/)
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [alice])
  const { rows: [project] } = await db.query(`insert into projects (name,"startDate","endDate") values ('P','2027-01-01','2027-01-31') returning id`)
  const { rows: [subject] } = await db.query(`insert into subjects ("projectId",name,goal,"currentLevel",priority,"minimumFrequency",color,shape)
    values ($1,'S','','',1,'','sky','clover') returning id`, [project.id])
  const add = async (content) => (await db.query(`insert into materials ("subjectId",kind,title,source,unit,total,completed,content)
    values ($1,'textbook','T','','쪽',1,0,$2) returning id`, [subject.id, JSON.stringify(content)])).rows[0].id
  const file = { type: 'file', name: 'a.pdf', mimeType: 'application/pdf' }
  const legacy = await add(file)
  const current = await add({ ...file, path: `${alice}/m/new` })
  const device = await add({ ...file, local: 'x' })
  assert.ok(current)
  await db.exec('reset role')
  for (const [name, size, age] of [
    [`${alice}/${legacy}`, 10, 2], [`${alice}/m/new`, 20, 2], [`${alice}/m/old`, 30, 2], [`${alice}/${device}`, 40, 2],
    [`${alice}/m/uploading`, 50, 0], [`${bob}/x`, 100, 2],
  ]) await db.query(`insert into storage.objects values ('study-materials',$1,$2,now() - $3 * interval '1 hour')`, [name, JSON.stringify({ size }), age])
  await db.exec('set role authenticated')
  const { rows: [{ storage_usage: value }] } = await db.query('select storage_usage()')
  assert.deepEqual(value, { usedBytes: 250, ownBytes: 150, quotaBytes: 1_000_000_000, fileLimitBytes: 52428800 })
  const { rows } = await db.query('select unused_material_files() as name order by 1')
  assert.deepEqual(rows.map((row) => row.name).sort(), [`${alice}/${device}`, `${alice}/m/old`].sort())
})
