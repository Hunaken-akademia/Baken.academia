// プッシュ通知の端末側（2026-12-12、WAKE の src/pushNotify.js と同じ流れ）。登録・解除・お試し。サーバーは app/api/push。
export const PUSH_SETTINGS_OPEN_EVENT = "rein:push-settings-open";
export const PUSH_OPEN_EVENT = "rein:push-open";
export type PushSupport = "ok" | "ios-home" | "inapp" | "unsupported";

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

// この端末で通知が使えるか。iPhone は iOS 16.4 以降でホーム画面のアイコンから開いたときだけ（Apple の決まり）。
export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (/\bLine\/|FBAN|FBAV|Instagram|Twitter/i.test(navigator.userAgent)) return "inapp";
  if (isIos() && !isStandalone()) return "ios-home";
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext ? "ok" : "unsupported";
}
export function permissionState() { try { return typeof Notification === "undefined" ? "default" : Notification.permission; } catch { return "default"; } }

function keyToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
async function registration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}
export async function currentEndpoint() {
  try { const reg = await navigator.serviceWorker.getRegistration("/"); return (await reg?.pushManager?.getSubscription())?.endpoint || ""; } catch { return ""; }
}

export async function pushApi<T = Record<string, unknown>>(method: "GET" | "POST", body?: unknown, query?: Record<string, string>): Promise<T> {
  const response = await fetch(`/api/push${query ? `?${new URLSearchParams(query)}` : ""}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "通信に失敗しました。");
  return data as T;
}

// 通知をオンにする（ボタンを押したときだけ呼ぶ。許可の確認はボタン操作の中でないと出ない端末がある）。
export async function enablePush(publicKey: string | null | undefined) {
  if (!publicKey) throw new Error("通知の準備中です。しばらくお待ちください。");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "通知がブロックされています。スマホの設定で REIN の通知を許可してください。" : "通知の許可が選ばれませんでした。");
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  await pushApi("POST", { action: "subscribe", subscription: sub.toJSON() });
  return sub.endpoint;
}
export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  await pushApi("POST", { action: "unsubscribe", endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

// 通知から開いたレース（/jra?race=… /nar?race=…）。開いたままの画面には service worker から届く。
export function raceFromUrl(url: string, area: "jra" | "nar") {
  try {
    const parsed = new URL(url, "https://x.invalid"), raceId = parsed.searchParams.get("race") ?? "";
    return parsed.pathname === `/${area}` && /^\d{10}(?:\d{2})?$/.test(raceId) && (raceId.length === 12) === (area === "nar") ? raceId : null;
  } catch { return null; }
}
