-- LectureLift shared squads (v81). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- What it does: a coach creates a squad and gets a join code. A player joins with the code and chooses to share
-- only WHEN they are busy (day + Morning/Lunchtime/Afternoon/Evening). Nothing about lectures, modules or rooms is stored.
-- Access rules: a coach sees only their own squads and the members of them. A player sees and changes only their own row.

create table if not exists public.squads (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  join_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_at timestamptz not null default now()
);

create table if not exists public.squad_members (
  squad_id uuid not null references public.squads(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  busy text[] not null default '{}' check (busy <@ array[
    '0 0','0 1','0 2','0 3','1 0','1 1','1 2','1 3','2 0','2 1','2 2','2 3','3 0','3 1','3 2','3 3',
    '4 0','4 1','4 2','4 3','5 0','5 1','5 2','5 3','6 0','6 1','6 2','6 3']::text[]),
  consent_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (squad_id, user_id)
);
create index if not exists squad_members_user on public.squad_members(user_id);

alter table public.squads enable row level security;
alter table public.squad_members enable row level security;

-- Helpers that read the tables without the access rules, so the rules below don't loop into each other.
create or replace function public.is_squad_coach(sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from squads where id = sid and coach_id = auth.uid()) $$;
create or replace function public.is_squad_member(sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from squad_members where squad_id = sid and user_id = auth.uid()) $$;

drop policy if exists squads_coach_read on public.squads;
drop policy if exists squads_member_read on public.squads;
drop policy if exists squads_coach_change on public.squads;
drop policy if exists squads_coach_delete on public.squads;
create policy squads_coach_read on public.squads for select using (coach_id = auth.uid());
create policy squads_member_read on public.squads for select using (public.is_squad_member(id));
create policy squads_coach_change on public.squads for update using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy squads_coach_delete on public.squads for delete using (coach_id = auth.uid());

drop policy if exists members_self_read on public.squad_members;
drop policy if exists members_coach_read on public.squad_members;
drop policy if exists members_self_change on public.squad_members;
drop policy if exists members_leave_or_remove on public.squad_members;
create policy members_self_read on public.squad_members for select using (user_id = auth.uid());
create policy members_coach_read on public.squad_members for select using (public.is_squad_coach(squad_id));
create policy members_self_change on public.squad_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy members_leave_or_remove on public.squad_members for delete using (user_id = auth.uid() or public.is_squad_coach(squad_id));

-- Squads are created and joined only through the functions below (no direct inserts).
revoke insert, update on public.squads from anon, authenticated;
grant select, delete on public.squads to authenticated;
grant update (name) on public.squads to authenticated;
revoke insert, update on public.squad_members from anon, authenticated;
grant select, delete on public.squad_members to authenticated;
grant update (display_name, busy, updated_at) on public.squad_members to authenticated;

-- Create a squad (up to 5 per coach). Returns its id and join code.
create or replace function public.create_squad(p_name text)
returns table (id uuid, name text, join_code text)
language plpgsql security definer set search_path = public as $$
declare v squads%rowtype;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if (select count(*) from squads s where s.coach_id = auth.uid()) >= 5 then raise exception 'too_many_squads'; end if;
  insert into squads (coach_id, name) values (auth.uid(), left(trim(p_name), 40)) returning * into v;
  return query select v.id, v.name, v.join_code;
end $$;

-- The squad's name for a join code, so a player can see what they are joining before they sign in.
create or replace function public.squad_by_code(p_code text)
returns table (name text)
language sql stable security definer set search_path = public as
$$ select s.name from squads s where s.join_code = upper(trim(p_code)) $$;

-- Join (or update your sharing in) a squad. Up to 30 players across a coach's squads (see supabase-club-cap.sql).
create or replace function public.join_squad(p_code text, p_name text, p_busy text[])
returns table (squad_id uuid, name text)
language plpgsql security definer set search_path = public as $$
declare s squads%rowtype;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into s from squads where join_code = upper(trim(p_code));
  if not found then raise exception 'bad_code'; end if;
  if not exists (select 1 from squad_members m where m.squad_id = s.id and m.user_id = auth.uid())
     and (select count(*) from squad_members m where m.squad_id = s.id) >= 60 then raise exception 'squad_full'; end if;
  insert into squad_members (squad_id, user_id, display_name, busy, consent_at, updated_at)
    values (s.id, auth.uid(), left(trim(p_name), 20), coalesce(p_busy, '{}'), now(), now())
    on conflict on constraint squad_members_pkey do update
      set display_name = excluded.display_name, busy = excluded.busy, consent_at = now(), updated_at = now();
  return query select s.id, s.name;
end $$;

revoke all on function public.create_squad(text) from public;
revoke all on function public.join_squad(text, text, text[]) from public;
revoke all on function public.squad_by_code(text) from public;
grant execute on function public.create_squad(text) to authenticated;
grant execute on function public.join_squad(text, text, text[]) to authenticated;
grant execute on function public.squad_by_code(text) to anon, authenticated;
