-- v132: also count the two save-plan prompt events. Paste into Supabase SQL Editor and Run. Safe to run twice.
create or replace function public.track_event(p_event text, p_src text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s text := lower(coalesce(p_src, ''));
begin
  if p_event not in ('visit','plan_built','plan_shared','invite_sent','upgrade_clicked','save_prompt_shown','save_prompt_clicked') then return; end if;
  if s !~ '^[a-z0-9_-]{0,24}$' then s := 'other'; end if;
  insert into public.event_counts(day, event, src, n) values (current_date, p_event, s, 1)
  on conflict (day, event, src) do update set n = public.event_counts.n + 1;
end $$;
grant execute on function public.track_event(text, text) to anon, authenticated;
