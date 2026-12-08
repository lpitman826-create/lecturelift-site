-- LectureLift v88 fixes. Paste the whole file into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Run AFTER tools/supabase-launch.sql (it uses entitlements.bonus_until and referral_claims from that file).
-- 1. Cloud sync: signed-in people had no permission on user_data / profiles, so saving plans to an account failed.
-- 2. Delete account is refused while a paid plan is still running (otherwise Stripe keeps charging).
-- 3. Invite-a-friend only counts once both emails are confirmed.
-- 4. Tidy-ups: tighter function and table permissions, duplicate indexes and policy, faster policies.

-- 1. Cloud sync permissions (the rules in the policies still limit everyone to their own rows)
grant select, insert, update on public.user_data to authenticated;
grant select, update on public.profiles to authenticated;

-- 2. Delete account: block while a subscription is live
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from entitlements e where e.user_id = auth.uid() and e.stripe_subscription_id is not null
             and e.status in ('active','trialing','past_due')) then
    raise exception 'active_subscription';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 3. Invite-a-friend: both emails must be confirmed
create or replace function public.claim_referral(p_code text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare r uuid; n int;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null) then return 'unconfirmed'; end if;
  select user_id into r from referral_codes where code = upper(trim(p_code));
  if r is null then return 'bad_code'; end if;
  if r = auth.uid() then return 'own_code'; end if;
  if exists (select 1 from referral_claims where friend_id = auth.uid()) then return 'already_claimed'; end if;
  insert into referral_claims (friend_id, referrer_id) values (auth.uid(), r);
  insert into entitlements (user_id, status, bonus_until) values (auth.uid(), 'none', now() + interval '30 days')
    on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + interval '30 days', updated_at = now();
  select count(*) into n from referral_claims c where c.referrer_id = r
    and exists (select 1 from auth.users f where f.id = c.friend_id and f.email_confirmed_at is not null);
  if n <= 12 and exists (select 1 from auth.users u where u.id = r and u.email_confirmed_at is not null) then
    insert into entitlements (user_id, status, bonus_until) values (r, 'none', now() + interval '30 days')
      on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + interval '30 days', updated_at = now();
  end if;
  return 'ok';
end $$;
revoke all on function public.claim_referral(text) from public, anon;
grant execute on function public.claim_referral(text) to authenticated;

-- 4a. Functions only the people who need them can call (policies and the webhook keep working)
revoke all on function public.has_plus(uuid) from public, anon, authenticated;
grant execute on function public.has_plus(uuid) to service_role;
revoke all on function public.is_squad_coach(uuid) from public, anon;
revoke all on function public.is_squad_member(uuid) from public, anon;
grant execute on function public.is_squad_coach(uuid), public.is_squad_member(uuid) to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 4b. Tables: no TRUNCATE / REFERENCES / TRIGGER for the browser roles
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

-- 4c. Duplicate indexes and policy; index for squads.coach_id
drop index if exists public.entitlements_customer_idx;
drop index if exists public.entitlements_sub_idx;
drop policy if exists "read own entitlement" on public.entitlements;
create index if not exists squads_coach_id on public.squads(coach_id);

-- 4d. Faster policies (same rules, auth.uid() evaluated once per query)
drop policy if exists entitlements_read_own on public.entitlements;
create policy entitlements_read_own on public.entitlements for select using (user_id = (select auth.uid()));
drop policy if exists "own profile read" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read" on public.profiles for select using ((select auth.uid()) = id);
create policy "own profile update" on public.profiles for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "own data read" on public.user_data;
drop policy if exists "own data insert" on public.user_data;
drop policy if exists "own data update" on public.user_data;
create policy "own data read" on public.user_data for select using ((select auth.uid()) = user_id);
create policy "own data insert" on public.user_data for insert with check ((select auth.uid()) = user_id);
create policy "own data update" on public.user_data for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists squads_coach_read on public.squads;
drop policy if exists squads_coach_change on public.squads;
drop policy if exists squads_coach_delete on public.squads;
create policy squads_coach_read on public.squads for select using (coach_id = (select auth.uid()));
create policy squads_coach_change on public.squads for update using (coach_id = (select auth.uid())) with check (coach_id = (select auth.uid()));
create policy squads_coach_delete on public.squads for delete using (coach_id = (select auth.uid()));
drop policy if exists members_self_read on public.squad_members;
drop policy if exists members_self_change on public.squad_members;
drop policy if exists members_leave_or_remove on public.squad_members;
create policy members_self_read on public.squad_members for select using (user_id = (select auth.uid()));
create policy members_self_change on public.squad_members for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy members_leave_or_remove on public.squad_members for delete using (user_id = (select auth.uid()) or public.is_squad_coach(squad_id));
