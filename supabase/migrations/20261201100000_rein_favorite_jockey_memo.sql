-- お気に入り騎手のメモ（本人だけが読み書きできる。300文字まで）。
alter table public.rein_favorite_jockeys
  add column if not exists memo text not null default '' check (length(memo) <= 300);
grant update (memo) on public.rein_favorite_jockeys to authenticated;
