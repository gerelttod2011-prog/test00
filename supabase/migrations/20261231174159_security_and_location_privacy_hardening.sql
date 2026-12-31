-- Move SECURITY DEFINER authorization helpers out of the exposed public schema.
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated;

alter function public.is_admin() set schema private;
alter function public.is_active_user() set schema private;
revoke all on function private.is_admin() from public, anon;
revoke all on function private.is_active_user() from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_active_user() to authenticated;

-- Remove broad anonymous table privileges and avoid TRUNCATE for signed-in users.
revoke all privileges on all tables in schema public from anon;
revoke truncate, trigger, references on all tables in schema public from authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all privileges on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- Optional one-time GPS check-in only; no IP address or continuous tracking.
alter table public.login_logs
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists accuracy_m integer;
alter table public.login_logs
  add constraint login_logs_latitude_range check (latitude is null or latitude between -90 and 90),
  add constraint login_logs_longitude_range check (longitude is null or longitude between -180 and 180),
  add constraint login_logs_accuracy_positive check (accuracy_m is null or accuracy_m > 0);

-- Admins can manage attendance; teachers remain restricted by their assigned-class policies.
drop policy if exists attendance_admin_delete on public.attendance;
drop policy if exists attendance_admin_manage on public.attendance;
create policy attendance_admin_manage on public.attendance
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- New users receive an inactive teacher profile and a pending registration request.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.profiles (id, email, full_name, role, active)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'full_name', ''), 'teacher', false)
  on conflict (id) do nothing;

  insert into public.registration_requests (user_id, full_name, email, status)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.email, ''), 'pending')
  on conflict (user_id) do nothing;

  return new;
end;
$function$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
