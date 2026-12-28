-- 騎手×人気別の単複回収率に、2026-09-14以降の中央のレースを足す。
-- private.jra_payouts は 2026-09-13 で止まっているので、その翌日からは REIN が保存しているレース（rein_race_snapshots の live、結果・払戻つき）を使う。
-- この部分の人気は発走数分前に取った人気（確定人気ではない）。
-- 毎日 0:30（日本時間）に集計し直す（23:20 の確定データ取り込みのあと）。
create or replace function public.rein_refresh_jockey_popularity_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  history_last date;
  first_day date;
  last_day date;
  inserted integer;
begin
  select min(race_date), max(race_date) into first_day, history_last from private.jra_payouts where bet_type = 'win';
  delete from public.rein_jockey_popularity_stats where league = 'jra';
  drop table if exists pg_temp.jockey_popularity_runs;
  create temporary table jockey_popularity_runs on commit drop as
  with paid as (
    select distinct race_id from private.jra_payouts where bet_type = 'win'
  ), win_pay as (
    select race_id, selection_1 as horse_number, max(payout_yen_per_100) as yen
    from private.jra_payouts where bet_type = 'win' group by 1, 2
  ), place_pay as (
    select race_id, selection_1 as horse_number, max(payout_yen_per_100) as yen
    from private.jra_payouts where bet_type = 'place' group by 1, 2
  ), snap as (
    select s.race_date, s.payload as p from public.rein_race_snapshots s
    where s.slot = 'live' and s.payload->'race'->>'league' is null and s.race_date > history_last
      and (s.payload->'review'->>'isFinished')::boolean
      and exists (select 1 from jsonb_array_elements(s.payload->'review'->'payouts') x where x->>'type' = '単勝')
  )
  -- 人気が付いた馬＝出走した馬（取消・除外は人気なし）。中止は出走に数え、払戻0。
  select r.race_date, ltrim(r.jockey_id, '0') as jockey_id, regexp_replace(r.jockey_name, '\s+', '', 'g') as jockey_name,
    r.popularity::int as popularity, coalesce(r.finish_position, 0)::int as finish, coalesce(w.yen, 0) as win_yen, coalesce(pl.yen, 0) as place_yen
  from private.jra_runners r
  join paid using (race_id)
  left join win_pay w on w.race_id = r.race_id and w.horse_number = r.horse_number
  left join place_pay pl on pl.race_id = r.race_id and pl.horse_number = r.horse_number
  where r.popularity between 1 and 18 and coalesce(r.jockey_id, '') <> '' and coalesce(r.surface, '') not like '%障%'
  union all
  select sn.race_date, ltrim(h->>'jockeyId', '0'), regexp_replace(h->>'jockey', '\s+', '', 'g'), (h->>'popularity')::int,
    coalesce((select (f->>'finish')::int from jsonb_array_elements(sn.p->'review'->'finishers') f where (f->>'number')::int = (h->>'number')::int limit 1), 0),
    coalesce((select max((x->>'payout')::int) from jsonb_array_elements(sn.p->'review'->'payouts') x where x->>'type' = '単勝' and x->>'selection' = h->>'number'), 0),
    coalesce((select max((x->>'payout')::int) from jsonb_array_elements(sn.p->'review'->'payouts') x where x->>'type' = '複勝' and x->>'selection' = h->>'number'), 0)
  from snap sn cross join jsonb_array_elements(sn.p->'horses') h
  where (h->>'popularity')::int between 1 and 18 and coalesce(h->>'jockeyId', '') <> ''
    and not coalesce(sn.p->'scratched' @> to_jsonb((h->>'number')::int), false)
    and coalesce(sn.p->'race'->>'course', '') not like '%障%';
  select max(race_date) into last_day from pg_temp.jockey_popularity_runs;
  insert into public.rein_jockey_popularity_stats
    (league, period, jockey_id, jockey_name, popularity, starts, wins, top2, top3, win_return, place_return, date_from, date_to)
  select 'jra', pe.period, ru.jockey_id,
    (array_agg(ru.jockey_name order by ru.race_date desc))[1],
    ru.popularity, count(*), count(*) filter (where ru.finish = 1), count(*) filter (where ru.finish between 1 and 2),
    count(*) filter (where ru.finish between 1 and 3), sum(ru.win_yen), sum(ru.place_yen), greatest(pe.since, first_day), last_day
  from pg_temp.jockey_popularity_runs ru
  join (select 'all'::text as period, first_day as since union all select '3y', (last_day - interval '3 years')::date + 1) pe on ru.race_date >= pe.since
  group by pe.period, pe.since, ru.jockey_id, ru.popularity;
  get diagnostics inserted = row_count;
  -- 同じ騎手の名前は最新の表記にそろえる
  update public.rein_jockey_popularity_stats s set jockey_name = latest.jockey_name
  from (select distinct on (jockey_id) jockey_id, jockey_name from pg_temp.jockey_popularity_runs order by jockey_id, race_date desc) latest
  where s.league = 'jra' and s.jockey_id = latest.jockey_id and s.jockey_name <> latest.jockey_name;
  return inserted;
end;
$$;
revoke all on function public.rein_refresh_jockey_popularity_stats() from public, anon, authenticated;
grant execute on function public.rein_refresh_jockey_popularity_stats() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'rein-jockey-popularity-stats';
select cron.schedule('rein-jockey-popularity-stats', '30 15 * * *', 'select public.rein_refresh_jockey_popularity_stats()');
