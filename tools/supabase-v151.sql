-- LectureLift v151: "When do your lectures start again?" Someone's week goes to them on the Sunday before that, once, with a copy straight away.
-- Safe to run twice.
-- Paste into Supabase > SQL Editor > New query, then Run. Do this first, then deploy supabase/functions/week-mail, then the site: what is live before
-- each step keeps working with it. It changes week_mail and its functions (tools/supabase-v144.sql and supabase-v150.sql).

-- 1. The visit counts also take two new ones: not_sure (they let us put in a typical week) and term_on (they asked for their week before lectures start).
create or replace function public.track_event(p_event text, p_src text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s text := lower(coalesce(p_src, ''));
begin
  if p_event not in ('visit','day_tapped','not_sure','plan_built','plan_shared','invite_sent','upgrade_clicked','save_prompt_shown','save_prompt_clicked',
                     'mail_sent','mail_opened','mail_back','sunday_on','term_on','back_7days','back_weekly') then return; end if;
  if s !~ '^[a-z0-9_-]{0,24}$' then s := 'other'; end if;
  insert into public.event_counts(day, event, src, n) values (current_date, p_event, s, 1)
  on conflict (day, event, src) do update set n = public.event_counts.n + 1;
end $$;
grant execute on function public.track_event(text, text) to anon, authenticated;

-- 2. The Sunday they want it on. Empty once it has gone. Nobody has this and Sunday emails (sunday_on) at the same time: the newest ask wins.
alter table public.week_mail add column if not exists back_on date;

-- 3. Everything the week-mail function may do here, one step at a time. "day" is the day in the UK. (From v150. New: "later", "week" and "back".)
create or replace function public.week_mail_do(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  day_max constant integer := 70;     -- emails a day in all (Resend's free plan sends 100, and sign-ups and plan emails need some)
  each_max constant integer := 3;     -- a day to one address
  today date := coalesce((a->>'day')::date, current_date);
  k text := a->>'key';
  r public.week_mail;
  fresh boolean;
  used integer;
begin
  case a->>'do'

  -- Someone asked for their week. Count it first, all in one step, so two asks at the same moment can't both slip past a limit.
  when 'send' then
    insert into public.week_mail_days as d (day, n) values (today, 1) on conflict (day) do update set n = d.n + 1 where d.n < day_max;
    if not found then return '{"error":"busy"}'; end if;
    fresh := not exists (select 1 from public.week_mail m where regexp_replace(m.email, '\+[^@]*@', '@') = regexp_replace(a->>'email', '\+[^@]*@', '@'));
    insert into public.week_mail as m (email, sent_on) values (a->>'email', today)
      on conflict ((regexp_replace(email, '\+[^@]*@', '@'))) do update
        set sent_n = case when m.sent_on = today then m.sent_n + 1 else 1 end, sent_on = today
        where m.sent_on <> today or m.sent_n < each_max
      returning m.* into r;
    if not found then
      update public.week_mail_days set n = n - 1 where day = today;
      return '{"error":"often"}';
    end if;
    -- sunday: Sunday emails are on, and carry on. opened: ...and someone has opened one of ours in that inbox. other: ...and they carry a different week.
    -- back: the Sunday their week is waiting for, if there is one.
    return jsonb_build_object('key', r.key, 'fresh', fresh, 'sunday', r.sunday_on is not null and not r.paused,
      'opened', r.sunday_on is not null and r.seen_on is not null, 'other', r.plan is distinct from a->>'plan', 'back', case when r.back_on >= today then r.back_on end);

  -- v150. They tapped "Email me every Sunday" in the box on the site, and that email has gone. Anyone can type an address there, so this doesn't count
  -- as opening one, and it never changes the week of somebody who has. On a Sunday they have just had the week ahead, so the next one is a week later.
  when 'yes' then
    update public.week_mail set sunday_on = today, back_on = null, seen_on = null, sundays = 0, plan = a->>'plan', items = a->'items', lang = a->>'lang',
        last_sunday = case when extract(isodow from today) = 7 then today end
      where key = k and (sunday_on is null or seen_on is null);
    return to_jsonb(found);

  -- v151. They said when their lectures start again, and their copy for now has gone. The week waits for the Sunday before that ("back").
  -- Like "yes", it changes nothing for somebody who gets Sunday emails and has opened one: one of those comes on that Sunday anyway.
  when 'later' then
    update public.week_mail set back_on = (a->>'back')::date, sunday_on = null, seen_on = null, sundays = 0, plan = a->>'plan', items = a->'items', lang = a->>'lang'
      where key = k and (sunday_on is null or seen_on is null);
    return to_jsonb(found);

  -- That email didn't go, so take it back. An address we have never emailed isn't kept.
  when 'undo' then
    update public.week_mail_days set n = greatest(n - 1, 0) where day = today;
    if (a->>'fresh')::boolean then delete from public.week_mail where key = k and sunday_on is null and back_on is null;
    else update public.week_mail set sent_n = greatest(sent_n - 1, 0) where key = k; end if;
    return 'true';

  -- They opened their week from an email, which also starts paused ones again. With Sunday emails on, they get the week those carry too, in case this device has an older one.
  when 'look' then
    update public.week_mail set seen_on = today where key = k returning * into r;
    if not found then return null; end if;
    return jsonb_build_object('sunday', r.sunday_on is not null, 'plan', r.plan, 'back', case when r.back_on >= today then r.back_on end);

  -- They said yes to Sunday emails, or changed the week those emails carry.
  when 'sunday' then
    update public.week_mail set sunday_on = coalesce(sunday_on, today), back_on = null, seen_on = today, plan = a->>'plan', items = a->'items', lang = a->>'lang' where key = k;
    if not found then return null; end if;
    return '{"sunday":true}';

  -- v151. They changed their week while it waits for that Sunday. Once it has gone, there is nothing to change.
  when 'week' then
    update public.week_mail set seen_on = today, plan = a->>'plan', items = a->'items', lang = a->>'lang' where key = k and back_on >= today returning * into r;
    if not found then return null; end if;
    return jsonb_build_object('back', r.back_on);

  when 'stop' then
    delete from public.week_mail where key = k;
    return 'true';

  -- The Sunday run: starts with a ticket that works once, and asks who hasn't had theirs yet. First the ones whose lectures start tomorrow (and, if one
  -- of those didn't go last Sunday, that one): if the day's emails run out, the weekly ones can wait.
  when 'ticket' then
    delete from public.job_tickets where id = (a->>'ticket')::uuid and made_at > now() - interval '15 minutes';
    return to_jsonb(found);
  when 'due' then
    used := coalesce((select n from public.week_mail_days where day = today), 0);
    return (with w as (select m.*, row_number() over (order by back_on is null, sunday_on, key) as i from public.week_mail m
        where ((sunday_on is not null and not paused) or back_on between today - 7 and today) and last_sunday is distinct from today)
      select jsonb_build_object(
        'list', coalesce(jsonb_agg(jsonb_build_object('key', key, 'email', email, 'plan', plan, 'items', items, 'lang', lang, 'seen_on', seen_on, 'sent_on', sent_on, 'sundays', sundays, 'back', back_on) order by i) filter (where i <= day_max - used), '[]'),
        'left', count(*) filter (where i > day_max - used)) from w);
  when 'sent' then
    update public.week_mail set last_sunday = today, sundays = sundays + 1, back_on = case when back_on > today then back_on end where key = k;
    insert into public.week_mail_days as d (day, n) values (today, 1) on conflict (day) do update set n = d.n + 1;
    return 'true';
  when 'ran' then
    insert into public.launch_settings (key, value) values ('sunday_emails_last_run', a->>'note') on conflict (key) do update set value = excluded.value;
    return 'true';
  else return null;
  end case;
end $$;
revoke all on function public.week_mail_do(jsonb) from public, anon, authenticated;
grant execute on function public.week_mail_do(jsonb) to service_role;

-- 4. The Sunday run. It only starts the function when somebody is waiting for an email, and nobody waits for a paused one.
create or replace function public.run_sunday_emails() returns bigint
language plpgsql security definer set search_path = '' as $$
declare ticket uuid;
begin
  if not exists (select 1 from public.week_mail where ((sunday_on is not null and not paused) or back_on between current_date - 7 and current_date) and last_sunday is distinct from current_date) then return null; end if;
  insert into public.job_tickets default values returning id into ticket;
  return net.http_post(
    url := 'https://iyztarsybpxyaqwicyni.supabase.co/functions/v1/week-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ll-ticket', ticket::text),
    timeout_milliseconds := 120000
  );
end $$;
revoke all on function public.run_sunday_emails() from public, anon, authenticated;

-- 5. Tidying up, every night. The Privacy policy promises these: 30 days after the last email if Sunday emails are off or nobody ever opened them, but never
--    while a week is still waiting for its Sunday, and 8 weeks without opening their week for everybody else.
create or replace function public.tidy_week_mail() returns void
language sql security definer set search_path = '' as $$
  delete from public.week_mail where (back_on is null or back_on < current_date - 7) and case
    when sunday_on is null or seen_on is null then greatest(sent_on, last_sunday) < current_date - 30
    else seen_on < current_date - 56 end;
  delete from public.week_mail_days where day < current_date - 60;
$$;
revoke all on function public.tidy_week_mail() from public, anon, authenticated;

-- How many weeks are waiting, and for which Sunday (70 emails go in a day, so look before a busy one):   select back_on, count(*) from public.week_mail where back_on is not null group by 1 order by 1;
-- How many get the Sunday email, and how many are paused:   select count(*) filter (where not paused) as on_now, count(*) filter (where paused) as paused from public.week_mail where sunday_on is not null;
