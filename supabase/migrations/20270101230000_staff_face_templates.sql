-- Isolated numeric face descriptors for the signed-in staff account only.
-- Raw camera frames/photos are never stored in this table.
create table if not exists public.staff_face_templates (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  descriptor jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_face_descriptor_is_128_numbers
    check (
      jsonb_typeof(descriptor) = 'array'
      and jsonb_array_length(descriptor) = 128
    )
);

alter table public.staff_face_templates enable row level security;

drop policy if exists "staff face template select own" on public.staff_face_templates;
create policy "staff face template select own"
  on public.staff_face_templates for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "staff face template insert own" on public.staff_face_templates;
create policy "staff face template insert own"
  on public.staff_face_templates for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "staff face template update own" on public.staff_face_templates;
create policy "staff face template update own"
  on public.staff_face_templates for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "staff face template delete own" on public.staff_face_templates;
create policy "staff face template delete own"
  on public.staff_face_templates for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.staff_face_templates to authenticated;

create or replace function public.set_staff_face_template_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists staff_face_template_updated_at on public.staff_face_templates;
create trigger staff_face_template_updated_at
before update on public.staff_face_templates
for each row execute function public.set_staff_face_template_updated_at();
