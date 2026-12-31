create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  "startDate" date not null,
  "endDate" date not null,
  status text not null default 'active' check (status in ('active','completed')),
  unique (owner,id),
  check ("startDate" <= "endDate")
);

create table public.planner_settings (
  owner uuid primary key default auth.uid() references auth.users on delete cascade,
  current_project uuid,
  notifications jsonb not null default '{"exam":true,"schedule":true,"missed":true,"replan":true}',
  "restWeekdays" integer[] not null default '{}',
  "restDates" date[] not null default '{}',
  check ("restWeekdays" <@ array[0,1,2,3,4,5,6] and cardinality("restWeekdays") < 7),
  foreign key (owner,current_project) references public.projects(owner,id) on delete set null (current_project)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "projectId" uuid not null,
  name text not null check (length(trim(name)) between 1 and 200),
  goal text not null,
  "currentLevel" text not null,
  "examDate" date,
  priority integer not null check (priority between 1 and 3),
  "minimumFrequency" text not null,
  note text,
  color text not null check (color in ('sky','lime','butter','pink','lilac','apricot')),
  shape text not null check (shape in ('scallop','blossom','clover','pebble','hexagon')),
  unique (owner,id),
  foreign key (owner,"projectId") references public.projects(owner,id) on delete cascade
);
create index subjects_project on public.subjects(owner,"projectId");

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "subjectId" uuid not null,
  kind text not null check (kind in ('textbook','workbook','youtube','course','coding','custom')),
  title text not null check (length(trim(title)) between 1 and 300),
  source text not null,
  unit text not null,
  total integer not null check (total >= 0),
  completed integer not null check (completed between 0 and total),
  sections jsonb not null default '[]' check (jsonb_typeof(sections) = 'array'),
  content jsonb check (content is null or (
    jsonb_typeof(content) = 'object' and coalesce(
      (content->>'type' = 'link' and content->>'url' ~* '^https?://') or
      (content->>'type' = 'file' and content->>'mimeType' in ('application/pdf','image/jpeg','image/png','image/webp','image/gif') and length(content->>'name') between 1 and 255),
      false
    )
  )),
  unique (owner,"subjectId",id),
  foreign key (owner,"subjectId") references public.subjects(owner,id) on delete cascade
);

create table public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "subjectId" uuid not null,
  "materialId" uuid,
  date date not null,
  "startTime" text not null check ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  title text not null check (length(trim(title)) between 1 and 300),
  scope text not null,
  "plannedMinutes" integer not null check ("plannedMinutes" between 1 and 1440),
  "studiedSeconds" integer not null default 0 check ("studiedSeconds" >= 0),
  done boolean not null default false,
  "doneOn" date,
  "loggedSeconds" integer not null default 0 check ("loggedSeconds" between 0 and 86400),
  check (done = ("doneOn" is not null)),
  check (done or "loggedSeconds" = 0),
  foreign key (owner,"subjectId") references public.subjects(owner,id) on delete cascade,
  foreign key (owner,"subjectId","materialId") references public.materials(owner,"subjectId",id) on delete set null ("materialId")
);
create index study_tasks_subject_date on public.study_tasks(owner,"subjectId",date);

create table public.personal_events (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(trim(title)) between 1 and 300),
  date date not null,
  "startTime" text not null check ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "endTime" text not null check ("endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  "repeatId" uuid,
  check ("startTime" < "endTime")
);
create index personal_events_owner_date on public.personal_events(owner,date);

do $$
declare resource text;
begin
  foreach resource in array array['projects','planner_settings','subjects','materials','study_tasks','personal_events']
  loop
    execute format('alter table public.%I enable row level security', resource);
    execute format('revoke all on public.%I from anon, authenticated', resource);
    execute format('grant select, insert, update, delete on public.%I to authenticated', resource);
    execute format('create policy own_rows on public.%I for all to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', resource);
  end loop;
end $$;

create function public.add_study_time(task_id uuid, seconds integer)
returns public.study_tasks language sql security invoker set search_path = ''
as $$
  update public.study_tasks
  set "studiedSeconds" = "studiedSeconds" + seconds
  where id = task_id and seconds between 1 and 86400
  returning *;
$$;
revoke all on function public.add_study_time(uuid,integer) from public, anon;
grant execute on function public.add_study_time(uuid,integer) to authenticated;

create function public.delete_project(project_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare account uuid := auth.uid();
begin
  if account is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 0));
  if (select count(*) from public.projects where owner = account) < 2 then
    raise exception 'The last project cannot be deleted';
  end if;
  delete from public.projects where owner = account and id = project_id;
  if not found then raise exception 'Project not found'; end if;
end;
$$;
revoke delete on public.projects from authenticated;
revoke all on function public.delete_project(uuid) from public, anon;
grant execute on function public.delete_project(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-materials','study-materials',false,10485760,
        array['application/pdf','image/jpeg','image/png','image/webp','image/gif']);

create policy own_material_files on storage.objects for all to authenticated
using (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'study-materials' and (storage.foldername(name))[1] = (select auth.uid())::text);
