-- Initial schema for the Mongolian student attendance website.
-- This migration intentionally creates an empty database; no Firebase data is imported.

create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'teacher' check (role in ('admin','teacher')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.class_teachers (
  class_id uuid not null references public.classes(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (class_id, teacher_id)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  full_name text not null,
  student_code text,
  created_at timestamptz not null default now()
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  attendance_date date not null,
  period smallint not null check (period between 1 and 6),
  status text not null check (status in ('Ирсэн','Чөлөөтэй','Тасалсан','Өвчтэй')),
  teacher_id uuid not null references public.profiles(id),
  teacher_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_student_id_attendance_date_period_key unique (student_id, attendance_date, period)
);

create table public.registration_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create table public.login_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  device text not null default '',
  logged_in_at timestamptz not null default now()
);

create table public.ai_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  question text not null check (char_length(question) <= 500),
  created_at timestamptz not null default now()
);

create index attendance_class_date_idx on public.attendance(class_id, attendance_date desc);
create index attendance_student_date_idx on public.attendance(student_id, attendance_date desc);
create index students_class_id_idx on public.students(class_id);
create index registration_requests_status_idx on public.registration_requests(status, created_at desc);
create index login_logs_user_time_idx on public.login_logs(user_id, logged_in_at desc);
create index ai_logs_time_idx on public.ai_logs(created_at desc);

alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.class_teachers enable row level security;
alter table public.students enable row level security;
alter table public.attendance enable row level security;
alter table public.registration_requests enable row level security;
alter table public.login_logs enable row level security;
alter table public.ai_logs enable row level security;

-- Authorization helpers are moved into the private schema by the later hardening migration.
create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin' and p.active = true
  );
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active = true
  );
$$;

create policy profiles_read_self_or_admin on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_admin_manage on public.profiles
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy classes_read_active_assigned_or_admin on public.classes
for select to authenticated
using (
  (select public.is_admin()) or (
    (select public.is_active_user()) and exists (
      select 1 from public.class_teachers ct
      where ct.class_id = classes.id and ct.teacher_id = (select auth.uid())
    )
  )
);
create policy classes_admin_manage on public.classes
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy class_teachers_read_self_or_admin on public.class_teachers
for select to authenticated
using (teacher_id = (select auth.uid()) or (select public.is_admin()));
create policy class_teachers_admin_manage on public.class_teachers
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy students_read_assigned_or_admin on public.students
for select to authenticated
using (
  (select public.is_admin()) or (
    (select public.is_active_user()) and exists (
      select 1 from public.class_teachers ct
      where ct.class_id = students.class_id and ct.teacher_id = (select auth.uid())
    )
  )
);
create policy students_admin_manage on public.students
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy attendance_read_assigned_or_admin on public.attendance
for select to authenticated
using (
  (select public.is_admin()) or (
    (select public.is_active_user()) and exists (
      select 1 from public.class_teachers ct
      where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
    )
  )
);
create policy attendance_teacher_insert_assigned on public.attendance
for insert to authenticated
with check (
  teacher_id = (select auth.uid())
  and (select public.is_active_user())
  and exists (
    select 1 from public.class_teachers ct
    where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
  )
);
create policy attendance_teacher_update_assigned on public.attendance
for update to authenticated
using (
  (select public.is_admin()) or (
    teacher_id = (select auth.uid())
    and (select public.is_active_user())
    and exists (
      select 1 from public.class_teachers ct
      where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
    )
  )
)
with check (
  (select public.is_admin()) or (
    teacher_id = (select auth.uid())
    and (select public.is_active_user())
    and exists (
      select 1 from public.class_teachers ct
      where ct.class_id = attendance.class_id and ct.teacher_id = (select auth.uid())
    )
  )
);

create policy registration_read_own_or_admin on public.registration_requests
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy registration_insert_own on public.registration_requests
for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending');
create policy registration_admin_manage on public.registration_requests
for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

create policy login_logs_insert_own on public.login_logs
for insert to authenticated
with check (user_id = (select auth.uid()));
create policy login_logs_admin_read on public.login_logs
for select to authenticated
using ((select public.is_admin()));

create policy ai_logs_insert_own on public.ai_logs
for insert to authenticated
with check (user_id = (select auth.uid()));
create policy ai_logs_admin_read on public.ai_logs
for select to authenticated
using ((select public.is_admin()));
