-- rein-server-data（service_role）が地方の過去分を rein_nar_runs に入れられるようにする。
-- 2026-12-06 に本番へ適用済み（import-nar-exchange-runs が permission denied で止まったため）。
grant select, insert, update on public.rein_nar_runs to service_role;
