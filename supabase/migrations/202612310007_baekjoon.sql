alter table public.projects add column "dailyProblemMinimum" integer not null default 0
check ("dailyProblemMinimum" between 0 and 100);

create table public.baekjoon_problems (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "projectId" uuid not null,
  number integer not null check (number between 1 and 999999999),
  title text not null check (length(trim(title)) between 1 and 300),
  difficulty text not null check (length(trim(difficulty)) between 1 and 60),
  category text not null check (length(trim(category)) between 1 and 120),
  url text generated always as ('https://www.acmicpc.net/problem/' || number::text) stored,
  "solvedOn" date,
  primary key (owner,"projectId",number),
  foreign key (owner,"projectId") references public.projects(owner,id) on delete cascade
);
alter table public.baekjoon_problems enable row level security;
revoke all on public.baekjoon_problems from anon, authenticated;
grant select, insert, update, delete on public.baekjoon_problems to authenticated;
create policy own_baekjoon_problems on public.baekjoon_problems for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
