-- LectureLift training partner mode (v97). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- What it does: two people pair with an invite code. Each shares ONLY: first name, sessions done this week, sessions planned,
-- week streak, number of badges, and (Plus) the name of their latest personal best. Never weights, lectures or timetables.
-- Either person can unlink at any time; that deletes the link and their own shared row.

create table if not exists public.partner_links (
  id uuid primary key default gen_random_uuid(),
  a uuid not null default auth.uid() references auth.users(id) on delete cascade,
  a_name text not null check (char_length(a_name) between 1 and 20),
  b uuid references auth.users(id) on delete cascade,
  b_name text check (b_name is null or char_length(b_name) between 1 and 20),
  code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_at timestamptz not null default now()
);
create table if not exists public.partner_status (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  done int not null default 0 check (done between 0 and 50),
  planned int not null default 0 check (planned between 0 and 50),
  streak int not null default 0 check (streak between 0 and 520),
  badges int not null default 0 check (badges between 0 and 20),
  last_pr text check (last_pr is null or char_length(last_pr) <= 40),
  nudge_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.partner_links enable row level security;
alter table public.partner_status enable row level security;
drop policy if exists links_own_read on public.partner_links;
drop policy if exists status_own_read on public.partner_status;
create policy links_own_read on public.partner_links for select using (a = auth.uid() or b = auth.uid());
create policy status_own_read on public.partner_status for select using (user_id = auth.uid());
-- Everything else goes through the functions below.
revoke all on public.partner_links from anon, authenticated;
revoke all on public.partner_status from anon, authenticated;
grant select on public.partner_links to authenticated;
grant select on public.partner_status to authenticated;

create or replace function public.create_partner_invite(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if exists (select 1 from partner_links where (a = auth.uid() or b = auth.uid()) and b is not null) then raise exception 'already_paired'; end if;
  delete from partner_links where a = auth.uid() and b is null;
  insert into partner_links (a_name) values (left(trim(p_name), 20)) returning code into v;
  return v;
end $$;

create or replace function public.partner_invite_by_code(p_code text) returns text
language sql stable security definer set search_path = public as
$$ select a_name from partner_links where code = upper(trim(p_code)) and b is null $$;

create or replace function public.accept_partner(p_code text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare l partner_links%rowtype;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into l from partner_links where code = upper(trim(p_code)) and b is null;
  if not found then raise exception 'bad_code'; end if;
  if l.a = auth.uid() then raise exception 'own_code'; end if;
  if exists (select 1 from partner_links where (a = auth.uid() or b = auth.uid()) and b is not null) then raise exception 'already_paired'; end if;
  delete from partner_links where a = auth.uid() and b is null;
  update partner_links set b = auth.uid(), b_name = left(trim(p_name), 20) where id = l.id;
  return l.a_name;
end $$;

create or replace function public.push_partner_status(p_name text, p_done int, p_planned int, p_streak int, p_badges int, p_last_pr text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not exists (select 1 from partner_links where (a = auth.uid() or b = auth.uid()) and b is not null) then return; end if;
  insert into partner_status (user_id, display_name, done, planned, streak, badges, last_pr, updated_at)
    values (auth.uid(), left(trim(p_name), 20), least(greatest(p_done,0),50), least(greatest(p_planned,0),50), least(greatest(p_streak,0),520), least(greatest(p_badges,0),20), nullif(left(trim(coalesce(p_last_pr,'')), 40), ''), now())
    on conflict (user_id) do update set display_name = excluded.display_name, done = excluded.done, planned = excluded.planned,
      streak = excluded.streak, badges = excluded.badges, last_pr = excluded.last_pr, updated_at = now();
end $$;

-- One row: paired or waiting, the partner's shared numbers, and whether they nudged you.
create or replace function public.get_partner()
returns table (paired boolean, code text, partner_name text, done int, planned int, streak int, badges int, last_pr text, updated_at timestamptz, nudged_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare l partner_links%rowtype; pid uuid;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into l from partner_links where a = auth.uid() or b = auth.uid() order by (b is not null) desc limit 1;
  if not found then return; end if;
  if l.b is null then
    return query select false, l.code, null::text, 0, 0, 0, 0, null::text, null::timestamptz, null::timestamptz; return;
  end if;
  pid := case when l.a = auth.uid() then l.b else l.a end;
  return query select true, l.code,
    case when l.a = auth.uid() then l.b_name else l.a_name end,
    coalesce(ps.done,0), coalesce(ps.planned,0), coalesce(ps.streak,0), coalesce(ps.badges,0), ps.last_pr, ps.updated_at,
    (select me.nudge_at from partner_status me where me.user_id = auth.uid())
  from (select 1) x left join partner_status ps on ps.user_id = pid;
end $$;

create or replace function public.nudge_partner() returns void
language plpgsql security definer set search_path = public as $$
declare l partner_links%rowtype; pid uuid;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into l from partner_links where (a = auth.uid() or b = auth.uid()) and b is not null limit 1;
  if not found then raise exception 'not_paired'; end if;
  pid := case when l.a = auth.uid() then l.b else l.a end;
  if exists (select 1 from partner_status where user_id = pid and nudge_at > now() - interval '12 hours') then raise exception 'too_soon'; end if;
  update partner_status set nudge_at = now() where user_id = pid;
end $$;

create or replace function public.unlink_partner() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  delete from partner_links where a = auth.uid() or b = auth.uid();
  delete from partner_status where user_id = auth.uid();
end $$;

revoke all on function public.create_partner_invite(text), public.partner_invite_by_code(text), public.accept_partner(text, text),
  public.push_partner_status(text, int, int, int, int, text), public.get_partner(), public.nudge_partner(), public.unlink_partner() from public;
grant execute on function public.create_partner_invite(text), public.accept_partner(text, text),
  public.push_partner_status(text, int, int, int, int, text), public.get_partner(), public.nudge_partner(), public.unlink_partner() to authenticated;
grant execute on function public.partner_invite_by_code(text) to anon, authenticated;
