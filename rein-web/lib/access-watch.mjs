// 会員ごとの閲覧記録（2026-12-25、WAKE の lib/access-watch.js と同じ形）。
// 会員が1日に何回・何レース分の分析（/api/analyze・/api/nar/analyze）を開いたかを数えるだけで、止めはしない。
// 毎回DBへ書かず、サーバーの中でためてからまとめて書く（サーバーが入れ替わると最後の少しは落ちる。監視用なので少なめに出るぶんには問題ない）。
import { REIN_EMAIL_FROM } from "./rein-welcome-email.mjs";
import { adminRecipients } from "./support-chat-email.mjs";

export const FLUSH_HITS = 25;
export const FLUSH_MS = 30 * 1000;
const MAX_ACCOUNTS = 2000;

export function jstDay(now = Date.now()) {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

// 数える対象：レースの分析そのもの。raceId が無い・形が違うものは数えない。
export function analyzedRace(pathname, searchParams) {
  const league = pathname === "/api/analyze" ? "jra" : pathname === "/api/nar/analyze" ? "nar" : "";
  if (!league) return null;
  const raceId = String(searchParams?.get?.("raceId") || "");
  if (!/^\d{10,16}$/.test(raceId)) return null;
  return `${league}:${raceId}`;
}

// 1つのサーバーの中のため置き。write は rein_access_bump を呼ぶ関数（テストでは差し替える）。
/** @param {{ now?: () => number, write?: (body: any) => Promise<unknown> }} [options] */
export function createAccessWatch({ now = Date.now, write } = {}) {
  const pending = new Map(); // `${day}|${email}` -> { day, email, hits, races:Set, seen:Set, since }
  async function flush(entry) {
    const hits = entry.hits, races = [...entry.races];
    if (!hits && !races.length) return;
    entry.hits = 0; entry.races = new Set(); entry.since = now();
    try { await write({ p_date: entry.day, p_email: entry.email, p_hits: hits, p_races: races }); }
    catch { /* 記録が書けなくても分析は止めない */ }
  }
  // 戻り値は「書き込みの約束」か null。呼ぶ側は waitUntil に渡すだけでよい。
  function note({ email, raceKey }) {
    const mail = String(email || "").trim().toLowerCase();
    if (!mail || !write) return null;
    const day = jstDay(now());
    const id = `${day}|${mail}`;
    let entry = pending.get(id);
    if (!entry) {
      if (pending.size >= MAX_ACCOUNTS) for (const [key, value] of pending) if (value.day !== day) pending.delete(key);
      if (pending.size >= MAX_ACCOUNTS) return null;
      entry = { day, email: mail, hits: 0, races: new Set(), seen: new Set(), since: now() };
      pending.set(id, entry);
    }
    entry.hits += 1;
    const key = String(raceKey || "").slice(0, 40);
    if (key && !entry.seen.has(key) && entry.seen.size < 2000) { entry.seen.add(key); entry.races.add(key); }
    // 初めてのレースはすぐ書く（レース数は落としたくない）。回数はためてから。
    if (entry.races.size || entry.hits >= FLUSH_HITS || now() - entry.since >= FLUSH_MS) return flush(entry);
    return null;
  }
  return { note, pendingSize: () => pending.size };
}

export function serviceRpc(url, key) {
  return async (name, body, timeout = 4000) => {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(timeout),
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${name} ${response.status}`);
    return text ? JSON.parse(text) : null;
  };
}

// ---- 毎日の見張り（/api/cron/rein-access-watch から） ----
export const WATCH_MIN_HITS = 600;    // これ未満は多くても知らせない
export const WATCH_MEDIAN_TIMES = 8;  // その日のふつうの人（真ん中の人）の何倍から知らせるか
export const WATCH_KEEP_DAYS = 35;

export function median(values) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return 0;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

// rows: [{email,hits,races}] / sessions: [{email,kind,logins,places}] / skip: 見張りから外すアドレス（運営）
export function findSuspicious({ rows = [], sessions = [], skip = [] } = {}) {
  const out = new Set(skip.map((mail) => String(mail || "").toLowerCase()));
  const members = rows.filter((row) => row?.email && !out.has(String(row.email).toLowerCase()));
  const hitsMid = median(members.map((row) => Number(row.hits)));
  const racesMid = median(members.map((row) => Number(row.races)));
  const heavy = members.filter((row) => Number(row.hits) >= WATCH_MIN_HITS && Number(row.hits) >= hitsMid * WATCH_MEDIAN_TIMES)
    .map((row) => ({ email: row.email, hits: Number(row.hits), races: Number(row.races) }));
  const automated = sessions.filter((row) => row?.email && !out.has(String(row.email).toLowerCase()))
    .map((row) => ({ email: row.email, kind: row.kind, logins: Number(row.logins), places: Number(row.places) }));
  return { members: members.length, hitsMid, racesMid, heavy, automated };
}

const KIND_LABEL = { auto_browser: "自動で動くブラウザ", script: "プログラム", ai_app: "AIアプリの中のブラウザ" };
export function watchEmail(day, found, to) {
  const lines = [`${day} の REIN で、ふだんと違う動きがありました。止めてはいません。お知らせだけです。`, ""];
  if (found.heavy.length) {
    lines.push(`■ レース分析を開いた回数がとても多い（この日のふつうの人は ${Math.round(found.hitsMid)} 回・${Math.round(found.racesMid)} レース）`);
    for (const row of found.heavy.slice(0, 20)) lines.push(`・${row.email}：${row.hits} 回、${row.races} レース`);
    lines.push("");
  }
  if (found.automated.length) {
    lines.push("■ 人の手ではないログイン（この24時間）");
    for (const row of found.automated.slice(0, 20)) lines.push(`・${row.email}：${KIND_LABEL[row.kind] || row.kind} で ${row.logins} 回（接続元 ${row.places} か所）`);
    lines.push("");
  }
  lines.push("AIアプリの中のブラウザは、会員がAIに画面を見せて相談しているだけのこともあります。回数が多いときだけ気にしてください。");
  return {
    from: REIN_EMAIL_FROM, to,
    subject: `【REIN 見張り】${day} ふだんと違う動き（回数 ${found.heavy.length} 件・自動ログイン ${found.automated.length} 件）`,
    text: lines.join("\n"),
  };
}

/** @param {{ now?: number, call: (name: string, body: any) => Promise<any>, fetchImpl?: typeof fetch, env?: Record<string, string | undefined> }} options */
export async function runAccessWatch({ now = Date.now(), call, fetchImpl = globalThis.fetch, env = process.env }) {
  const day = jstDay(now);
  const admins = adminRecipients(env.REIN_ADMIN_EMAILS);
  const [rows, sessions] = await Promise.all([
    call("rein_access_watch_day", { p_date: day }),
    call("rein_access_watch_sessions", { p_since: new Date(now - 24 * 3600 * 1000).toISOString() }),
  ]);
  const found = findSuspicious({ rows: rows || [], sessions: sessions || [], skip: admins });
  await call("rein_access_prune", { p_before: jstDay(now - WATCH_KEEP_DAYS * 24 * 3600 * 1000) }).catch(() => {});
  const summary = { day, members: found.members, hitsMid: found.hitsMid, racesMid: found.racesMid, heavy: found.heavy.length, automated: found.automated.length };
  if (!found.heavy.length && !found.automated.length) return { ...summary, mailed: false };
  if (!env.RESEND_API_KEY || !admins.length) return { ...summary, mailed: false, reason: "RESEND_API_KEY or REIN_ADMIN_EMAILS missing" };
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `rein-access-watch-${day}` },
    body: JSON.stringify(watchEmail(day, found, admins)), signal: AbortSignal.timeout(10000),
  });
  return { ...summary, mailed: response.ok };
}
