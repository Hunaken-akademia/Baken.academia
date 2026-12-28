-- 騎手×人気別の単勝・複勝回収率（中央）。private.jra_runners と private.jra_payouts から集計した結果だけを持つ。
-- サーバー（service_role）だけが読む。集計し直しは select public.rein_refresh_jockey_popularity_stats();
-- 期間：period='all' は払戻データのある全期間（2021-08-14〜）、'3y' はデータ最終日から3年。
create table if not exists public.rein_jockey_popularity_stats (
  league text not null,
  period text not null,
  jockey_id text not null,
  jockey_name text not null,
  popularity smallint not null,
  starts integer not null,
  wins integer not null,
  top2 integer not null,
  top3 integer not null,
  win_return bigint not null,   -- 単勝の払戻合計（100円あたりの円）
  place_return bigint not null, -- 複勝の払戻合計（100円あたりの円）
  date_from date not null,
  date_to date not null,
  updated_at timestamptz not null default now(),
  primary key (league, period, jockey_id, popularity)
);
alter table public.rein_jockey_popularity_stats enable row level security;
revoke all on public.rein_jockey_popularity_stats from anon, authenticated;
grant select on public.rein_jockey_popularity_stats to service_role;

create or replace function public.rein_refresh_jockey_popularity_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_day date;
  first_day date;
  inserted integer;
begin
  select min(race_date), max(race_date) into first_day, last_day from private.jra_payouts where bet_type = 'win';
  delete from public.rein_jockey_popularity_stats where league = 'jra';
  with paid as (
    select distinct race_id from private.jra_payouts where bet_type = 'win'
  ), win_pay as (
    select race_id, selection_1 as horse_number, max(payout_yen_per_100) as yen
    from private.jra_payouts where bet_type = 'win' group by 1, 2
  ), place_pay as (
    select race_id, selection_1 as horse_number, max(payout_yen_per_100) as yen
    from private.jra_payouts where bet_type = 'place' group by 1, 2
  ), runs as (
    -- 人気が付いた馬＝出走した馬（取消・除外は人気なし）。中止は出走に数え、払戻0。
    select r.race_date, ltrim(r.jockey_id, '0') as jockey_id, regexp_replace(r.jockey_name, '\s+', '', 'g') as jockey_name,
      r.popularity, coalesce(r.finish_position, 0) as finish, coalesce(w.yen, 0) as win_yen, coalesce(p.yen, 0) as place_yen
    from private.jra_runners r
    join paid using (race_id)
    left join win_pay w on w.race_id = r.race_id and w.horse_number = r.horse_number
    left join place_pay p on p.race_id = r.race_id and p.horse_number = r.horse_number
    where r.popularity between 1 and 18 and coalesce(r.jockey_id, '') <> '' and coalesce(r.surface, '') not like '%障%'
  ), periods as (
    select 'all'::text as period, first_day as since
    union all select '3y', (last_day - interval '3 years')::date + 1
  )
  insert into public.rein_jockey_popularity_stats
    (league, period, jockey_id, jockey_name, popularity, starts, wins, top2, top3, win_return, place_return, date_from, date_to)
  select 'jra', pe.period, ru.jockey_id,
    (array_agg(ru.jockey_name order by ru.race_date desc))[1],
    ru.popularity, count(*), count(*) filter (where ru.finish = 1), count(*) filter (where ru.finish between 1 and 2),
    count(*) filter (where ru.finish between 1 and 3), sum(ru.win_yen), sum(ru.place_yen), greatest(pe.since, first_day), last_day
  from runs ru join periods pe on ru.race_date >= pe.since
  group by pe.period, pe.since, ru.jockey_id, ru.popularity;
  get diagnostics inserted = row_count;
  -- 同じ騎手の名前は期間内の最新表記にそろえる
  update public.rein_jockey_popularity_stats s set jockey_name = latest.jockey_name
  from (
    select distinct on (ltrim(jockey_id, '0')) ltrim(jockey_id, '0') as jockey_id, regexp_replace(jockey_name, '\s+', '', 'g') as jockey_name
    from private.jra_runners where coalesce(jockey_id, '') <> '' order by ltrim(jockey_id, '0'), race_date desc
  ) latest
  where s.league = 'jra' and s.jockey_id = latest.jockey_id and s.jockey_name <> latest.jockey_name;
  return inserted;
end;
$$;
revoke all on function public.rein_refresh_jockey_popularity_stats() from public, anon, authenticated;
grant execute on function public.rein_refresh_jockey_popularity_stats() to service_role;
