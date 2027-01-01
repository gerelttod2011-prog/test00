create table if not exists public.staff_passkeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0,
  transports text[] not null default '{}',
  device_type text,
  backed_up boolean not null default false,
  consented_at timestamptz not null,
  consent_version text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists staff_passkeys_user_id_idx on public.staff_passkeys(user_id);

create table if not exists public.staff_passkey_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  challenge text not null,
  ceremony text not null check (ceremony in ('registration','authentication')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists staff_passkey_challenges_lookup_idx
  on public.staff_passkey_challenges(user_id, ceremony, created_at desc);

alter table public.staff_passkeys enable row level security;
alter table public.staff_passkey_challenges enable row level security;

revoke all on public.staff_passkeys from anon, authenticated;
revoke all on public.staff_passkey_challenges from anon, authenticated;
grant all on public.staff_passkeys to service_role;
grant all on public.staff_passkey_challenges to service_role;
