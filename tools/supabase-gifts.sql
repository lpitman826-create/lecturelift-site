-- v131: gift term passes as a link. Run once in the Supabase SQL editor (safe to re-run).
-- Flow: buyer pays the gift Payment Link -> Stripe-webhook records a gift with a random 8-character code ->
-- the thank-you page shows lecturelift.co.uk/?gift=CODE -> the friend opens it, signs in with a CONFIRMED email,
-- and claim_gift_code() adds 12 weeks (84 days) of Plus. One use per code.
drop function if exists public.claim_my_gifts();
drop table if exists public.gift_claims;
create table public.gift_claims (
  session_id text primary key,            -- Stripe checkout session id (stops double records)
  code text not null unique,
  days int not null default 84,
  refunded boolean not null default false,
  claimed_by uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.gift_claims enable row level security;   -- no policies: only the service role (webhook) and the functions below can touch it
revoke all on public.gift_claims from anon, authenticated;

-- The buyer's thank-you page asks for the code using the Stripe session id from the redirect (unguessable).
create or replace function public.get_gift_code(p_session text) returns text
language sql security definer set search_path = public as $$
  select code from gift_claims where session_id = p_session and not refunded and claimed_by is null limit 1;
$$;
revoke all on function public.get_gift_code(text) from public;
grant execute on function public.get_gift_code(text) to anon, authenticated;

create or replace function public.claim_gift_code(p_code text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare g gift_claims;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then return 'unconfirmed'; end if;
  select * into g from gift_claims where code = upper(trim(p_code)) for update;
  if not found or g.refunded then return 'bad_code'; end if;
  if g.claimed_by is not null then return 'used'; end if;
  insert into entitlements (user_id, status, bonus_until) values (auth.uid(), 'none', now() + make_interval(days => g.days))
    on conflict (user_id) do update set bonus_until = greatest(coalesce(entitlements.bonus_until, now()), now()) + make_interval(days => g.days), updated_at = now();
  update gift_claims set claimed_by = auth.uid(), claimed_at = now() where session_id = g.session_id;
  return 'ok';
end $$;
revoke all on function public.claim_gift_code(text) from public;
grant execute on function public.claim_gift_code(text) to authenticated;
