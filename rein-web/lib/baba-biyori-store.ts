// 馬場日和の保存と更新。保存済みをすぐ返し、古ければ裏で取り直す。
import { readFile, writeFile } from "node:fs/promises";
import { SUPABASE_URL } from "./supabase/config";
import { collect, isStale, mergeSnapshot } from "./baba-biyori.mjs";

export type BabaSnapshot = Record<string, any>;
type Row = { payload: BabaSnapshot | null; refreshing_since: string | null };

const LOCK_MS = 90_000;
const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
// 手元での確認用（本番では使わない）：ファイルに保存する。
const devFile = () => (process.env.VERCEL_ENV === "production" ? "" : process.env.BABA_BIYORI_DEV_STORE || "");

async function rest(path: string, init: RequestInit = {}) {
  const key = serviceKey();
  if (!key) throw new Error("service key missing");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rein_baba_biyori${path}`, {
    ...init, cache: "no-store", signal: AbortSignal.timeout(8_000),
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers || {}) },
  });
  if (!response.ok) throw new Error(`baba-biyori store ${response.status}`);
  return response;
}

async function readRow(): Promise<Row> {
  const file = devFile();
  if (file) { try { return JSON.parse(await readFile(file, "utf8")); } catch { return { payload: null, refreshing_since: null }; } }
  const rows = await (await rest("?id=eq.main&select=payload,refreshing_since")).json() as Row[];
  return rows[0] || { payload: null, refreshing_since: null };
}

// 同時に何本も取りに行かないための印。取れたら true。
async function claim(now: number) {
  const file = devFile();
  if (file) {
    const row = await readRow();
    if (row.refreshing_since && now - Date.parse(row.refreshing_since) < LOCK_MS) return false;
    await writeFile(file, JSON.stringify({ ...row, refreshing_since: new Date(now).toISOString() }));
    return true;
  }
  const free = `or=(refreshing_since.is.null,refreshing_since.lt.${new Date(now - LOCK_MS).toISOString()})`;
  const rows = await (await rest(`?id=eq.main&${free}`, { method: "PATCH", headers: { prefer: "return=representation" }, body: JSON.stringify({ refreshing_since: new Date(now).toISOString() }) })).json() as unknown[];
  return rows.length > 0;
}

async function save(payload: BabaSnapshot | null) {
  const file = devFile();
  if (file) { await writeFile(file, JSON.stringify({ payload, refreshing_since: null })); return; }
  const body = payload ? { payload, refreshing_since: null, updated_at: new Date().toISOString() } : { refreshing_since: null };
  await rest("?id=eq.main", { method: "PATCH", body: JSON.stringify(body) });
}

// 取りに行って保存する。失敗した部分は前回分を残す（mergeSnapshot）。
async function refresh() {
  try {
    const outcome = await collect({ jraOrigin: process.env.BABA_BIYORI_JRA_ORIGIN || undefined, weatherBase: process.env.BABA_BIYORI_WEATHER_BASE || undefined });
    const next = mergeSnapshot((await readRow()).payload, outcome);
    await save(next);
    return next as BabaSnapshot;
  } catch (error) {
    await save(null).catch(() => {});
    throw error;
  }
}

export async function refreshNow(force = false) {
  const row = await readRow();
  if (!force && row.payload && !isStale(row.payload)) return { snapshot: row.payload, refreshed: false };
  if (!(await claim(Date.now()))) return { snapshot: row.payload, refreshed: false };
  return { snapshot: await refresh(), refreshed: true };
}

// 画面からの読み出し。保存済みがあればそれを即座に返し、25分より古ければ裏で取り直す。
export async function loadSnapshot(background: (job: Promise<unknown>) => void) {
  const row = await readRow();
  const now = Date.now();
  const running = !!row.refreshing_since && now - Date.parse(row.refreshing_since) < LOCK_MS;
  if (!row.payload) {
    // まだ一度も保存していないときだけ、取り終わるまで待つ。
    if (running || !(await claim(now))) return { snapshot: null, refreshing: true };
    return { snapshot: await refresh(), refreshing: false };
  }
  if (!isStale(row.payload, now)) return { snapshot: row.payload, refreshing: running };
  if (running) return { snapshot: row.payload, refreshing: true };
  if (await claim(now)) background(refresh().catch(error => console.error("baba-biyori refresh", error)));
  return { snapshot: row.payload, refreshing: true };
}
