-- v131: gift term passes. Run once in the Supabase SQL editor (safe to re-run).
-- The Stripe-webhook records a gift here when someone pays the gift link; the recipient gets 12 weeks of Plus
-- the first time they are signed in with that CONFIRMED email.
create table if not exists public.gift_claims (
  session_id text primary key,            -- Stripe checkout session id (stops double records)
  email text not null,                    -- recipient email, lower case
  days int not null default 84,
  refunded boolean not null default false,
  claimed_by uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.gift_claims enable row level security;   -- no policies: only the service role (webhook) and the function below can touch it
revoke all on public.gift_claims from anon, authenticated;

create or replace function public.claim_my_gifts() returns int
language plpgsql security definer set search_path = public, auth as $$
declare em text; g record; n int := 0;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select lower(email) into em from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if em is null then return 0; end if;
  for g in select session_id, days from gift_claims where email = em and claimed_by is null and not refunded for update loop
    insert into entitlements (user_id, status, bonus_until) values (auth.uid(), 'none', now() + make_interval(days => g.days))
      on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + make_interval(days => g.days), updated_at = now();
    update gift_claims set claimed_by = auth.uid(), claimed_at = now() where session_id = g.session_id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.claim_my_gifts() from public;
grant execute on function public.claim_my_gifts() to authenticated;
