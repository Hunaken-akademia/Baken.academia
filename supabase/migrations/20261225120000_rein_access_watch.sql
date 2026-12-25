-- 会員ごとの閲覧記録（2026-12-25 オーナー決定「会員ごとの閲覧記録だけ付ける」）。
-- WAKE の migrations/20261207_wake_access_watch.sql と同じ形。会員が1日に何回・何レース分の分析を開いたかを数えるだけで、止めはしない。
-- サーバー専用（service_role だけ）。35日より古い行は /api/cron/rein-access-watch が消す。
create table if not exists public.rein_access_daily (
  view_date date not null,
  email text not null,
  hits bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (view_date, email)
);
create table if not exists public.rein_access_races (
  view_date date not null,
  email text not null,
  race_key text not null,
  primary key (view_date, email, race_key)
);
alter table public.rein_access_daily enable row level security;
alter table public.rein_access_races enable row level security;
revoke all on public.rein_access_daily, public.rein_access_races from public, anon, authenticated;
grant select, insert, update, delete on public.rein_access_daily, public.rein_access_races to service_role;

create or replace function public.rein_access_bump(p_date date, p_email text, p_hits integer, p_races text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_date is null or p_email is null or p_email = '' or p_hits is null or p_hits < 0 or p_hits > 100000 then return; end if;
  insert into public.rein_access_daily as d (view_date, email, hits) values (p_date, lower(p_email), p_hits)
  on conflict (view_date, email) do update set hits = d.hits + excluded.hits, updated_at = now();
  if p_races is not null and cardinality(p_races) between 1 and 500 then
    insert into public.rein_access_races (view_date, email, race_key)
    select p_date, lower(p_email), left(r, 40) from unnest(p_races) as r where r is not null and r <> ''
    on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.rein_access_bump(date, text, integer, text[]) from public, anon, authenticated;
grant execute on function public.rein_access_bump(date, text, integer, text[]) to service_role;

-- その日の会員ごとの回数とレース数（多い順）。
create or replace function public.rein_access_watch_day(p_date date)
returns table (email text, hits bigint, races bigint) language sql security definer set search_path = '' as $$
  select d.email, d.hits, (select count(*) from public.rein_access_races r where r.view_date = d.view_date and r.email = d.email)
  from public.rein_access_daily d where d.view_date = p_date order by d.hits desc limit 500;
$$;
revoke all on function public.rein_access_watch_day(date) from public, anon, authenticated;
grant execute on function public.rein_access_watch_day(date) to service_role;

-- 自動のブラウザやプログラム、AIアプリの中のブラウザからのログイン（REIN の利用権がある人だけ）。
-- ログインは WAKE と共通なので、REIN の会員に絞る。サーバーが更新するときの "node" は数えない。
create or replace function public.rein_access_watch_sessions(p_since timestamptz)
returns table (email text, kind text, logins bigint, places bigint) language sql security definer set search_path = '' as $$
  select lower(u.email)::text,
    case when s.user_agent ~* 'headless|playwright|puppeteer|selenium|phantom' then 'auto_browser'
         when s.user_agent ~* 'python|curl|wget|axios|go-http|okhttp|java/|libwww' then 'script'
         else 'ai_app' end,
    count(*), count(distinct s.ip)
  from auth.sessions s join auth.users u on u.id = s.user_id
  where s.created_at >= p_since
    and exists (select 1 from public.rein_memberships m where m.auth_user_id = u.id
      and m.status in ('active', 'cancelled') and (m.access_ends_at is null or m.access_ends_at > now()))
    and s.user_agent ~* 'headless|playwright|puppeteer|selenium|phantom|python|curl|wget|axios|go-http|okhttp|java/|libwww|claude/|chatgpt|openai|operator|perplexity|comet'
  group by 1, 2 order by 3 desc limit 200;
$$;
revoke all on function public.rein_access_watch_sessions(timestamptz) from public, anon, authenticated;
grant execute on function public.rein_access_watch_sessions(timestamptz) to service_role;

create or replace function public.rein_access_prune(p_before date)
returns void language sql security definer set search_path = '' as $$
  delete from public.rein_access_races where view_date < p_before;
  delete from public.rein_access_daily where view_date < p_before;
$$;
revoke all on function public.rein_access_prune(date) from public, anon, authenticated;
grant execute on function public.rein_access_prune(date) to service_role;
