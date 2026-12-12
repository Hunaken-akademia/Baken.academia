-- REIN のプッシュ通知（2026-12-12、WAKE の migrations/20261210_wake_push.sql と同じ形）。
-- 仕組みは rein-web/lib/rein-push.ts・app/api/push・app/api/cron/rein-push。
-- 画面（ブラウザ）からは直接読めない（RLS オン・ポリシーなし）。サーバー（service_role）だけが読み書きする。

-- 通知を受け取る端末（1端末1行。同じ人が複数の端末を登録できる）
create table if not exists public.rein_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null,
  email text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rein_push_subscriptions_user_idx on public.rein_push_subscriptions (user_id);

-- 種類ごとのオン・オフ（アカウントごと）
create table if not exists public.rein_push_prefs (
  user_id uuid primary key,
  email text not null,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 送った記録（同じ通知を二度送らない）
create table if not exists public.rein_push_sent (
  user_id uuid not null,
  kind text not null,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
create index if not exists rein_push_sent_at_idx on public.rein_push_sent (sent_at);

-- レース画面の「🔔 発走前に通知」を押したレース
create table if not exists public.rein_push_watches (
  user_id uuid not null,
  race_date date not null,
  race_id text not null check (race_id ~ '^[0-9]{10}([0-9]{2})?$'),
  created_at timestamptz not null default now(),
  primary key (user_id, race_date, race_id)
);
create index if not exists rein_push_watches_day_idx on public.rein_push_watches (race_date);

-- 大事なお知らせを全員へ（1行入れると、9:00〜21:59 の次の回で「大事なお知らせ」をオンにしている全員へ送る）
-- 例：insert into public.rein_push_broadcasts (title, body) values ('【大事なお知らせ】…', '…');
create table if not exists public.rein_push_broadcasts (
  id bigserial primary key,
  title text not null,
  body text,
  url text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'cancelled')),
  sent_count integer,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.rein_push_subscriptions enable row level security;
alter table public.rein_push_prefs enable row level security;
alter table public.rein_push_sent enable row level security;
alter table public.rein_push_watches enable row level security;
alter table public.rein_push_broadcasts enable row level security;
revoke all on public.rein_push_subscriptions, public.rein_push_prefs, public.rein_push_sent, public.rein_push_watches, public.rein_push_broadcasts from public, anon, authenticated;
grant select, insert, update, delete on public.rein_push_subscriptions, public.rein_push_prefs, public.rein_push_sent, public.rein_push_watches, public.rein_push_broadcasts to service_role;
grant usage, select on sequence public.rein_push_broadcasts_id_seq to service_role;
