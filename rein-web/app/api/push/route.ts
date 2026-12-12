// プッシュ通知の受け取り設定（2026-12-12、WAKE の api/push.js と同じ形）。☰メニュー「📳 通知の設定」とレース画面の🔔から使う。
// GET  … 公開鍵・自分の設定・この端末が登録済みか（?endpoint=）／ ?watchDate=YYYY-MM-DD でその日に選んだレース
// POST action=subscribe {subscription} / unsubscribe {endpoint} / prefs {prefs} / test {endpoint} / watch {raceId,on} / idea {text}
import { randomUUID } from "node:crypto";
import { sendNotification } from "web-push";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasActiveReinAccess, type ReinEntitlement } from "@/lib/rein-access";
import { dateJst } from "@/lib/server-snapshots";
import { cleanPrefs, cleanSubscription, sendToSubscription, validRaceId, vapidDetails } from "@/lib/rein-push.mjs";
import { pushQuery, pushRest } from "@/lib/rein-push-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 15;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "private, no-store" } });
const eq = (params: Record<string, string>) => new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, `eq.${v}`])));

async function handle(request: NextRequest) {
  try {
    if (request.method === "POST" && ((request.headers.get("origin") && request.headers.get("origin") !== request.nextUrl.origin) || request.headers.get("sec-fetch-site") === "cross-site")) return json({ error: "許可されていない送信元です。" }, 403);
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user?.id || !data.user.email) return json({ error: "ログインしてください。" }, 401);
    const userId = data.user.id, email = data.user.email.trim().toLowerCase();
    const member = await supabase.from("rein_memberships").select("plan,status,access_starts_at,access_ends_at").maybeSingle();
    if (member.error || !hasActiveReinAccess(member.data as ReinEntitlement | null)) return json({ error: "REIN会員向けの機能です。" }, 403);
    const plan = (member.data as ReinEntitlement).plan, keys = vapidDetails();
    const readPrefs = async () => cleanPrefs((await pushQuery<Array<{ prefs: object }>>("rein_push_prefs", { select: "prefs", user_id: `eq.${userId}`, limit: "1" }))?.[0]?.prefs);
    const savePrefs = (prefs: unknown, prefer = "resolution=merge-duplicates") => pushRest("rein_push_prefs?on_conflict=user_id", { body: { user_id: userId, email, prefs, updated_at: new Date().toISOString() }, prefer });

    if (request.method === "GET") {
      const watchDate = request.nextUrl.searchParams.get("watchDate") ?? "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(watchDate)) {
        const rows = await pushQuery<Array<{ race_id: string }>>("rein_push_watches", { select: "race_id", user_id: `eq.${userId}`, race_date: `eq.${watchDate}`, limit: "300" });
        return json({ watches: rows.map(row => row.race_id) });
      }
      const endpoint = request.nextUrl.searchParams.get("endpoint") ?? "";
      const [prefs, mine] = await Promise.all([readPrefs(), endpoint ? pushQuery<unknown[]>("rein_push_subscriptions", { select: "endpoint", endpoint: `eq.${endpoint}`, user_id: `eq.${userId}`, limit: "1" }) : []]);
      return json({ publicKey: keys?.publicKey ?? null, prefs, subscribed: mine.length > 0, plan });
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return json({ error: "入力内容を確認してください。" }, 400);

    if (body.action === "prefs") {
      const prefs = cleanPrefs(body.prefs as object);
      await savePrefs(prefs);
      return json({ ok: true, prefs });
    }
    if (body.action === "subscribe") {
      const sub = cleanSubscription(body.subscription);
      if (!sub) return json({ error: "通知の登録情報が正しくありません。" }, 400);
      await pushRest("rein_push_subscriptions?on_conflict=endpoint", { body: { ...sub, user_id: userId, email, user_agent: (request.headers.get("user-agent") ?? "").slice(0, 300), updated_at: new Date().toISOString() }, prefer: "resolution=merge-duplicates" });
      // 初めての人は設定の行も作る（最初はおすすめの設定）。
      await savePrefs(cleanPrefs(), "resolution=ignore-duplicates");
      return json({ ok: true });
    }
    if (body.action === "unsubscribe") {
      const endpoint = String(body.endpoint ?? "");
      if (endpoint) await pushRest(`rein_push_subscriptions?${eq({ endpoint, user_id: userId })}`, { method: "DELETE" });
      return json({ ok: true });
    }
    if (body.action === "watch") {
      const raceId = String(body.raceId ?? ""), date = dateJst();
      if (!validRaceId(raceId)) return json({ error: "レースの指定が正しくありません。" }, 400);
      if (body.on) {
        await pushRest("rein_push_watches?on_conflict=user_id,race_date,race_id", { body: { user_id: userId, race_date: date, race_id: raceId }, prefer: "resolution=ignore-duplicates" });
        // 「選んだレース」がオフなら、押した時点でオンにする（押したのに来ないのを防ぐ）。
        const prefs = await readPrefs();
        if (!prefs.watch) await savePrefs({ ...prefs, watch: true });
      } else {
        await pushRest(`rein_push_watches?${eq({ user_id: userId, race_date: date, race_id: raceId })}`, { method: "DELETE" });
      }
      return json({ ok: true, on: Boolean(body.on) });
    }
    if (body.action === "idea") {
      const text = String(body.text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
      if (text.length < 3) return json({ error: "ほしい通知を書いてください。" }, 400);
      await pushRest("rpc/rein_chat_send", { body: { p_email: email, p_sender: "user", p_request_id: randomUUID(), p_body: `【通知のリクエスト】${text}`, p_image: null } });
      return json({ ok: true });
    }
    if (body.action === "test") {
      if (!keys) return json({ error: "通知の準備中です。" }, 503);
      const rows = await pushQuery<Array<{ endpoint: string; p256dh: string; auth: string }>>("rein_push_subscriptions", { select: "endpoint,p256dh,auth", endpoint: `eq.${String(body.endpoint ?? "")}`, user_id: `eq.${userId}`, limit: "1" });
      if (!rows.length) return json({ error: "この端末はまだ登録されていません。" }, 404);
      const result = await sendToSubscription(rows[0], { title: "🔔 REIN の通知が届きました", body: "この通知が見えていれば設定は完了です。", url: "/", tag: "test" }, { vapid: keys, send: sendNotification, ttl: 300 });
      if (result === "gone") await pushRest(`rein_push_subscriptions?${eq({ endpoint: rows[0].endpoint })}`, { method: "DELETE" });
      return result === "sent" ? json({ ok: true }) : json({ error: "送れませんでした。通知をもう一度オンにしてください。" }, 502);
    }
    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    console.error("rein push api", error);
    return json({ error: "保存に失敗しました。時間をおいてもう一度お試しください。" }, 503);
  }
}
export const GET = handle;
export const POST = handle;
