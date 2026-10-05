create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists public.map_settings (
  id text primary key check (id = 'campus'),
  data jsonb not null check (octet_length(data::text) <= 5000000),
  updated_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
alter table public.map_settings enable row level security;
revoke all on public.admin_users from anon, authenticated;
revoke all on public.map_settings from anon, authenticated;
grant select on public.admin_users to authenticated;
grant select on public.map_settings to anon, authenticated;
grant insert, update on public.map_settings to authenticated;
create policy admin_own_membership on public.admin_users
  for select to authenticated using (user_id = (select auth.uid()));
create policy campus_public_read on public.map_settings
  for select to anon, authenticated using (id = 'campus');
create policy campus_admin_insert on public.map_settings
  for insert to authenticated with check (
    exists (select 1 from public.admin_users where user_id = (select auth.uid()))
  );
create policy campus_admin_update on public.map_settings
  for update to authenticated using (
    exists (select 1 from public.admin_users where user_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.admin_users where user_id = (select auth.uid()))
  );
create or replace function public.map_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;
revoke all on function public.map_updated_at() from public;
drop trigger if exists map_settings_updated_at on public.map_settings;
create trigger map_settings_updated_at before update on public.map_settings
  for each row execute function public.map_updated_at();
-- Cấp quyền sau khi tạo tài khoản trong Authentication > Users:
-- insert into public.admin_users(user_id) values ('UUID_TAI_KHOAN') on conflict do nothing;
