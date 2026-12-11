-- 馬場日和（JRA全10場の天気と馬場情報）の保存場所。1行だけ持ち、サーバー（service_role）だけが読み書きする。
-- 本番への適用が必要（このテーブルが無いと /baba-biyori は「読み込みに失敗」と表示される）。
create table if not exists public.rein_baba_biyori (
  id text primary key,
  payload jsonb,
  refreshing_since timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.rein_baba_biyori enable row level security;
revoke all on public.rein_baba_biyori from anon, authenticated;
grant select, insert, update on public.rein_baba_biyori to service_role;
insert into public.rein_baba_biyori (id) values ('main') on conflict (id) do nothing;
