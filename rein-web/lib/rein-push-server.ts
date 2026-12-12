// REIN のプッシュ通知：データの読み込みと送信（毎分の cron /api/cron/rein-push から呼ぶ）。何を送るかの決まりは lib/rein-push.mjs。
import { sendNotification } from "web-push";
import { SUPABASE_URL } from "./supabase/config";
import { dateJst, serverData } from "./server-snapshots";
import { getRaceFinder } from "./race-finder-server";
import { venueOfRace } from "./odds-trend-board";
import { favoriteMatches, type EntryRace, type FavoriteMatch, type League } from "./favorites";
import { hasActiveReinAccess, type ReinEntitlement, type ReinPlan } from "./rein-access";
import type { FinderRow } from "./race-finder";
import { cleanPrefs, deliver, isQuietTime, jstParts, planBroadcastNotices, planChatNotices, planRaceNotices, vapidDetails } from "./rein-push.mjs";

type Prefs = ReturnType<typeof cleanPrefs>;
type Sub = { endpoint: string; user_id: string; email: string; p256dh: string; auth: string };
export type PushUser = { userId: string; email: string; plan: ReinPlan; prefs: Prefs };
type Notice = { userId: string; kind: string; key: string; payload: Record<string, string> };
type PushRow = FinderRow & { league: League };

export function serviceKey() { return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""; }

// service_role で REST を呼ぶ（rein_push_* は画面から直接は読めない）。
export async function pushRest<T = unknown>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const key = serviceKey();
  if (!key) throw new Error("service key missing");
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.prefer ? { Prefer: init.prefer } : {}) },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 200));
  return (text ? JSON.parse(text) : null) as T;
}
export const pushQuery = <T = unknown>(table: string, params: Record<string, string>) => pushRest<T>(`${table}?${new URLSearchParams(params)}`);
const chunks = <T,>(list: T[], size = 150) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const removeSubscription = (endpoint: string) => pushRest(`rein_push_subscriptions?${new URLSearchParams({ endpoint: `eq.${endpoint}` })}`, { method: "DELETE" });

// 通知をオンにした端末のうち、いま利用権がある会員の分だけ。
export async function loadAudience() {
  const subs = await pushQuery<Sub[]>("rein_push_subscriptions", { select: "endpoint,user_id,email,p256dh,auth", limit: "5000" });
  const subsByUser = new Map<string, Sub[]>();
  for (const s of subs) subsByUser.set(s.user_id, [...(subsByUser.get(s.user_id) ?? []), s]);
  const users: PushUser[] = [];
  for (const ids of chunks([...subsByUser.keys()])) {
    const list = `in.(${ids.join(",")})`;
    const [members, prefs] = await Promise.all([
      pushQuery<Array<ReinEntitlement & { auth_user_id: string }>>("rein_memberships", { select: "auth_user_id,plan,status,access_starts_at,access_ends_at", auth_user_id: list }),
      pushQuery<Array<{ user_id: string; prefs: unknown }>>("rein_push_prefs", { select: "user_id,prefs", user_id: list }),
    ]);
    const saved = new Map(prefs.map(row => [row.user_id, row.prefs]));
    for (const m of members) {
      if (!hasActiveReinAccess(m)) continue;
      users.push({ userId: m.auth_user_id, email: String(subsByUser.get(m.auth_user_id)?.[0]?.email ?? "").toLowerCase(), plan: m.plan, prefs: cleanPrefs(saved.get(m.auth_user_id) as object) });
    }
  }
  return { users, subsByUser };
}

// まだ送っていない分だけ返す（入れられた行＝初めての通知）。
async function claimNotices(notices: Notice[]) {
  if (!notices.length) return [];
  const rows = await pushRest<Array<{ user_id: string; kind: string; key: string }>>("rein_push_sent?on_conflict=user_id,kind,key", {
    body: notices.map(n => ({ user_id: n.userId, kind: n.kind, key: n.key })), prefer: "resolution=ignore-duplicates,return=representation" });
  const fresh = new Set((rows ?? []).map(r => `${r.user_id}|${r.kind}|${r.key}`));
  return notices.filter(n => fresh.has(`${n.userId}|${n.kind}|${n.key}`));
}

