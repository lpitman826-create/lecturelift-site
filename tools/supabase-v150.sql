-- LectureLift v150: "Email me every Sunday" straight from the box on the site, Sunday emails that pause when nobody opens them, and a count of who
-- comes back. Safe to run twice.
-- Paste into Supabase > SQL Editor > New query, then Run. Do this first, then deploy supabase/functions/week-mail, then the site: what is live before
-- each step keeps working with it. It changes week_mail and its functions, which tools/supabase-v144.sql made.

-- 1. The visit counts also take the two for coming back: a plan opened again on a later day, within a week of making it, and in any week after that.
create or replace function public.track_event(p_event text, p_src text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s text := lower(coalesce(p_src, ''));
begin
  if p_event not in ('visit','day_tapped','plan_built','plan_shared','invite_sent','upgrade_clicked','save_prompt_shown','save_prompt_clicked',
                     'mail_sent','mail_opened','mail_back','sunday_on','back_7days','back_weekly') then return; end if;
  if s !~ '^[a-z0-9_-]{0,24}$' then s := 'other'; end if;
  insert into public.event_counts(day, event, src, n) values (current_date, p_event, s, 1)
  on conflict (day, event, src) do update set n = public.event_counts.n + 1;
end $$;
grant execute on function public.track_event(text, text) to anon, authenticated;

-- 2. How many Sunday emails each address has had, and whether they are paused: two have gone and nobody has opened their week from any of ours.
alter table public.week_mail add column if not exists sundays integer not null default 0;
alter table public.week_mail add column if not exists paused boolean generated always as (sunday_on is not null and seen_on is null and sundays >= 2) stored;

-- 3. Everything the week-mail function may do here, one step at a time. "day" is the day in the UK. (From v144. New: "yes", "opened" and "other", and the pause.)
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
    return jsonb_build_object('key', r.key, 'fresh', fresh, 'sunday', r.sunday_on is not null and not r.paused,
      'opened', r.sunday_on is not null and r.seen_on is not null, 'other', r.plan is distinct from a->>'plan');

  -- v150. They tapped "Email me every Sunday" in the box on the site, and that email has gone. Anyone can type an address there, so this doesn't count
  -- as opening one, and it never changes the week of somebody who has. On a Sunday they have just had the week ahead, so the next one is a week later.
  when 'yes' then
    update public.week_mail set sunday_on = today, seen_on = null, sundays = 0, plan = a->>'plan', items = a->'items', lang = a->>'lang',
        last_sunday = case when extract(isodow from today) = 7 then today end
      where key = k and (sunday_on is null or seen_on is null);
    return to_jsonb(found);

  -- That email didn't go, so take it back. An address we have never emailed isn't kept.
  when 'undo' then
    update public.week_mail_days set n = greatest(n - 1, 0) where day = today;
    if (a->>'fresh')::boolean then delete from public.week_mail where key = k and sunday_on is null;
    else update public.week_mail set sent_n = greatest(sent_n - 1, 0) where key = k; end if;
    return 'true';

  -- They opened their week from an email, which also starts paused ones again. With Sunday emails on, they get the week those carry too, in case this device has an older one.
  when 'look' then
    update public.week_mail set seen_on = today where key = k returning * into r;
    if not found then return null; end if;
    return jsonb_build_object('sunday', r.sunday_on is not null, 'plan', r.plan);

  -- They said yes to Sunday emails, or changed the week those emails carry.
  when 'sunday' then
    update public.week_mail set sunday_on = coalesce(sunday_on, today), seen_on = today, plan = a->>'plan', items = a->'items', lang = a->>'lang' where key = k;
    if not found then return null; end if;
    return '{"sunday":true}';

  when 'stop' then
    delete from public.week_mail where key = k;
    return 'true';

  -- The Sunday run: starts with a ticket that works once, and asks who hasn't had theirs yet.
  when 'ticket' then
    delete from public.job_tickets where id = (a->>'ticket')::uuid and made_at > now() - interval '15 minutes';
    return to_jsonb(found);
  when 'due' then
    used := coalesce((select n from public.week_mail_days where day = today), 0);
    return (with w as (select m.*, row_number() over (order by sunday_on, key) as i from public.week_mail m where sunday_on is not null and not paused and last_sunday is distinct from today)
      select jsonb_build_object(
        'list', coalesce(jsonb_agg(jsonb_build_object('key', key, 'email', email, 'plan', plan, 'items', items, 'lang', lang, 'seen_on', seen_on, 'sent_on', sent_on, 'sundays', sundays) order by i) filter (where i <= day_max - used), '[]'),
        'left', count(*) filter (where i > day_max - used)) from w);
  when 'sent' then
    update public.week_mail set last_sunday = today, sundays = sundays + 1 where key = k;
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
  if not exists (select 1 from public.week_mail where sunday_on is not null and not paused and last_sunday is distinct from current_date) then return null; end if;
  insert into public.job_tickets default values returning id into ticket;
  return net.http_post(
    url := 'https://iyztarsybpxyaqwicyni.supabase.co/functions/v1/week-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ll-ticket', ticket::text),
    timeout_milliseconds := 120000
  );
end $$;
revoke all on function public.run_sunday_emails() from public, anon, authenticated;

-- 5. Tidying up, every night. The Privacy policy promises these: 30 days without Sunday emails, or after the last one if nobody ever opened them,
--    and 8 weeks without opening their week for everybody else.
create or replace function public.tidy_week_mail() returns void
language sql security definer set search_path = '' as $$
  delete from public.week_mail where case
    when sunday_on is null then sent_on < current_date - 30
    when seen_on is null then greatest(sent_on, last_sunday) < current_date - 30
    else seen_on < current_date - 56 end;
  delete from public.week_mail_days where day < current_date - 60;
$$;
revoke all on function public.tidy_week_mail() from public, anon, authenticated;

-- How many get the Sunday email, and how many are paused:   select count(*) filter (where not paused) as on_now, count(*) filter (where paused) as paused from public.week_mail where sunday_on is not null;
-- Who came back, each day:                                  select day, event, sum(n) from public.event_counts where event in ('plan_built','back_7days','back_weekly') group by 1, 2 order by 1 desc, 2;
