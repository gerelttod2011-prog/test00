-- Supabase Auth profile bootstrap and initial privilege hardening.
-- New public sign-ups are inactive teacher accounts and require admin approval.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.profiles (id, email, full_name, role, active)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'teacher',
    false
  )
  on conflict (id) do nothing;

  insert into public.registration_requests (user_id, full_name, email, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    'pending'
  )
  on conflict (user_id) do nothing;

  return new;
end;
$function$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Keep authorization helpers safe before the later migration moves them to private.
alter function public.is_admin() set search_path = '';
alter function public.is_active_user() set search_path = '';

revoke all privileges on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke truncate, trigger, references on all tables in schema public from authenticated;
revoke all privileges on all sequences in schema public from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
