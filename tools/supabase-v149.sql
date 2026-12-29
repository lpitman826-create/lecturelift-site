-- LectureLift v149: the "tips and offers" list, and reminders on people's phones. Safe to run twice.
-- Paste into Supabase > SQL Editor > New query, then Run. Do this BEFORE deploying supabase/functions/push and the new week-mail.
-- It uses week_mail (tools/supabase-v144.sql), job_tickets and launch_settings (tools/supabase-plan-emails-v140.sql).

-- 1. People who ticked "Send me tips and offers". Only those with a date in ok_at may be emailed: they have shown the inbox is theirs.
create table if not exists public.tips_list (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),   -- for the stop link in a tips email: /?mail=<token>&ask=stop
  email text not null unique,
  source text not null,           -- 'week' (the email-my-week box) or 'account' (sign-up)
  asked_at timestamptz not null default now(),
  ok_at timestamptz               -- when they opened an email from us, or confirmed their account
);
alter table public.tips_list enable row level security;
revoke all on public.tips_list from anon, authenticated, service_role;

create or replace function public.tips_do(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k text := a->>'key';
begin
  case a->>'do'
  when 'ask' then
    insert into public.tips_list (email, source) values (a->>'email', 'week') on conflict (email) do nothing;
  when 'ok' then
    update public.tips_list t set ok_at = coalesce(t.ok_at, now()) from public.week_mail m where m.key = k and t.email = m.email;
  -- "Stop all emails". Call it before week_mail_do('stop'), which forgets whose key it was.
  when 'stop' then
    delete from public.tips_list t where t.token = k or t.email = (select m.email from public.week_mail m where m.key = k);
  else return null;
  end case;
  return 'true';
end $$;
revoke all on function public.tips_do(jsonb) from public, anon, authenticated;
grant execute on function public.tips_do(jsonb) to service_role;

-- Sign-up: the box travels with the new account, and counts once the address is confirmed. It must never stop anyone signing up.
create or replace function public.tips_from_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_op = 'DELETE' then
      delete from public.tips_list where email = lower(old.email);
    elsif new.raw_user_meta_data->>'tips' = '1' and new.email_confirmed_at is not null and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
      insert into public.tips_list as t (email, source, ok_at) values (lower(new.email), 'account', now())
        on conflict (email) do update set ok_at = coalesce(t.ok_at, now());
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.tips_from_account() from public, anon, authenticated;
drop trigger if exists ll_tips_from_account on auth.users;
create trigger ll_tips_from_account after insert or update of email_confirmed_at or delete on auth.users
  for each row execute function public.tips_from_account();

-- 2. Phones that asked for reminders. No name or email: only the address the phone gave us, and the week.
create table if not exists public.push_subs (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  items jsonb not null,           -- [day, hour slot, run, name, minutes, straight after a lecture or work]
  lang text not null default 'en',
  work boolean not null default false,
  seen_on date not null,          -- the last day they opened LectureLift with reminders on
  sent text                       -- the last reminder, as "2027-01-11 6", so none goes twice
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated, service_role;

create or replace function public.push_do(a jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare today date := coalesce((a->>'day')::date, current_date); out jsonb;
begin
  case a->>'do'
  -- the two keys that sign our messages: made once by the function, kept here, never sent to a page except the public one
  when 'keys' then
    if a ? 'keys' then insert into public.launch_settings (key, value) values ('push_keys', a->>'keys') on conflict (key) do nothing; end if;
    return (select value::jsonb from public.launch_settings where key = 'push_keys');
  when 'save' then
    if not exists (select 1 from public.push_subs where endpoint = a->>'endpoint') and (select count(*) from public.push_subs) >= 5000 then return '{"error":"busy"}'; end if;
    insert into public.push_subs as s (endpoint, p256dh, auth, items, lang, work, seen_on)
      values (a->>'endpoint', a->>'p256dh', a->>'auth', a->'items', a->>'lang', (a->>'work')::boolean, today)
      on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, items = excluded.items, lang = excluded.lang, work = excluded.work, seen_on = excluded.seen_on;
    return 'true';
  when 'off' then
    delete from public.push_subs where endpoint = a->>'endpoint';
    return 'true';
  when 'ticket' then
    delete from public.job_tickets where id = (a->>'ticket')::uuid and made_at > now() - interval '15 minutes';
    return to_jsonb(found);
  -- who has a session at this day and hour. Marked as sent here, in the same step, so two runs can't both send it.
  when 'due' then
    with due as (
        update public.push_subs s set sent = today || ' ' || (a->>'slot')
        where s.sent is distinct from today || ' ' || (a->>'slot')
          and exists (select 1 from jsonb_array_elements(s.items) i where (i->>0) = (a->>'weekday') and (i->>1) = (a->>'slot'))
        returning s.*)
      select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'items', items, 'lang', lang, 'work', work)), '[]') into out from due;
    return out;
  else return null;
  end case;
end $$;
revoke all on function public.push_do(jsonb) from public, anon, authenticated;
grant execute on function public.push_do(jsonb) to service_role;

-- 3. On the hour, one hour ahead of the sessions (6:00 to 21:00 in the UK, summer or winter). It only starts the function if a phone is waiting.
create or replace function public.run_push() returns bigint
language plpgsql security definer set search_path = '' as $$
declare ticket uuid;
begin
  if not exists (select 1 from public.push_subs) then return null; end if;
  delete from public.job_tickets where made_at < now() - interval '1 day';
  insert into public.job_tickets default values returning id into ticket;
  return net.http_post(
    url := 'https://iyztarsybpxyaqwicyni.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ll-ticket', ticket::text),
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function public.run_push() from public, anon, authenticated;
select cron.schedule('lecturelift-push', '0 4-20 * * *', 'select public.run_push()');

-- 4. Tidying up, every night, as the Privacy policy says: a tips tick never confirmed goes after 30 days, a phone not seen for 8 weeks too.
create or replace function public.tidy_v149() returns void
language sql security definer set search_path = '' as $$
  delete from public.tips_list where ok_at is null and asked_at < now() - interval '30 days';
  delete from public.push_subs where seen_on < current_date - 56;
$$;
revoke all on function public.tidy_v149() from public, anon, authenticated;
select cron.schedule('lecturelift-tidy-v149', '40 3 * * *', 'select public.tidy_v149()');

-- Who may be sent a tips email:   select email, token from public.tips_list where ok_at is not null;
-- How many phones get reminders:  select count(*) from public.push_subs;
-- To stop the reminders:          select cron.unschedule('lecturelift-push');
