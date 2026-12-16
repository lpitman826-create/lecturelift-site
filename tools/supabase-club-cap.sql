-- Club plan cap: one coach's squads together hold at most 30 different players (matches "up to 30 players").
-- Replaces join_squad (was 60 per squad, 5 squads = 300). Safe to run more than once. Existing members stay; only new joins are blocked.
create or replace function public.join_squad(p_code text, p_name text, p_busy text[])
returns table (squad_id uuid, name text)
language plpgsql security definer set search_path = public as $$
declare s squads%rowtype;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into s from squads where join_code = upper(trim(p_code));
  if not found then raise exception 'bad_code'; end if;
  if not exists (select 1 from squad_members m where m.squad_id = s.id and m.user_id = auth.uid())
     and (select count(distinct m.user_id) from squad_members m join squads q on q.id = m.squad_id
          where q.coach_id = s.coach_id and m.user_id <> auth.uid()) >= 30 then raise exception 'squad_full'; end if;
  insert into squad_members (squad_id, user_id, display_name, busy, consent_at, updated_at)
    values (s.id, auth.uid(), left(trim(p_name), 20), coalesce(p_busy, '{}'), now(), now())
    on conflict on constraint squad_members_pkey do update
      set display_name = excluded.display_name, busy = excluded.busy, consent_at = now(), updated_at = now();
  return query select s.id, s.name;
end $$;
revoke all on function public.join_squad(text, text, text[]) from public;
grant execute on function public.join_squad(text, text, text[]) to authenticated;
