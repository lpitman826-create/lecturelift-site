-- LectureLift coach notes (v101). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Needs tools/supabase-squads.sql to have been run first.
-- What it does: a coach can leave one short note (up to 100 characters) per day of the week for each of their squads,
-- such as "Bring boots, pitch 3". Players who have joined that squad can read the notes and nothing else changes.
-- Access rules: only the squad's coach can add, change or delete notes (through set_squad_note). Members can only read.

create table if not exists public.squad_notes (
  squad_id uuid not null references public.squads(id) on delete cascade,
  day smallint not null check (day between 0 and 6),   -- 0 = Monday ... 6 = Sunday
  note text not null check (char_length(note) between 1 and 100),
  updated_at timestamptz not null default now(),
  primary key (squad_id, day)
);

alter table public.squad_notes enable row level security;

drop policy if exists notes_coach_read on public.squad_notes;
drop policy if exists notes_member_read on public.squad_notes;
create policy notes_coach_read on public.squad_notes for select using (public.is_squad_coach(squad_id));
create policy notes_member_read on public.squad_notes for select using (public.is_squad_member(squad_id));

revoke all on public.squad_notes from anon, authenticated;
grant select on public.squad_notes to authenticated;

-- Set the note for one day. An empty note removes it.
create or replace function public.set_squad_note(p_squad uuid, p_day int, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
declare n text := left(trim(coalesce(p_note, '')), 100);
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not public.is_squad_coach(p_squad) then raise exception 'not_coach'; end if;
  if p_day is null or p_day < 0 or p_day > 6 then raise exception 'bad_day'; end if;
  if n = '' then
    delete from squad_notes where squad_id = p_squad and day = p_day;
  else
    insert into squad_notes (squad_id, day, note) values (p_squad, p_day, n)
    on conflict (squad_id, day) do update set note = excluded.note, updated_at = now();
  end if;
end $$;

revoke all on function public.set_squad_note(uuid, int, text) from public;
grant execute on function public.set_squad_note(uuid, int, text) to authenticated;
