-- Apply only to an isolated OlivePace Supabase project.
begin;
create schema if not exists olivepace;
revoke all on schema olivepace from public, anon, authenticated;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'en' check (locale in ('en','ar-EG')),
  time_zone text not null default 'UTC',
  theme text not null default 'system' check (theme in ('light','dark','system')),
  preferred_home text not null default 'today' check (preferred_home in ('today','focus')),
  daily_focus_seconds integer check (daily_focus_seconds between 1 and 86400),
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated;
grant select on public.profiles to authenticated;
create policy read_own_profile on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));

create function olivepace.ensure_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null then
    insert into public.profiles(user_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function olivepace.ensure_profile() from public,anon,authenticated;
create trigger olivepace_verified after insert or update of email_confirmed_at on auth.users
  for each row execute function olivepace.ensure_profile();
insert into public.profiles(user_id)
  select id from auth.users where email_confirmed_at is not null on conflict do nothing;
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.profiles;
  end if;
end;
$$;
commit;
