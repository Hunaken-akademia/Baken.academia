-- REIN「このレースの取扱説明書」の数字（lib/race-guide.ts の GUIDE_STATS の元）。Supabase の SQL エディタで実行する（読み取りのみ）。
-- 元データ：rein_race_snapshots slot='live' のうち、発走前に保存された予想（generated_at < starts_at）で、結果（review.finishers）があるレース。
-- 確定オッズで作り直した予想は入れない（画面に実際に出た予想だけで数える）。
-- レースの型は lib/race-finder.ts の FINDER_CUTS（保存時の単勝オッズの有効頭数）。地方の固めは REIN 本命＝1番人気（鉄板）とそれ以外に分ける。
-- 半分ずつ（2026-10-30 より前／以後）でも数え、数字がぶれないかを確かめる（half = 'all' / 'early' / 'late'）。
with r as (select race_id, starts_at, case when length(race_id)=10 then 'jra' else 'nar' end lg, payload p,
 (payload->'picks'->'main'->>'number')::int mainno, (payload->'picks'->'rival'->>'number')::int rivalno, (payload->'picks'->'longshot'->>'number')::int longno,
 (select case when count(*)>=5 and bool_and((h->>'odds')::numeric>=1) then exp(-sum( (1/(h->>'odds')::numeric)/s.tot * ln((1/(h->>'odds')::numeric)/s.tot) )) end
   from jsonb_array_elements(payload->'horses') h, (select sum(1/(x->>'odds')::numeric) tot from jsonb_array_elements(payload->'horses') x where (x->>'odds')::numeric>=1) s) eff,
 (select (h->>'number')::int from jsonb_array_elements(payload->'horses') h where (h->>'odds')::numeric>0 order by (h->>'odds')::numeric, (h->>'number')::int limit 1) favno
 from rein_race_snapshots where slot='live' and generated_at<starts_at and payload->'picks'->>'status'='ready'
  and jsonb_typeof(payload->'review'->'finishers')='array' and (payload->'review'->>'isFinished')::boolean),
r2 as (select *, case when eff is null then null
   when eff <= case lg when 'nar' then 5.16 else 6.51 end then case when lg='jra' then 'solid' when mainno=favno then 'teppan' else 'solid' end
   when eff < case lg when 'nar' then 6.57 else 8.84 end then 'middle' else 'rough' end k,
 (select jsonb_object_agg(f->>'number', (f->>'finish')::int) from jsonb_array_elements(p->'review'->'finishers') f where (f->>'finish') ~ '^\d+$') fin from r),
x as (select lg, k, h half, fin, mainno, rivalno, longno, favno, starts_at from r2, unnest(array['all', case when starts_at < '2026-10-30' then 'early' else 'late' end]) h where k is not null and fin is not null)
select lg, k, half, count(*) n, min(starts_at)::date d0, max(starts_at)::date d1,
 round(100.0*avg(((fin->>mainno::text)::int=1)::int),1) main_win,
 round(100.0*avg(((fin->>mainno::text)::int<=3)::int),1) main_top3,
 round(100.0*avg(((fin->>rivalno::text)::int<=3)::int) filter (where rivalno is not null),1) rival_top3,
 round(100.0*avg(((fin->>mainno::text)::int=1 or (fin->>rivalno::text)::int=1)::int),1) pair_win,
 round(100.0*avg(((fin->>mainno::text)::int<=3 and (fin->>rivalno::text)::int<=3)::int),1) pair_both,
 round(100.0*avg(((fin->>favno::text)::int=1)::int),1) fav_win,
 round(100.0*avg(((fin->>favno::text)::int<=3)::int),1) fav_top3,
 round(100.0*avg((rivalno=favno)::int),1) rival_is_fav,
 count(longno) long_n, round(100.0*avg(((fin->>longno::text)::int<=3)::int) filter (where longno is not null),1) long_top3
from x group by 1,2,3 order by 1,2,3;
