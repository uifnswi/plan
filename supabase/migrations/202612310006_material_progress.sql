alter table public.study_tasks add column "sectionId" text;
create index study_tasks_completed_sections on public.study_tasks(owner,"materialId","sectionId")
where done and "sectionId" is not null;

create function public.check_study_section() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new."materialId" is null then
    new."sectionId" := null;
  elsif new."sectionId" is not null and not exists (
    select 1 from public.materials m
    cross join lateral jsonb_array_elements(m.sections) section
    where m.id = new."materialId" and m.owner = new.owner and m."subjectId" = new."subjectId"
      and section->>'id' = new."sectionId"
  ) then
    raise exception 'Study unit does not belong to this material';
  end if;
  return new;
end;
$$;

create trigger validate_study_section
before insert or update of "sectionId","materialId","subjectId" on public.study_tasks
for each row execute function public.check_study_section();
