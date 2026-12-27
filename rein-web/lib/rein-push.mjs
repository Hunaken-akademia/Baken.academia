// REIN のプッシュ通知（2026-12-12、WAKE の lib/wake-push.js の競馬版）。ここは「何を・だれに送るか」を決める所だけ。
// データの読み込みと送信は lib/rein-push-server.ts、端末側は lib/push-client.ts と public/sw.js。
// 送るもの（種類ごとに会員がオン・オフ、rein_push_prefs.prefs）：
//   picks    … 「これからの狙い目レース」の札（pickKinds で選んだ種類だけ）を、発走 lead 分前に。札は送る時点の最新オッズで判定する
//              （2026-12-12 会員の要望：直前で分類が変わるので、発走5〜10分前に設定した狙い目を知らせてほしい）
//   watch    … レース画面の「🔔 発走前に通知」を押したレース（表 rein_push_watches）を、発走 lead 分前に
//   chat     … 運営チャットに運営から返信が来たとき
//   important… 大事なお知らせ（表 rein_push_broadcasts に1行入れると全員へ）
// 夜22:00〜翌7:00 は誰にも送らない（画面にもそう書く）。
// 同じ通知を二度送らないよう、送る前に rein_push_sent に (user_id, kind, key) を入れ、入った分だけ送る。

// graded＝重賞（中央）、teppan＝鉄板（地方）、danger＝危険人気馬（2026-12-13 会員のリクエスト「買わなくていい人気馬」）、solid/middle/rough＝固め・中穴・荒れそう、value＝妙味馬、fav＝お気に入りの馬・騎手。
export const PICK_KINDS = ["graded", "teppan", "danger", "outsiderMain", "outsiderRival", "solid", "middle", "rough", "value", "fav"];
export const LEAD_CHOICES = [5, 10, 15];
export const DEFAULT_PREFS = Object.freeze({ picks: true, pickKinds: Object.freeze(["graded", "teppan", "fav"]), lead: 10, watch: true, chat: true, important: true });
const KIND_LABEL = { solid: "固め", middle: "中穴", rough: "荒れそう" };

export function cleanPrefs(input = {}) {
  const p = { ...DEFAULT_PREFS, pickKinds: [...DEFAULT_PREFS.pickKinds] };
  for (const k of ["picks", "watch", "chat", "important"]) if (typeof input?.[k] === "boolean") p[k] = input[k];
  if (LEAD_CHOICES.includes(Number(input?.lead))) p.lead = Number(input.lead);
  if (Array.isArray(input?.pickKinds)) p.pickKinds = PICK_KINDS.filter(k => input.pickKinds.includes(k));
  return p;
}

