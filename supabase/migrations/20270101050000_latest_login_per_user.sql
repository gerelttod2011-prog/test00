-- Keep one current login/device record per account.
-- Retain the most recent event before adding the unique key used by client upsert.
with ranked as (
  select id,
         row_number() over (
           partition by user_id
           order by logged_in_at desc, id desc
         ) as row_num
  from public.login_logs
)
delete from public.login_logs l
using ranked r
where l.id = r.id and r.row_num > 1;

create unique index if not exists login_logs_user_id_key
  on public.login_logs(user_id);

-- The frontend upserts the user's single latest login record.
drop policy if exists login_logs_update_own on public.login_logs;
create policy login_logs_update_own on public.login_logs
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
