-- LectureLift Plus payments (v84). Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- One row per account saying whether Plus is paid. Only the Stripe webhook (using the secret service key) can write it.
-- A signed-in person can read only their own row, so nobody can give themselves Plus from the browser.

create table if not exists public.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'none',            -- active, trialing, past_due, canceled, none
  plan text,                                      -- monthly, yearly, term
  current_period_end timestamptz,
  stripe_customer_id text,
  stripe_subscription_id text,
  updated_at timestamptz not null default now()
);
create index if not exists entitlements_customer on public.entitlements(stripe_customer_id);
create index if not exists entitlements_sub on public.entitlements(stripe_subscription_id);

alter table public.entitlements enable row level security;
drop policy if exists entitlements_read_own on public.entitlements;
create policy entitlements_read_own on public.entitlements for select using (user_id = auth.uid());
-- No insert/update/delete policies on purpose: the browser cannot change this table.

-- Stops Stripe events processing twice.
create table if not exists public.stripe_events (id text primary key, received_at timestamptz not null default now());
alter table public.stripe_events enable row level security;

-- Permissions (needed on newer Supabase projects): the webhook uses service_role; signed-in people may read (their own row only, via the rule above).
grant select, insert, update, delete on public.entitlements to service_role;
grant select, insert, update, delete on public.stripe_events to service_role;
grant select on public.entitlements to authenticated;
