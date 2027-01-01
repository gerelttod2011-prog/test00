alter table public.login_logs
  add column if not exists ip_address text;

comment on column public.login_logs.ip_address is
  'IP address observed by the Supabase Edge Function gateway at login time. Visible to admins only under existing login_logs RLS policies.';
