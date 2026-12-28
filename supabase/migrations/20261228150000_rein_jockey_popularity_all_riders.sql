-- 騎手×人気別の単複回収率：確定人気だけで集計し、JRAのページにリンクが無い騎手（短期免許・地方所属）も入れる。
-- ・発走数分前の人気での補完はやめる（確定人気と約36%の馬でずれていたため）。
-- ・騎手IDが無い騎乗は、同じ名前のIDが1つだけあればそのIDに、無ければ 'n:名前' でまとめる。
-- ・毎日 0:30（日本時間）に集計し直す（23:20 の確定データ取り込みのあと）。
create or replace function public.rein_refresh_jockey_popularity_stats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_day date;
  last_day date;
  inserted integer;
begin
  select min(race_date), max(race_date) into first_day, last_day from private.jra_payouts where bet_type = 'win';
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
  ), named as (
    -- 人気が付いた馬＝出走した馬（取消・除外は人気なし）。中止は出走に数え、払戻0。
    select r.race_id, r.race_date, r.horse_number, r.popularity::int as popularity, coalesce(r.finish_position, 0)::int as finish,
      nullif(ltrim(coalesce(r.jockey_id, ''), '0'), '') as jockey_id,
      nullif(regexp_replace(coalesce(r.jockey_name, ''), '\s+', '', 'g'), '') as jockey_name
    from private.jra_runners r
    where r.race_date >= first_day and r.popularity between 1 and 18 and coalesce(r.surface, '') not like '%障%'
  ), ids as (
    select jockey_name, min(jockey_id) as jockey_id from named
    where jockey_id is not null and jockey_name is not null
    group by jockey_name having count(distinct jockey_id) = 1
  )
  select n.race_date, coalesce(n.jockey_id, i.jockey_id, 'n:' || n.jockey_name) as jockey_id, n.jockey_name,
    n.popularity, n.finish, coalesce(w.yen, 0) as win_yen, coalesce(p.yen, 0) as place_yen
  from named n
  join paid using (race_id)
  left join ids i on i.jockey_name = n.jockey_name
  left join win_pay w on w.race_id = n.race_id and w.horse_number = n.horse_number
  left join place_pay p on p.race_id = n.race_id and p.horse_number = n.horse_number
  where n.jockey_name is not null;
  insert into public.rein_jockey_popularity_stats
    (league, period, jockey_id, jockey_name, popularity, starts, wins, top2, top3, win_return, place_return, date_from, date_to)
  select 'jra', pe.period, ru.jockey_id,
    (array_agg(ru.jockey_name order by ru.race_date desc))[1],
    ru.popularity, count(*), count(*) filter (where ru.finish = 1), count(*) filter (where ru.finish between 1 and 2),
    count(*) filter (where ru.finish between 1 and 3), sum(ru.win_yen), sum(ru.place_yen), pe.since, last_day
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
