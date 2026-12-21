-- LectureLift club sessions, part 2 (v134). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Needs tools/supabase-club-sessions.sql to have been run first.
-- Adds: weekly repeat, match days (kind + venue) and a season attendance count per player for the coach.
-- Access rules are unchanged: only the squad's coach adds sessions or reads names and history.

alter table public.squad_sessions add column if not exists kind text not null default 'training';
alter table public.squad_sessions add column if not exists venue text;
alter table public.squad_sessions drop constraint if exists squad_sessions_kind_check;
alter table public.squad_sessions add constraint squad_sessions_kind_check check (kind in ('training','match'));
alter table public.squad_sessions drop constraint if exists squad_sessions_venue_check;
alter table public.squad_sessions add constraint squad_sessions_venue_check check (venue is null or char_length(venue) <= 40);

-- Add one session, or repeat it weekly for up to 16 weeks (60 upcoming per squad at most). Returns how many were added.
create or replace function public.add_squad_sessions(p_squad uuid, p_day date, p_time text, p_title text,
                                                     p_weeks int default 1, p_kind text default 'training', p_venue text default null)
returns int
language plpgsql security definer set search_path = public as $$
declare w int := greatest(1, least(coalesce(p_weeks, 1), 16)); i int; n int := 0;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  if p_day is null or p_day < current_date - 1 or p_day > current_date + 365 then raise exception 'bad_day'; end if;
  if coalesce(p_kind, 'training') not in ('training','match') then raise exception 'bad_kind'; end if;
  if (select count(*) from squad_sessions where squad_id = p_squad and day >= current_date) + w > 60 then raise exception 'too_many_sessions'; end if;
  for i in 0..w-1 loop
    insert into squad_sessions (squad_id, day, start_time, title, kind, venue)
      values (p_squad, p_day + 7 * i, p_time, left(trim(coalesce(p_title, '')), 40), coalesce(p_kind, 'training'), nullif(left(trim(coalesce(p_venue, '')), 40), ''));
    n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists public.my_squad_sessions();
create or replace function public.my_squad_sessions()
returns table (session_id uuid, squad_id uuid, squad_name text, day date, start_time text, title text,
               is_coach boolean, my_status text, in_count int, out_count int, member_count int, kind text, venue text)
language sql stable security definer set search_path = public as $$
  select s.id, q.id, q.name, s.day, s.start_time, s.title,
         (q.coach_id = auth.uid()),
         (select r.status from squad_rsvps r where r.session_id = s.id and r.user_id = auth.uid()),
         (select count(*)::int from squad_rsvps r where r.session_id = s.id and r.status = 'in'),
         (select count(*)::int from squad_rsvps r where r.session_id = s.id and r.status = 'out'),
         (select count(*)::int from squad_members m where m.squad_id = q.id),
         s.kind, s.venue
  from squad_sessions s join squads q on q.id = s.squad_id
  where s.day >= current_date - 1
    and (q.coach_id = auth.uid() or exists (select 1 from squad_members m where m.squad_id = q.id and m.user_id = auth.uid()))
  order by s.day, s.start_time
$$;

-- Coach only: for each player, how many past sessions they said they were in for, out for, or never replied to.
create or replace function public.squad_history(p_squad uuid)
returns table (display_name text, said_in int, said_out int, no_reply int, total int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  return query
    select m.display_name,
           count(*) filter (where r.status = 'in')::int,
           count(*) filter (where r.status = 'out')::int,
           count(*) filter (where r.status is null)::int,
           count(s.id)::int
    from squad_members m
    left join squad_sessions s on s.squad_id = m.squad_id and s.day < current_date and s.day >= m.consent_at::date
    left join squad_rsvps r on r.session_id = s.id and r.user_id = m.user_id
    where m.squad_id = p_squad
    group by m.user_id, m.display_name
    order by 2 desc, m.display_name;
end $$;

create or replace function public.squad_hub(p_code text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', q.name,
    'players', (select count(*) from squad_members m where m.squad_id = q.id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'time', x.start_time, 'title', x.title, 'kind', x.kind, 'venue', x.venue) order by x.day, x.start_time)
                          from (select * from squad_sessions s where s.squad_id = q.id and s.day >= current_date order by s.day, s.start_time limit 5) x), '[]'::jsonb))
  from squads q where q.join_code = upper(trim(p_code))
$$;

revoke all on function public.add_squad_sessions(uuid, date, text, text, int, text, text) from public;
revoke all on function public.my_squad_sessions() from public;
revoke all on function public.squad_history(uuid) from public;
revoke all on function public.squad_hub(text) from public;
grant execute on function public.add_squad_sessions(uuid, date, text, text, int, text, text) to authenticated;
grant execute on function public.my_squad_sessions() to authenticated;
grant execute on function public.squad_history(uuid) to authenticated;
grant execute on function public.squad_hub(text) to anon, authenticated;
