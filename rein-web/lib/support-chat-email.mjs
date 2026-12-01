// 運営チャットのメール通知（WAKE の lib/wake-chat-email.js と同じ流れ）。
// 送る前に相手がもう読んでいたら送らない。失敗は pending に戻し、5分ごとの cron（/api/cron/rein-chat-email）がやり直す。
import { REIN_EMAIL_FROM } from "./rein-welcome-email.mjs";

export const REIN_CHAT_URL = "https://rein-web.vercel.app/";

export function adminRecipients(value) {
  return [...new Set(String(value || "").split(/[;,\n]/).map(s => s.trim().toLowerCase()).filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
}

export function chatNotificationEmail(row, admins) {
  const toAdmin = row.recipient === "admin";
  const title = toAdmin ? "利用者から新しいメッセージが届いています" : "運営からメッセージが届いています";
  return {
    from: REIN_EMAIL_FROM, to: toAdmin ? admins : [row.recipient], subject: `【REIN】${title}`,
    text: `${title}。\nREINにログインし、画面上部の運営チャットを開いてご確認ください。\n${REIN_CHAT_URL}\n\nこのメールへの返信ではなく、REIN内の運営チャットからご返信ください。\n馬券アカデミア運営事務局`,
  };
}

// db：{ rpc(name, body), query(table, params), patch(table, params, body) }
/**
 * @param {{ db: any, apiKey?: string, adminEmails?: string, fetchImpl?: typeof fetch }} context
 * @param {number | null} [id]
 */
export async function processChatEmail({ db, apiKey, adminEmails, fetchImpl = fetch }, id = null) {
  const [row] = (await db.rpc("rein_chat_claim_email", { p_id: id })) || [];
  if (!row) return { status: "empty" };
  const save = data => db.patch("rein_chat_email_notifications", { message_id: `eq.${row.message_id}`, status: "eq.sending", attempts: `eq.${row.attempts}` }, data);
  try {
    const [message] = await db.query("rein_chat_messages", { select: "id,email,sender", id: `eq.${row.message_id}`, limit: "1" });
    if (!message) throw new Error("Message unavailable");
    const [thread] = await db.query("rein_chat_threads", { select: "user_read_id,admin_read_id", email: `eq.${message.email}`, limit: "1" });
    if (Number(message.sender === "admin" ? thread?.user_read_id : thread?.admin_read_id) >= Number(message.id)) {
      await save({ status: "skipped", error: null });
      return { status: "skipped" };
    }
    const admins = adminRecipients(adminEmails);
    if (row.recipient === "admin" && !admins.length) throw Object.assign(new Error("REIN_ADMIN_EMAILS missing"), { permanent: false });
    if (!apiKey) throw new Error("RESEND_API_KEY missing");
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `rein-chat-${row.message_id}` },
      body: JSON.stringify(chatNotificationEmail(row, admins)), signal: AbortSignal.timeout(10000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.id) {
      const error = new Error(`Email HTTP ${response.status}`);
      error.permanent = response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status);
      throw error;
    }
    await save({ status: "sent", provider_id: data.id, sent_at: new Date().toISOString(), error: null });
    return { status: "sent" };
  } catch (error) {
    await save({ status: error.permanent ? "failed" : "pending", error: String(error.message).slice(0, 200) });
    return { status: "pending" };
  }
}

export function serviceDb(url, key) {
  const call = async (path, init = {}) => {
    const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    const text = await r.text();
    if (!r.ok) throw new Error(text.slice(0, 200));
    return text ? JSON.parse(text) : null;
  };
  return {
    rpc: (name, body) => call(`rpc/${name}`, { method: "POST", body: JSON.stringify(body) }),
    query: (table, params) => call(`${table}?${new URLSearchParams(params)}`),
    patch: (table, params, body) => call(`${table}?${new URLSearchParams(params)}`, { method: "PATCH", body: JSON.stringify(body), headers: { Prefer: "return=minimal" } }),
  };
}
