-- LectureLift club message (v138). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Needs tools/supabase-squads.sql to have been run first.
-- Adds: one short message (up to 160 characters) per squad that the coach posts and players see.
-- Only the squad's coach can set it (through set_squad_message). Members already read their squad row.

alter table public.squads add column if not exists message text;
alter table public.squads drop constraint if exists squads_message_check;
alter table public.squads add constraint squads_message_check check (message is null or char_length(message) <= 160);

create or replace function public.set_squad_message(p_squad uuid, p_msg text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  update squads set message = nullif(left(trim(coalesce(p_msg, '')), 160), '') where id = p_squad;
end $$;

revoke all on function public.set_squad_message(uuid, text) from public;
grant execute on function public.set_squad_message(uuid, text) to authenticated;
