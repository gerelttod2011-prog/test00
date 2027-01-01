create policy "login_logs_select_own"
on public.login_logs
for select
to authenticated
using ((select auth.uid()) = user_id);
