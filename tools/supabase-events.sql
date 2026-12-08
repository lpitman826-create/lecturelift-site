-- LectureLift event counts (v95). Paste into Supabase > SQL Editor > New query, then Run. Safe to run twice.
-- Count-only: one row per day + event + source tag. No user ids, no IP, no device ids, no cookies.
create table if not exists public.event_counts (
  day date not null default current_date,
  event text not null,
  src text not null default '',
  n integer not null default 0,
  primary key (day, event, src)
);
alter table public.event_counts enable row level security;   -- no policies: the browser can only call track_event
revoke all on public.event_counts from anon, authenticated;

create or replace function public.track_event(p_event text, p_src text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s text := lower(coalesce(p_src, ''));
begin
  if p_event not in ('visit','plan_built','plan_shared','invite_sent','upgrade_clicked') then return; end if;
  if s !~ '^[a-z0-9_-]{0,24}$' then s := 'other'; end if;
  insert into public.event_counts(day, event, src, n) values (current_date, p_event, s, 1)
  on conflict (day, event, src) do update set n = public.event_counts.n + 1;
end $$;
grant execute on function public.track_event(text, text) to anon, authenticated;

-- Weekly funnel read-out (Lewis asks Claude for it; not callable from the site).
create or replace function public.funnel_report(p_days integer default 7)
returns table(event text, src text, total bigint) language sql security definer set search_path = public as $$
  select event, src, sum(n)::bigint from public.event_counts where day > current_date - p_days group by event, src
  union all
  select 'paid', coalesce(plan,''), count(*) from public.entitlements
   where status in ('active','trialing') and updated_at > now() - make_interval(days => p_days) group by plan
  order by 1, 3 desc;
$$;
revoke all on function public.funnel_report(integer) from public, anon, authenticated;
