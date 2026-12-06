-- 地方競馬の出走記録（馬名ごと）。中央のレースの近走・通過順に、地方の交流重賞などの走りを足すために使う。
-- 地方レースの確定スナップショット（rein_race_snapshots の live、12桁の race_id）が保存されるたびに、トリガーで1頭1行に展開する。
-- 書き込みはトリガーだけ、読み取りは rein-server-data（service role）だけ。ブラウザからは読めない。
create table if not exists public.rein_nar_runs (
  race_id text not null,
  horse_name text not null,
  race_date date not null,
  title text not null default '',
  course text not null default '',
  field_size int,
  finish int,
  popularity int,
  corners text,
  jockey text,
  updated_at timestamptz not null default now(),
  primary key (race_id, horse_name)
);
create index if not exists rein_nar_runs_horse_date on public.rein_nar_runs (horse_name, race_date desc);
alter table public.rein_nar_runs enable row level security;
revoke all on public.rein_nar_runs from anon, authenticated;

create or replace function public.rein_capture_nar_runs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.slot <> 'live' or length(new.race_id) <> 12 or coalesce((new.payload->'review'->>'isFinished')::boolean, false) is not true then
    return new;
  end if;
  begin
    insert into public.rein_nar_runs as r (race_id, horse_name, race_date, title, course, field_size, finish, popularity, corners, jockey, updated_at)
    select new.race_id, f->>'name', new.race_date,
           coalesce(new.payload->'race'->>'title', ''), coalesce(new.payload->'race'->>'course', ''),
           jsonb_array_length(coalesce(new.payload->'horses', '[]'::jsonb)),
           nullif(f->>'finish', '')::numeric::int, nullif(f->>'popularity', '')::numeric::int,
           nullif(f->>'corners', ''), nullif(f->>'jockey', ''), now()
    from jsonb_array_elements(coalesce(new.payload->'review'->'finishers', '[]'::jsonb)) f
    where coalesce(f->>'name', '') <> '' and coalesce(f->>'finish', '') ~ '^[0-9]+$'
    on conflict (race_id, horse_name) do update set
      race_date = excluded.race_date, title = excluded.title, course = excluded.course, field_size = excluded.field_size,
      finish = excluded.finish, popularity = excluded.popularity,
      corners = coalesce(excluded.corners, r.corners), jockey = coalesce(excluded.jockey, r.jockey), updated_at = now();
  exception when others then
    -- 保存そのものは止めない（近走の補足は後から作り直せる）。
    raise warning 'rein_capture_nar_runs skipped %: %', new.race_id, sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists rein_capture_nar_runs on public.rein_race_snapshots;
create trigger rein_capture_nar_runs after insert or update of payload on public.rein_race_snapshots
  for each row execute function public.rein_capture_nar_runs();

-- 中央のレース画面用：出走馬の名前から、指定日より前の地方の走りを新しい順に返す（1頭あたり最大5件）。
create or replace function public.rein_nar_runs_for(p_names text[], p_before date)
returns table (horse_name text, race_id text, race_date date, title text, course text, field_size int, finish int, popularity int, corners text, jockey text)
language sql stable security definer set search_path = public as $$
  select x.horse_name, x.race_id, x.race_date, x.title, x.course, x.field_size, x.finish, x.popularity, x.corners, x.jockey
  from unnest(p_names[1:18]) n(name)
  cross join lateral (
    select * from public.rein_nar_runs r
    where r.horse_name = n.name and r.race_date < p_before and r.race_date >= p_before - 730
    order by r.race_date desc limit 5
  ) x;
$$;
revoke all on function public.rein_nar_runs_for(text[], date) from public, anon, authenticated;

-- 過去分（2025-10〜）を、保存済みの地方の確定スナップショットから入れる。
insert into public.rein_nar_runs (race_id, horse_name, race_date, title, course, field_size, finish, popularity)
select s.race_id, f->>'name', s.race_date, coalesce(s.payload->'race'->>'title', ''), coalesce(s.payload->'race'->>'course', ''),
       jsonb_array_length(coalesce(s.payload->'horses', '[]'::jsonb)),
       nullif(f->>'finish', '')::numeric::int, nullif(f->>'popularity', '')::numeric::int
from public.rein_race_snapshots s
cross join lateral jsonb_array_elements(coalesce(s.payload->'review'->'finishers', '[]'::jsonb)) f
where s.slot = 'live' and length(s.race_id) = 12 and coalesce((s.payload->'review'->>'isFinished')::boolean, false)
  and coalesce(f->>'name', '') <> '' and coalesce(f->>'finish', '') ~ '^[0-9]+$'
on conflict (race_id, horse_name) do nothing;

-- 過去分の通過順：中央でも走っている馬だけ、その馬の「次の地方レース」の出馬表に載っている前走の通過順を使う。
-- 間に中央のレースを挟んだときは、どの走りの通過順か確かめられないので入れない（空のまま）。
with jra_horses as (
  select distinct h->>'name' as name
  from public.rein_race_snapshots s cross join lateral jsonb_array_elements(s.payload->'horses') h
  where s.slot = 'live' and length(s.race_id) = 10
), jra_runs as (
  select h->>'name' as name, s.race_date
  from public.rein_race_snapshots s cross join lateral jsonb_array_elements(s.payload->'horses') h
  where s.slot = 'live' and length(s.race_id) = 10
), ordered as (
  select r.race_id, r.horse_name, r.race_date,
         lead(r.race_id) over (partition by r.horse_name order by r.race_date, r.race_id) as next_race_id,
         lead(r.race_date) over (partition by r.horse_name order by r.race_date, r.race_id) as next_date
  from public.rein_nar_runs r join jra_horses j on j.name = r.horse_name
), picked as (
  select o.race_id, o.horse_name, h->'recentPositions'->>0 as corners
  from ordered o
  join public.rein_race_snapshots s on s.race_id = o.next_race_id and s.slot = 'live'
  cross join lateral jsonb_array_elements(s.payload->'horses') h
  where o.next_race_id is not null and h->>'name' = o.horse_name
    and not exists (select 1 from jra_runs x where x.name = o.horse_name and x.race_date > o.race_date and x.race_date < o.next_date)
)
update public.rein_nar_runs r set corners = p.corners, updated_at = now()
from picked p
where r.race_id = p.race_id and r.horse_name = p.horse_name and r.corners is null
  and p.corners ~ '^[0-9]{1,2}(-[0-9]{1,2}){0,3}$';
