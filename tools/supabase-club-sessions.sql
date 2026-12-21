-- LectureLift club sessions and attendance (v133). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Needs tools/supabase-squads.sql to have been run first.
-- What it does: a coach adds dated sessions to a squad (title, date, time). Players in that squad tap "I'm in" or
-- "Can't make it". The coach sees the headcount and who has not replied. Nothing else about a player is stored.
-- Access rules: only the squad's coach adds or deletes sessions. A player sets only their own reply, and only for
-- squads they belong to. The public hub link (squad_hub) shows the squad name, player count and the next few
-- sessions only; no names and no busy times.

create table if not exists public.squad_sessions (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.squads(id) on delete cascade,
  day date not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  title text not null check (char_length(title) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists squad_sessions_squad_day on public.squad_sessions(squad_id, day);

create table if not exists public.squad_rsvps (
  session_id uuid not null references public.squad_sessions(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null check (status in ('in','out')),
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

alter table public.squad_sessions enable row level security;
alter table public.squad_rsvps enable row level security;

drop policy if exists sessions_coach_read on public.squad_sessions;
drop policy if exists sessions_member_read on public.squad_sessions;
drop policy if exists sessions_coach_delete on public.squad_sessions;
create policy sessions_coach_read on public.squad_sessions for select using (public.is_squad_coach(squad_id));
create policy sessions_member_read on public.squad_sessions for select using (public.is_squad_member(squad_id));
create policy sessions_coach_delete on public.squad_sessions for delete using (public.is_squad_coach(squad_id));

drop policy if exists rsvps_self_read on public.squad_rsvps;
create policy rsvps_self_read on public.squad_rsvps for select using (user_id = auth.uid());

revoke all on public.squad_sessions from anon, authenticated;
revoke all on public.squad_rsvps from anon, authenticated;
grant select, delete on public.squad_sessions to authenticated;
grant select on public.squad_rsvps to authenticated;

-- Coach adds a session (up to 60 upcoming per squad).
create or replace function public.add_squad_session(p_squad uuid, p_day date, p_time text, p_title text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  if p_day is null or p_day < current_date - 1 or p_day > current_date + 365 then raise exception 'bad_day'; end if;
  if (select count(*) from squad_sessions where squad_id = p_squad and day >= current_date) >= 60 then raise exception 'too_many_sessions'; end if;
  insert into squad_sessions (squad_id, day, start_time, title)
    values (p_squad, p_day, p_time, left(trim(coalesce(p_title, '')), 40)) returning id into v;
  return v;
end $$;

-- A player says they are in or out. An empty status clears their reply.
create or replace function public.rsvp_session(p_session uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select squad_id into sid from squad_sessions where id = p_session;
  if sid is null or not public.is_squad_member(sid) then raise exception 'not_member'; end if;
  if coalesce(p_status, '') = '' then
    delete from squad_rsvps where session_id = p_session and user_id = auth.uid();
  elsif p_status in ('in','out') then
    insert into squad_rsvps (session_id, user_id, status) values (p_session, auth.uid(), p_status)
    on conflict (session_id, user_id) do update set status = excluded.status, updated_at = now();
  else raise exception 'bad_status'; end if;
end $$;

-- Upcoming sessions for every squad I coach or belong to, with my reply and the counts.
create or replace function public.my_squad_sessions()
returns table (session_id uuid, squad_id uuid, squad_name text, day date, start_time text, title text,
               is_coach boolean, my_status text, in_count int, out_count int, member_count int)
language sql stable security definer set search_path = public as $$
  select s.id, q.id, q.name, s.day, s.start_time, s.title,
         (q.coach_id = auth.uid()),
         (select r.status from squad_rsvps r where r.session_id = s.id and r.user_id = auth.uid()),
         (select count(*)::int from squad_rsvps r where r.session_id = s.id and r.status = 'in'),
         (select count(*)::int from squad_rsvps r where r.session_id = s.id and r.status = 'out'),
         (select count(*)::int from squad_members m where m.squad_id = q.id)
  from squad_sessions s join squads q on q.id = s.squad_id
  where s.day >= current_date - 1
    and (q.coach_id = auth.uid() or exists (select 1 from squad_members m where m.squad_id = q.id and m.user_id = auth.uid()))
  order by s.day, s.start_time
$$;

-- Coach only: who is in, out or has not replied, for each upcoming session.
create or replace function public.squad_attendance(p_squad uuid)
returns table (session_id uuid, display_name text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  return query
    select s.id, m.display_name, coalesce(r.status, 'none')
    from squad_sessions s
    join squad_members m on m.squad_id = s.squad_id
    left join squad_rsvps r on r.session_id = s.id and r.user_id = m.user_id
    where s.squad_id = p_squad and s.day >= current_date - 1
    order by s.day, s.start_time, m.display_name;
end $$;

-- Public club hub: name, player count and next sessions for a join code. No names, no busy times.
create or replace function public.squad_hub(p_code text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', q.name,
    'players', (select count(*) from squad_members m where m.squad_id = q.id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'time', x.start_time, 'title', x.title) order by x.day, x.start_time)
                          from (select * from squad_sessions s where s.squad_id = q.id and s.day >= current_date order by s.day, s.start_time limit 5) x), '[]'::jsonb))
  from squads q where q.join_code = upper(trim(p_code))
$$;

revoke all on function public.add_squad_session(uuid, date, text, text) from public;
revoke all on function public.rsvp_session(uuid, text) from public;
revoke all on function public.my_squad_sessions() from public;
revoke all on function public.squad_attendance(uuid) from public;
revoke all on function public.squad_hub(text) from public;
grant execute on function public.add_squad_session(uuid, date, text, text) to authenticated;
grant execute on function public.rsvp_session(uuid, text) to authenticated;
grant execute on function public.my_squad_sessions() to authenticated;
grant execute on function public.squad_attendance(uuid) to authenticated;
grant execute on function public.squad_hub(text) to anon, authenticated;
