begin;
create table if not exists public.kishou_state (id integer primary key check(id=1), version integer not null default 0, payload text not null default '', updated_at timestamptz default now());
alter table public.kishou_state enable row level security;
revoke all on public.kishou_state from anon, authenticated, public;
grant select,update on public.kishou_state to service_role;
insert into public.kishou_state(id) values(1) on conflict do nothing;
commit;
