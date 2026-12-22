-- LectureLift v140: the emails for plans that renew. Safe to run twice.
-- Run this BEFORE deploying supabase/functions/stripe-webhook (index.ts and notices.ts).
-- It makes two small tables and asks the database to start the payment function once a day, at 9am UTC.
-- Nobody can read or change these tables from the website: row-level security is on and there are no policies.

-- 1. A record of every plan email that was sent (what it was, which plan, when). No email addresses are kept here.
create table if not exists public.plan_emails (
  id text primary key,                            -- for example remind:sub_123:2027-07-05, so the same email never goes out twice
  kind text not null,                             -- welcome, early, remind, renewed, ended, term, gift, failed, ready
  subscription_id text,
  about date,                                     -- the payment, start or end day the email is about
  resend_id text,                                 -- to look the email up in Resend
  sent_at timestamptz not null default now()
);
alter table public.plan_emails enable row level security;
revoke all on public.plan_emails from anon, authenticated;
grant select, insert on public.plan_emails to service_role;

-- 2. One-use tickets, so only the database can start the daily run.
create table if not exists public.job_tickets (id uuid primary key default gen_random_uuid(), made_at timestamptz not null default now());
alter table public.job_tickets enable row level security;
revoke all on public.job_tickets from anon, authenticated;
grant select, delete on public.job_tickets to service_role;

-- The daily run writes when it last ran into launch_settings.
grant select, insert, update on public.launch_settings to service_role;

-- 3. The daily run.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.run_plan_emails() returns bigint
language sql security definer set search_path = '' as $$
  delete from public.job_tickets where made_at < now() - interval '1 day';
  with t as (insert into public.job_tickets default values returning id)
  select net.http_post(
    url := 'https://iyztarsybpxyaqwicyni.supabase.co/functions/v1/Stripe-webhook',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ll-ticket', t.id::text),
    timeout_milliseconds := 120000
  ) from t;
$$;
revoke all on function public.run_plan_emails() from public, anon, authenticated;

select cron.schedule('lecturelift-plan-emails', '0 9 * * *', 'select public.run_plan_emails()');

-- To run it by hand:          select public.run_plan_emails();
-- To see when it last ran:    select value from public.launch_settings where key = 'plan_emails_last_run';
-- To see what was sent:       select * from public.plan_emails order by sent_at desc limit 20;
-- To stop the daily run:      select cron.unschedule('lecturelift-plan-emails');
