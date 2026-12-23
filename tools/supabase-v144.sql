-- LectureLift v144: "email me my week", and the new steps in the visit counts. Safe to run twice.
-- Paste into Supabase > SQL Editor > New query, then Run. Do this BEFORE deploying supabase/functions/week-mail.
-- It uses job_tickets and launch_settings, which tools/supabase-plan-emails-v140.sql made (run on 22 December 2026).

-- 1. The visit counts also take the new steps: a day tapped on the first screen, and what happens with the emails.
create or replace function public.track_event(p_event text, p_src text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s text := lower(coalesce(p_src, ''));
begin
  if p_event not in ('visit','day_tapped','plan_built','plan_shared','invite_sent','upgrade_clicked','save_prompt_shown','save_prompt_clicked',
                     'mail_sent','mail_opened','mail_back','sunday_on') then return; end if;
  if s !~ '^[a-z0-9_-]{0,24}$' then s := 'other'; end if;
  insert into public.event_counts(day, event, src, n) values (current_date, p_event, s, 1)
  on conflict (day, event, src) do update set n = public.event_counts.n + 1;
end $$;
grant execute on function public.track_event(text, text) to anon, authenticated;

-- 2. The addresses that asked for their week. Nobody can read this from the website, or with the service key: only week_mail_do() below touches it.
create table if not exists public.week_mail (
  key text primary key default replace(gen_random_uuid()::text, '-', ''),   -- only ever sent to the inbox: whoever has it can stop the emails
  email text not null,
  sent_on date not null,          -- the last day they emailed themselves a week, and how many times that day
  sent_n integer not null default 1,
  sunday_on date,                 -- the day they said yes to Sunday emails (empty = no Sunday emails)
  plan text,                      -- only with Sunday emails: the week, as packPlan() in index.html writes it...
  items jsonb,                    -- ...its sessions: [day, hour, run, name, minutes]...
  lang text not null default 'en',
  seen_on date,                   -- ...and the last day they opened their week from an email or changed it
  last_sunday date                -- the last Sunday email that went out
);
-- One row for each person: name+anything@example.com counts as name@example.com.
create unique index if not exists week_mail_person on public.week_mail ((regexp_replace(email, '\+[^@]*@', '@')));
create table if not exists public.week_mail_days (day date primary key, n integer not null);   -- emails sent each day, for the daily limit
alter table public.week_mail enable row level security;
alter table public.week_mail_days enable row level security;
revoke all on public.week_mail, public.week_mail_days from anon, authenticated, service_role;

-- 3. Everything the week-mail function may do here, one step at a time. "day" is the day in the UK.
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
    return jsonb_build_object('key', r.key, 'fresh', fresh, 'sunday', r.sunday_on is not null);

  -- That email didn't go, so take it back. An address we have never emailed isn't kept.
  when 'undo' then
    update public.week_mail_days set n = greatest(n - 1, 0) where day = today;
    if (a->>'fresh')::boolean then delete from public.week_mail where key = k and sunday_on is null;
    else update public.week_mail set sent_n = greatest(sent_n - 1, 0) where key = k; end if;
    return 'true';

  -- They opened their week from an email. With Sunday emails on, they also get the week those carry, in case this device has an older one.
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
    return (with w as (select m.*, row_number() over (order by sunday_on, key) as i from public.week_mail m where sunday_on is not null and last_sunday is distinct from today)
      select jsonb_build_object(
        'list', coalesce(jsonb_agg(jsonb_build_object('key', key, 'email', email, 'plan', plan, 'items', items, 'lang', lang, 'seen_on', seen_on) order by i) filter (where i <= day_max - used), '[]'),
        'left', count(*) filter (where i > day_max - used)) from w);
  when 'sent' then
    update public.week_mail set last_sunday = today where key = k;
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

-- 4. The Sunday run, at 5pm and 6pm UTC. It only starts the function when somebody is waiting for an email.
create or replace function public.run_sunday_emails() returns bigint
language plpgsql security definer set search_path = '' as $$
declare ticket uuid;
begin
  if not exists (select 1 from public.week_mail where sunday_on is not null and last_sunday is distinct from current_date) then return null; end if;
  insert into public.job_tickets default values returning id into ticket;
  return net.http_post(
    url := 'https://iyztarsybpxyaqwicyni.supabase.co/functions/v1/week-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ll-ticket', ticket::text),
    timeout_milliseconds := 120000
  );
end $$;
revoke all on function public.run_sunday_emails() from public, anon, authenticated;
select cron.schedule('lecturelift-sunday-emails', '0 17,18 * * 0', 'select public.run_sunday_emails()');

-- 5. Tidying up, every night. The Privacy policy promises these: 30 days without Sunday emails, 8 weeks without opening their week with them.
create or replace function public.tidy_week_mail() returns void
language sql security definer set search_path = '' as $$
  delete from public.week_mail where case when sunday_on is null then sent_on < current_date - 30 else seen_on < current_date - 56 end;
  delete from public.week_mail_days where day < current_date - 60;
$$;
revoke all on function public.tidy_week_mail() from public, anon, authenticated;
select cron.schedule('lecturelift-tidy-week-mail', '30 3 * * *', 'select public.tidy_week_mail()');

-- How many emails went out:        select * from public.week_mail_days order by day desc limit 14;
-- How many get the Sunday email:   select count(*) from public.week_mail where sunday_on is not null;
-- When the Sunday run last ran:    select value from public.launch_settings where key = 'sunday_emails_last_run';
-- To stop the Sunday emails:       select cron.unschedule('lecturelift-sunday-emails');