// 発走が近いレースがあるときだけ、お気に入り・選んだレースを読んで組み立てる。
async function raceNotices(users: PushUser[], now: Date): Promise<Notice[]> {
  const date = dateJst(0, now.getTime()), soon = now.getTime() + 16 * 60_000;
  const leagues = (["jra", "nar"] as League[]).filter(league => users.some(u => u.plan === "all" || u.plan === league));
  const days = await Promise.all(leagues.map(async league => {
    const finder = await getRaceFinder(league).catch(() => null);
    const entries = users.some(u => u.prefs.picks && u.prefs.pickKinds.includes("fav")) ? (await serverData<{ races: EntryRace[] }>("entries", { league, date }).catch(() => ({ races: [] }))).races : [];
    return { league, rows: (finder?.date === date ? finder.rows : []).map(row => ({ ...row, league }) as PushRow), entries };
  }));
  const near = (startsAt: number | null) => startsAt !== null && startsAt > now.getTime() && startsAt <= soon;
  const rows = new Map<string, PushRow>(days.flatMap(d => d.rows).filter(row => near(row.startsAt)).map(row => [row.raceId, row]));
  // オッズがまだ保存されていないレースも、出馬表の発走時刻でお気に入りは知らせる。
  const startOf = (start: string) => /^\d{1,2}:\d{2}$/.test(start) ? Date.parse(`${date}T${start.padStart(5, "0")}:00+09:00`) : NaN;
  const nearEntries = days.map(d => ({ league: d.league, races: d.entries.filter(race => rows.has(race.raceId) || near(startOf(race.start))) }));
  if (!rows.size && !nearEntries.some(d => d.races.length)) return [];

  const ids = users.map(u => u.userId), favorites = new Map<string, Map<string, FavoriteMatch["items"]>>(), watches = new Map<string, Set<string>>();
  const favUsers = users.filter(u => u.prefs.picks && u.prefs.pickKinds.includes("fav")).map(u => u.userId);
  if (favUsers.length && nearEntries.some(d => d.races.length)) {
    const jockeys = new Map<string, string[]>(), horses = new Map<string, string[]>();
    for (const part of chunks(favUsers)) {
      const list = `in.(${part.join(",")})`;
      const [j, h] = await Promise.all([
        pushQuery<Array<{ user_id: string; jockey_key: string }>>("rein_favorite_jockeys", { select: "user_id,jockey_key", user_id: list, limit: "20000" }),
        pushQuery<Array<{ user_id: string; horse_id: string }>>("rein_horse_notes", { select: "user_id,horse_id", user_id: list, "note_data->>watched": "eq.true", limit: "20000" }),
      ]);
      for (const r of j) jockeys.set(r.user_id, [...(jockeys.get(r.user_id) ?? []), r.jockey_key]);
      for (const r of h) horses.set(r.user_id, [...(horses.get(r.user_id) ?? []), r.horse_id]);
    }
    for (const id of favUsers) {
      const byRace = new Map<string, FavoriteMatch["items"]>();
      for (const d of nearEntries) for (const match of favoriteMatches(d.league, d.races, horses.get(id) ?? [], jockeys.get(id) ?? [])) {
        byRace.set(match.raceId, match.items);
        if (!rows.has(match.raceId)) rows.set(match.raceId, { raceId: match.raceId, league: d.league, venue: venueOfRace(match.raceId, d.league) ?? "", number: Number(match.raceId.slice(-2)), start: match.start, startsAt: startOf(match.start), title: match.title, course: "", kind: null, effective: null, field: 0, favorite: null, oddsAt: null, result: null, verified: false });
      }
      if (byRace.size) favorites.set(id, byRace);
    }
  }
  for (const part of chunks(ids)) {
    const rowsWatched = await pushQuery<Array<{ user_id: string; race_id: string }>>("rein_push_watches", { select: "user_id,race_id", race_date: `eq.${date}`, user_id: `in.(${part.join(",")})`, limit: "5000" });
    for (const r of rowsWatched) watches.set(r.user_id, (watches.get(r.user_id) ?? new Set<string>()).add(r.race_id));
  }
  return planRaceNotices({ users, rows: [...rows.values()], favorites, watches, now }) as Notice[];
}

async function chatNotices(users: PushUser[], now: Date): Promise<Notice[]> {
  if (!users.some(u => u.prefs.chat)) return [];
  const messages = await pushQuery<Array<{ id: number; email: string }>>("rein_chat_messages", { select: "id,email", sender: "eq.admin", created_at: `gte.${new Date(now.getTime() - 15 * 60_000).toISOString()}`, order: "id.desc", limit: "200" });
  if (!messages.length) return [];
  const threads = await pushQuery<Array<{ email: string; user_read_id: number }>>("rein_chat_threads", { select: "email,user_read_id", email: `in.(${[...new Set(messages.map(m => `"${m.email}"`))].join(",")})` });
  return planChatNotices({ users, messages, read: new Map(threads.map(t => [t.email.toLowerCase(), Number(t.user_read_id || 0)])) }) as Notice[];
}

export async function runPushCron(now = new Date()) {
  const vapid = vapidDetails();
  if (!vapid) return { status: "no-vapid" };
  if (isQuietTime(now)) return { status: "quiet" };
  const { users, subsByUser } = await loadAudience();
  if (!users.length) return { status: "no-subscribers" };
  const { hour } = jstParts(now);
  const notices: Notice[] = [];
  if (users.some(u => u.prefs.picks || u.prefs.watch)) notices.push(...await raceNotices(users, now).catch(error => { console.error("rein push races", error); return []; }));
  notices.push(...await chatNotices(users, now).catch(() => []));
  let broadcastId: number | null = null, broadcastCount = 0;
  if (hour >= 9 && hour < 22) {
    const [row] = await pushQuery<Array<{ id: number; title: string; body: string | null; url: string | null }>>("rein_push_broadcasts", { select: "id,title,body,url", status: "eq.pending", order: "id.asc", limit: "1" }).catch(() => []);
    if (row) { const list = planBroadcastNotices({ users, row }) as Notice[]; notices.push(...list); broadcastId = row.id; broadcastCount = list.length; }
  }
  const fresh = await claimNotices(notices);
  const result = await deliver(fresh, subsByUser, { vapid, send: sendNotification, remove: removeSubscription });
  if (broadcastId !== null) await pushRest(`rein_push_broadcasts?${new URLSearchParams({ id: `eq.${broadcastId}` })}`, { method: "PATCH", body: { status: "sent", sent_at: new Date().toISOString(), sent_count: broadcastCount } }).catch(() => {});
  // 送った記録は3日でじゅうぶん（1時間に1回だけ掃除）。
  if (jstParts(now).minute === 30) await pushRest(`rein_push_sent?${new URLSearchParams({ sent_at: `lt.${new Date(now.getTime() - 3 * 86_400_000).toISOString()}` })}`, { method: "DELETE" }).catch(() => {});
  if (jstParts(now).minute === 30) await pushRest(`rein_push_watches?${new URLSearchParams({ race_date: `lt.${dateJst(-2, now.getTime())}` })}`, { method: "DELETE" }).catch(() => {});
  return { status: "ok", planned: notices.length, fresh: fresh.length, ...result };
}
