import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const alice = '00000000-0000-0000-0000-000000000001'
const bob = '00000000-0000-0000-0000-000000000002'
const migration = (file) => readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8')

test('migrations enforce account isolation and validate plan imports atomically', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable
      as $$ select string_to_array($1, '/') $$;
  `)
  await db.exec(await migration('202612310001_core.sql'))
  await db.exec(await migration('202612310002_plan_import.sql'))
  await db.exec(await migration('202612310003_timer.sql'))
  await db.exec(await migration('202612310004_replan.sql'))
  await db.exec(await migration('202612310005_resource_metadata.sql'))
  await db.exec(await migration('202612310006_material_progress.sql'))
  await db.exec(await migration('202612310007_baekjoon.sql'))
  await db.exec(await migration('202612310008_plan_apply.sql'))
  await db.exec(await migration('202612310009_timer_records.sql'))
  await db.exec(await migration('202612310010_catalog_cache.sql'))
  await db.exec(await migration('202612310011_web_push.sql'))
  await db.exec(await migration('202612310013_catalog_cache_size.sql'))
  await db.query('insert into auth.users values ($1), ($2)', [alice, bob])
  await db.exec('set role authenticated')
  const login = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await login(alice)
  await assert.rejects(db.query('select * from claim_push_notifications()'), /permission denied/)
  const endpoint = 'https://fcm.googleapis.com/test-not-a-live-subscription'
  await db.query(`insert into push_subscriptions (endpoint,p256dh,auth_key,time_zone,daily_time)
    values ($1,repeat('a',87),repeat('a',22),'UTC','19:00')`, [endpoint])
  await db.query("insert into resource_metadata (video_id, title) values ('rfscVS0vtbw', 'Python tutorial')")
  const { rows: [project] } = await db.query(`
    insert into projects (name, "startDate", "endDate") values ('Plan', '2027-01-01', '2027-01-31') returning id
  `)
  const { rows: [subject] } = await db.query(`
    insert into subjects ("projectId", name, goal, "currentLevel", priority, "minimumFrequency", color, shape)
    values ($1, 'Math', 'Practice', '1', 1, 'weekly', 'sky', 'clover') returning id
  `, [project.id])
  await assert.rejects(db.query('select delete_project($1)', [project.id]), /last project/)
  await db.exec(`
    insert into planner_settings ("restDates") values (array['2027-01-10'::date]);
    insert into personal_events (title, date, "startTime", "endTime")
    values ('Appointment', '2027-01-07', '09:00', '10:00');
  `)

  const entry = { subjectId: subject.id, date: '2027-01-06', startTime: '09:30', title: 'Practice', scope: 'Unit one', plannedMinutes: 45 }
  const importPlan = (entries, minutes = 60) =>
    db.query('select import_study_plan($1, $2::jsonb, $3)', [project.id, JSON.stringify(entries), minutes])

  for (const input of [
    [entry, entry],
    [entry, { ...entry, date: '2027-02-01' }],
    [{ ...entry, date: '2027-01-10' }],
    [{ ...entry, date: '2027-01-07' }],
  ]) await assert.rejects(importPlan(input), /conflicts/)
  await assert.rejects(importPlan([entry], 30), /conflicts/)
  assert.equal((await db.query('select id from study_tasks')).rows.length, 0)
  await importPlan([entry])
  await assert.rejects(importPlan([entry]), /conflicts/)
  assert.equal((await db.query('select id from plan_revisions')).rows.length, 1)
  const { rows: [task] } = await db.query('select id from study_tasks')
  const { rows: [updated] } = await db.query('select "studiedSeconds" from add_study_time($1, 10)', [task.id])
  assert.equal(updated.studiedSeconds, 10)
  await db.query("select control_study_timer('start', $1)", [task.id])
  await db.query("select control_study_timer('start', $1)", [task.id])
  assert.equal((await db.query('select id from study_sessions where ended_at is null')).rows.length, 1)

  await login(bob)
  assert.equal((await db.query('select title from resource_metadata')).rows.length, 0)
  assert.equal((await db.query('select id from study_sessions')).rows.length, 0)
  await assert.rejects(db.query("select control_study_timer('start', $1)", [task.id]), /unfinished task/)
  assert.equal((await db.query('select id from projects')).rows.length, 0)
  assert.equal((await db.query('select id from plan_revisions')).rows.length, 0)
  assert.equal((await db.query('update study_tasks set title = $1 where id = $2 returning id', ['Changed', task.id])).rows.length, 0)
  await assert.rejects(importPlan([entry]), /no rows/)
  await assert.rejects(db.query(`
    insert into study_tasks ("subjectId", date, "startTime", title, scope, "plannedMinutes")
    values ($1, '2027-01-01', '09:00', 'Other', '', 1)
  `, [subject.id]), /foreign key/)
  await login(alice)
  await db.query("select control_study_timer('pause', $1)", [task.id])
  assert.equal((await db.query('select id from study_sessions where ended_at is null')).rows.length, 0)

  const today = new Date().toISOString().slice(0, 10)
  await db.query(`update projects set "startDate" = $2::date - 10, "endDate" = $2::date + 2,
    "availableMinutes" = array[45,45,45,45,45,45,45], "autoReplan" = true where id = $1`, [project.id, today])
  await db.query(`
    insert into study_tasks ("subjectId", date, "startTime", title, scope, "plannedMinutes", locked)
    values ($1, $2::date - 1, '09:30', 'Missed', '', 45, false),
           ($1, $2::date - 1, '09:30', 'Locked', '', 45, true),
           ($1, $2::date - 2, '09:30', 'Missed earlier', '', 45, false)
  `, [subject.id, today])
  await db.query(`insert into personal_events (title,date,"startTime","endTime")
    values ('Appointment',$1,'09:00','10:00')`, [today])
  const replan = async () => (await db.query('select replan_missed_tasks($1,$2) as result', [project.id,today])).rows[0].result
  assert.deepEqual(await replan(), { moved: 2, unplaced: 0 })
  assert.deepEqual(await replan(), { moved: 0, unplaced: 0 })
  const { rows: [moved] } = await db.query(`select date::text, "startTime" from study_tasks where title = 'Missed earlier'`)
  assert.equal(moved.date, today)
  assert.equal(moved.startTime, '10:00')
  const { rows: [revision] } = await db.query("select id from plan_revisions where kind = 'replan'")
  await db.query('select restore_replan($1)', [revision.id])
  assert.deepEqual(await replan(), { moved: 0, unplaced: 0 })
  await db.query("update study_tasks set locked = false where title in ('Missed', 'Missed earlier')")
  assert.deepEqual(await replan(), { moved: 2, unplaced: 0 })
  const { rows: [material] } = await db.query(`
    insert into materials ("subjectId",kind,title,source,unit,total,completed,sections)
    values ($1,'course','Course','Manual','lesson',1,0,'[{"id":"lesson-1","title":"Introduction","range":"","done":false}]')
    returning id`, [subject.id])
  const { rows: [old] } = await db.query("select id,date::text from study_tasks where title = 'Missed'")
  const replacement = { ...entry, date: today, startTime: '12:00', materialId: material.id, sectionId: 'bad', plannedMinutes: 45 }
  const apply = (item, ids = []) => db.query('select apply_study_plan($1,$2,45,$3,$3,$4)', [project.id, JSON.stringify([item]), today, ids])
  await assert.rejects(apply(replacement), /conflicts/)
  const { rows: [scheduled] } = await db.query("select id from study_tasks where title = 'Missed earlier'")
  await assert.rejects(apply(replacement, [scheduled.id]), /Study unit/)
  assert.equal((await db.query('select id from study_tasks where id = $1', [scheduled.id])).rows.length, 1)
  await apply({ ...replacement, sectionId: 'lesson-1' }, [scheduled.id])
  const { rows: [lesson] } = await db.query('select id from study_tasks where "sectionId" = $1', ['lesson-1'])
  await db.query('update study_tasks set done = true, "doneOn" = $2 where id = $1', [lesson.id, today])
  assert.equal((await db.query('select "sectionId" from study_tasks where done and "materialId" = $1', [material.id])).rows.length, 1)
  await db.query('update study_tasks set done = false, "doneOn" = null where id = $1', [lesson.id])
  assert.equal((await db.query('select "sectionId" from study_tasks where done and "materialId" = $1', [material.id])).rows.length, 0)
  assert.equal((await db.query('select id from study_tasks where id = $1', [old.id])).rows.length, 1)
  await db.query("select control_study_timer('start', $1)", [lesson.id])
  await db.query("select control_study_timer('break', $1)", [lesson.id])
  await db.query("select control_study_timer('pause', $1)", [lesson.id])
  const { rows: [study, rest] } = await db.query('select id,kind from study_sessions where task_id = $1 order by started_at', [lesson.id])
  assert.equal(rest.kind, 'break')
  await db.query('select correct_study_session($1,120,0)', [study.id])
  await assert.rejects(db.query('select correct_study_session($1,60,0)', [study.id]), /changed/)
  await assert.rejects(db.query('select correct_study_session($1,60,0)', [rest.id]), /no rows/)
  assert.equal((await db.query('select "studiedSeconds" from study_tasks where id = $1', [lesson.id])).rows[0].studiedSeconds, 120)

  const register = () => db.query(`insert into baekjoon_problems ("projectId",number,title,difficulty,category)
    values ($1,1000,'A+B','Bronze V','Arithmetic') returning url`, [project.id])
  assert.equal((await register()).rows[0].url, 'https://www.acmicpc.net/problem/1000')
  await assert.rejects(register(), /duplicate key/)
  await login(bob)
  assert.equal((await db.query('select number from baekjoon_problems')).rows.length, 0)
  await assert.rejects(register(), /foreign key/)
  await login(alice)
  await db.query(`insert into study_tasks ("subjectId",date,"startTime",title,scope,"plannedMinutes")
    values ($1,'2027-07-01','19:00','Push test','',30)`, [subject.id])
  await db.exec('reset role')
  await db.exec('set role service_role')
  const claim = () => db.query("select * from claim_push_notifications('2027-07-01T19:02:00Z')")
  assert.deepEqual((await claim()).rows.map((entry) => entry.kind).sort(), ['daily','start'])
  assert.equal((await claim()).rows.length, 0)
})
