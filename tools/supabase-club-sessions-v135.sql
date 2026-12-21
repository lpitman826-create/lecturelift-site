-- LectureLift club sessions fix (v135). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Fix: when a player leaves a squad, their "I'm in" no longer counts towards the session headcount.

create or replace function public.my_squad_sessions()
returns table (session_id uuid, squad_id uuid, squad_name text, day date, start_time text, title text,
               is_coach boolean, my_status text, in_count int, out_count int, member_count int, kind text, venue text)
language sql stable security definer set search_path = public as $$
  select s.id, q.id, q.name, s.day, s.start_time, s.title,
         (q.coach_id = auth.uid()),
         (select r.status from squad_rsvps r where r.session_id = s.id and r.user_id = auth.uid()),
         (select count(*)::int from squad_rsvps r join squad_members m on m.squad_id = q.id and m.user_id = r.user_id where r.session_id = s.id and r.status = 'in'),
         (select count(*)::int from squad_rsvps r join squad_members m on m.squad_id = q.id and m.user_id = r.user_id where r.session_id = s.id and r.status = 'out'),
         (select count(*)::int from squad_members m where m.squad_id = q.id),
         s.kind, s.venue
  from squad_sessions s join squads q on q.id = s.squad_id
  where s.day >= current_date - 1
    and (q.coach_id = auth.uid() or exists (select 1 from squad_members m where m.squad_id = q.id and m.user_id = auth.uid()))
  order by s.day, s.start_time
$$;
revoke all on function public.my_squad_sessions() from public;
grant execute on function public.my_squad_sessions() to authenticated;