export function cleanSubscription(sub) {
  const endpoint = String(sub?.endpoint || "");
  const p256dh = String(sub?.keys?.p256dh || ""), auth = String(sub?.keys?.auth || "");
  if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint)) return null;
  if (!/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

export const validRaceId = value => typeof value === "string" && /^\d{10}(?:\d{2})?$/.test(value);
export const leagueOfRace = raceId => raceId.length === 12 ? "nar" : "jra";

export function jstParts(now = new Date()) {
  const d = new Date(now.getTime() + 9 * 3600000);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
export function isQuietTime(now = new Date()) { const h = jstParts(now).hour; return h >= 22 || h < 7; }

// lead 分前の通知を出してよいか。毎分動く前提で「発走まで lead 分以内、かつ2分以上」。初回に間に合わなかった分も発走2分前までは出す。
export function dueForLead(startsAt, lead, now = new Date()) {
  if (typeof startsAt !== "number" || !Number.isFinite(startsAt)) return false;
  const left = (startsAt - now.getTime()) / 60000;
  return left <= lead && left >= 2;
}

const canSee = (user, league) => user.plan === "all" || user.plan === league;
const startText = (row, now) => `発走 ${row.start || "まもなく"}（あと${Math.max(1, Math.round((row.startsAt - now.getTime()) / 60000))}分）`;

// 1レースに付いた札のうち、この人が選んだ種類だけを文字にする。
export function pickTexts(row, kinds, favorites = []) {
  const out = [];
  if (row.graded && kinds.includes("graded")) out.push("🏆重賞");
  if (row.teppan && kinds.includes("teppan")) out.push("◎鉄板");
  if (row.danger?.length && kinds.includes("danger")) {
    const label = (h) => `${h.number}番${h.name}${h.popularity > 0 ? `（${h.popularity}番人気）` : ""}`;
    const strong = row.danger.filter(h => h.level !== "weak"), weak = row.danger.filter(h => h.level === "weak");
    if (strong.length) out.push(`⚠危険人気馬：${strong.map(label).join("、")}`);
    // 中央は弱めの印（同じオッズの人気馬より少し来ない程度）。強い言い方にしない。
    if (weak.length) out.push(`△人気ほどは来ない傾向（弱め）：${weak.map(label).join("、")}`);
  }
  // 人気薄の本命・対抗（2026-12-25 会員のリクエスト）。レース画面「まとめ」の赤い札と同じ。
  const outsiders = (row.outsiders ?? []).filter(o => kinds.includes(o.role === "本命" ? "outsiderMain" : "outsiderRival"));
  if (outsiders.length) out.push(`🔴${outsiders.map(o => `人気薄の${o.role}：${o.number}番${o.name}（${o.popularity}番人気）`).join("、")}`);
  if (row.kind && kinds.includes(row.kind)) out.push(KIND_LABEL[row.kind]);
  if ((row.value ?? 0) > 0 && kinds.includes("value")) out.push(`妙味馬${row.value}頭`);
  if (favorites.length && kinds.includes("fav")) out.push(`⭐お気に入り：${favorites.slice(0, 3).map(i => `${i.number}番${i.horse}${i.reasons?.includes("jockey") && i.jockey ? `（${i.jockey}）` : ""}`).join("、")}${favorites.length > 3 ? ` ほか${favorites.length - 3}頭` : ""}`);
  return out;
}

// 発走前の通知（狙い目レース・選んだレース）を、会員ごとに組み立てる。同じレースは1通にまとめる。
// users: [{userId, plan, prefs}]、rows: その日の一覧（FinderRow：league 付き）、
// favorites: Map<userId, Map<raceId, items>>、watches: Map<userId, Set<raceId>>。
export function planRaceNotices({ users, rows, favorites = new Map(), watches = new Map(), now = new Date() }) {
  const out = [];
  for (const u of users) {
    const p = u.prefs, favs = favorites.get(u.userId), watched = watches.get(u.userId);
    for (const row of rows) {
      if (!canSee(u, row.league) || !dueForLead(row.startsAt, p.lead, now)) continue;
      const texts = p.picks ? pickTexts(row, p.pickKinds, favs?.get(row.raceId) ?? []) : [];
      const chosen = p.watch && watched?.has(row.raceId);
      if (!texts.length && !chosen) continue;
      const name = `${row.venue} ${row.number}R`;
      out.push({ userId: u.userId, kind: "race", key: row.raceId, payload: {
        title: `${texts.length ? "🎯" : "🔔"} ${name} まもなく発走`,
        body: [startText(row, now), ...(chosen ? ["🔔選んだレース"] : []), ...texts].join("｜"),
        url: `/${row.league}?race=${row.raceId}`, tag: `race-${row.raceId}` } });
    }
  }
  return out;
}

// 運営チャットの返信（運営 → 会員）。messages：直近の運営の発言（新しい順）、read：Map<email, user_read_id>。
export function planChatNotices({ users, messages, read }) {
  const byEmail = new Map(users.filter(u => u.prefs.chat).map(u => [u.email, u]));
  const latest = new Map();
  for (const m of messages) { const e = String(m.email || "").toLowerCase(); if (byEmail.has(e) && !latest.has(e)) latest.set(e, m); }
  return [...latest].filter(([e, m]) => (read.get(e) || 0) < Number(m.id)).map(([e, m]) => ({ userId: byEmail.get(e).userId, kind: "chat", key: String(m.id),
    payload: { title: "💬 運営から返信が来ました", body: "タップして運営チャットを開く", url: "/?push=chat", tag: "chat" } }));
}

export function planBroadcastNotices({ users, row }) {
  if (!row) return [];
  const url = typeof row.url === "string" && /^\/[^/\\]/.test(row.url) ? row.url : "/";
  return users.filter(u => u.prefs.important).map(u => ({ userId: u.userId, kind: "important", key: String(row.id),
    payload: { title: row.title, body: row.body || "", url, tag: `important-${row.id}` } }));
}

export function vapidDetails(env = process.env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return { subject: env.VAPID_SUBJECT || "mailto:noreply@baken-academia.com", publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
}

export async function sendToSubscription(sub, payload, { vapid, send, ttl = 900 }) {
  try {
    await send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { vapidDetails: vapid, TTL: ttl, urgency: "high", timeout: 8000 });
    return "sent";
  } catch (error) {
    // 404/410 ＝ 端末側で通知をやめた・アプリを消した。登録を消す。
    return [404, 410].includes(Number(error?.statusCode)) ? "gone" : "error";
  }
}

// notices を、その人の端末ぜんぶへ送る。remove(endpoint) は使えなくなった端末の登録を消す。
export async function deliver(notices, subsByUser, { vapid, send, remove, concurrency = 8 }) {
  const jobs = notices.flatMap(n => (subsByUser.get(n.userId) || []).map(s => ({ n, s })));
  const result = { sent: 0, gone: 0, error: 0 };
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const { n, s } = jobs[i++];
      const r = await sendToSubscription(s, n.payload, { vapid, send, ttl: n.kind === "race" ? 600 : 3600 });
      result[r] += 1;
      if (r === "gone") await remove(s.endpoint).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  return result;
}
