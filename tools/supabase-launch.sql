-- LectureLift launch pack (v87): invite-a-friend free months, Club plan unlocking. Paste the whole file into
-- Supabase > SQL Editor > New query, then Run. Safe to run twice. Run AFTER supabase-payments.sql and supabase-squads.sql.
-- Nothing here changes what people see until the site is switched to live payments (plus.mode 'supabase').

-- 1. Free months: a date until which an account has Plus without paying (invite-a-friend credits).
alter table public.entitlements add column if not exists bonus_until timestamptz;

-- 2. Invite codes. The site makes a 6-character code per person; this stores it so a friend's code can be looked up.
create table if not exists public.referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$')
);
-- One row per friend who used a code (a person can use only one code, once).
create table if not exists public.referral_claims (
  friend_id uuid primary key references auth.users(id) on delete cascade,
  referrer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.referral_codes enable row level security;
alter table public.referral_claims enable row level security;
drop policy if exists referral_codes_read_own on public.referral_codes;
create policy referral_codes_read_own on public.referral_codes for select using (user_id = auth.uid());
drop policy if exists referral_claims_read_own on public.referral_claims;
create policy referral_claims_read_own on public.referral_claims for select using (friend_id = auth.uid() or referrer_id = auth.uid());
-- No insert/update policies: the browser can only use the two functions below.

create or replace function public.register_my_code(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  insert into referral_codes (user_id, code) values (auth.uid(), upper(trim(p_code))) on conflict (user_id) do nothing;
exception when unique_violation then null;   -- someone else already holds that code: the site just keeps trying its own
end $$;

-- Use a friend's code: you and they each get 30 days of Plus. A friend can earn at most 12 credits.
-- Returns: ok, bad_code, own_code, already_claimed.
create or replace function public.claim_referral(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare r uuid; n int;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select user_id into r from referral_codes where code = upper(trim(p_code));
  if r is null then return 'bad_code'; end if;
  if r = auth.uid() then return 'own_code'; end if;
  if exists (select 1 from referral_claims where friend_id = auth.uid()) then return 'already_claimed'; end if;
  insert into referral_claims (friend_id, referrer_id) values (auth.uid(), r);
  insert into entitlements (user_id, status, bonus_until) values (auth.uid(), 'none', now() + interval '30 days')
    on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + interval '30 days', updated_at = now();
  select count(*) into n from referral_claims where referrer_id = r;
  if n <= 12 then
    insert into entitlements (user_id, status, bonus_until) values (r, 'none', now() + interval '30 days')
      on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + interval '30 days', updated_at = now();
  end if;
  return 'ok';
end $$;

revoke all on function public.register_my_code(text) from public;
revoke all on function public.claim_referral(text) from public;
grant execute on function public.register_my_code(text) to authenticated;
grant execute on function public.claim_referral(text) to authenticated;

-- 3. Club plan. A coach with an active 'club' entitlement gets Plus, and so does every player in their squads.
create or replace function public.my_club_plus() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from squad_members m
    join squads s on s.id = m.squad_id
    join entitlements e on e.user_id = s.coach_id
    where m.user_id = auth.uid() and e.plan = 'club' and e.status in ('active', 'trialing')
      and (e.current_period_end is null or e.current_period_end > now())
  )
$$;
revoke all on function public.my_club_plus() from public;
grant execute on function public.my_club_plus() to authenticated;

-- Switch: while 'false' anyone signed in can still create squads (the pilot, today). At go-live run:
--   update public.launch_settings set value = 'true' where key = 'require_club_for_squads';
-- Then only coaches with an active Club plan can create squads. Pilot coaches can be given a Club entitlement by hand:
--   insert into public.entitlements (user_id, status, plan) values ('<their user id>', 'active', 'club')
--     on conflict (user_id) do update set status = 'active', plan = 'club', current_period_end = null;
create table if not exists public.launch_settings (key text primary key, value text not null);
alter table public.launch_settings enable row level security;   -- no policies: only the SQL editor and the functions can read it
insert into public.launch_settings (key, value) values ('require_club_for_squads', 'false') on conflict (key) do nothing;

create or replace function public.create_squad(p_name text)
returns table (id uuid, name text, join_code text)
language plpgsql security definer set search_path = public as $$
declare v squads%rowtype;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if coalesce((select l.value from launch_settings l where l.key = 'require_club_for_squads'), 'false') = 'true'
     and not exists (select 1 from entitlements e where e.user_id = auth.uid() and e.plan = 'club' and e.status in ('active', 'trialing')
                     and (e.current_period_end is null or e.current_period_end > now())) then
    raise exception 'club_plan_needed';
  end if;
  if (select count(*) from squads s where s.coach_id = auth.uid()) >= 5 then raise exception 'too_many_squads'; end if;
  insert into squads (coach_id, name) values (auth.uid(), left(trim(p_name), 40)) returning * into v;
  return query select v.id, v.name, v.join_code;
end $$;
