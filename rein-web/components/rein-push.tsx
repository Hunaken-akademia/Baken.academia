"use client";
// 「📳 通知の設定」とレース画面の「🔔 発走前に通知」（2026-12-12、WAKE のプッシュ通知の競馬版）。
// この端末で受け取るか（端末ごと）と、種類ごとのオン・オフ（アカウントごと）。☰メニューから開く（PUSH_SETTINGS_OPEN_EVENT）。
import { useCallback, useEffect, useRef, useState } from "react";
import { PUSH_OPEN_EVENT, PUSH_SETTINGS_OPEN_EVENT, currentEndpoint, disablePush, enablePush, permissionState, pushApi, pushSupport, raceFromUrl, type PushSupport } from "@/lib/push-client";

type Prefs = { picks: boolean; pickKinds: string[]; lead: number; watch: boolean; chat: boolean; important: boolean };
type Info = { publicKey: string | null; prefs: Prefs; subscribed: boolean; plan: "jra" | "nar" | "all" };

const PICK_CHOICES: Array<{ key: string; label: string; note: string; only?: "jra" | "nar" }> = [
  { key: "graded", label: "🏆 重賞", note: "中央", only: "jra" },
  { key: "teppan", label: "◎ 鉄板", note: "地方", only: "nar" },
  { key: "danger", label: "⚠ 危険人気馬（過信禁物の1〜3番人気）", note: "地方は⚠（4レースに1回ほど）、中央は弱めの△（5レースに1回ほど）" },
  { key: "outsiderMain", label: "🔴 人気薄の本命", note: "REINの本命が4番人気以下・7レースに1回ほど" },
  { key: "outsiderRival", label: "🔴 人気薄の対抗", note: "REINの対抗が4番人気以下・3レースに1回ほど" },
  { key: "solid", label: "固め", note: "多め" },
  { key: "middle", label: "中穴", note: "多め" },
  { key: "rough", label: "荒れそう", note: "多め" },
  { key: "value", label: "妙味馬がいる", note: "多め" },
  { key: "fav", label: "⭐ お気に入りの馬・騎手", note: "出走するレース" },
];
const TYPES: Array<{ key: "picks" | "watch" | "chat" | "important"; icon: string; label: string; note: string }> = [
  { key: "picks", icon: "🎯", label: "狙い目レース", note: "" },
  { key: "watch", icon: "🔔", label: "選んだレース", note: "レース画面の「🔔 発走前に通知」を押したレースだけ" },
  { key: "chat", icon: "💬", label: "運営チャットの返信", note: "運営から返信が来たらすぐ" },
  { key: "important", icon: "📢", label: "大事なお知らせ", note: "月に数回だけ" },
];

function Switch({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
    className={`relative h-7 w-12 flex-none rounded-full transition-colors disabled:opacity-50 ${on ? "bg-emerald-500" : "bg-slate-600"}`}>
    <span className={`absolute top-[3px] size-[22px] rounded-full bg-white transition-[left] ${on ? "left-[23px]" : "left-[3px]"}`} />
  </button>;
}

function LeadSelect({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (lead: number) => void }) {
  return <select aria-label="発走の何分前に知らせるか" value={value} disabled={disabled} onChange={event => onChange(Number(event.target.value))}
    className="rounded-lg border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-[13px] font-bold text-cyan-200">
    <option value={5}>5分前</option><option value={10}>10分前</option><option value={15}>15分前</option>
  </select>;
}

// 「こんな通知がほしい」の募集。送ると運営チャットに届く。
function IdeaBox() {
  const [text, setText] = useState(""), [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const send = async () => {
    setState("busy");
    try { await pushApi("POST", { action: "idea", text }); setText(""); setState("done"); } catch { setState("error"); }
  };
  const blocked = state === "busy" || text.trim().length < 3;
  return <div data-testid="push-idea" className="mt-4 rounded-xl border border-dashed border-slate-600 bg-black/20 p-3">
    <p className="text-sm font-bold">💡 こんな通知がほしい！を募集中</p>
    <p className="mb-2 mt-0.5 text-xs leading-5 text-slate-400">「こういう時に知らせてほしい」を気軽に書いてください。運営チャットに届きます。</p>
    <textarea value={text} rows={2} maxLength={400} placeholder="例：1番人気が危ないレース／買ったレースの結果が出たら" onChange={event => { setText(event.target.value.slice(0, 400)); if (state !== "busy") setState("idle"); }}
      className="w-full rounded-lg border border-slate-600 bg-paper px-2 py-1.5 text-sm text-slate-100" />
    <div className="mt-1.5 flex items-center gap-3">
      <button type="button" onClick={send} disabled={blocked} className="rounded-full bg-cyan-300 px-4 py-1.5 text-[13px] font-bold text-paper disabled:opacity-50">送る</button>
      {state === "done" && <span className="text-xs text-emerald-300">ありがとうございます！運営に届きました。</span>}
      {state === "error" && <span className="text-xs text-rose-300">送れませんでした。もう一度お試しください。</span>}
    </div>
  </div>;
}

export function ReinPushSettings() {
  const [open, setOpen] = useState(false), [info, setInfo] = useState<Info | null>(null), [endpoint, setEndpoint] = useState("");
  const [support, setSupport] = useState<PushSupport>("ok"), [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  // 通知を押して、開いたままの REIN に戻ってきたとき。同じ画面のレースならその場で開き、ちがう画面なら移動する。
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "rein-push-open" || typeof event.data.url !== "string") return;
      const target = new URL(event.data.url, window.location.origin);
      if (target.origin !== window.location.origin) return;
      const area = target.pathname === "/nar" ? "nar" : "jra", raceId = target.pathname === window.location.pathname ? raceFromUrl(target.href, area) : null;
      if (raceId) window.dispatchEvent(new CustomEvent(PUSH_OPEN_EVENT, { detail: raceId }));
      else window.location.assign(target.href);
    };
    navigator.serviceWorker?.addEventListener?.("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener?.("message", onMessage);
  }, []);

  const load = useCallback(async () => {
    setErr("");
    try {
      const kind = pushSupport(), ep = kind === "ok" ? await currentEndpoint() : "";
      setSupport(kind);
      const data = await pushApi<Info>("GET", undefined, ep ? { endpoint: ep } : undefined);
      setEndpoint(data.subscribed ? ep : "");
      setInfo(data);
    } catch (error) { setErr(error instanceof Error ? error.message : "読み込めませんでした。"); }
  }, []);

  useEffect(() => {
    const onOpen = () => { setMsg(""); setErr(""); setOpen(true); };
    window.addEventListener(PUSH_SETTINGS_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(PUSH_SETTINGS_OPEN_EVENT, onOpen);
  }, []);
  useEffect(() => { if (open) void load(); }, [open, load]);
  useEffect(() => {
    const el = dialog.current; if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setErr(""); setMsg("");
    try { await fn(); } catch (error) { setErr(error instanceof Error ? error.message : "うまくいきませんでした。"); } finally { setBusy(false); }
  };
  const toggleDevice = () => run(async () => {
    if (endpoint) { await disablePush(); setEndpoint(""); setMsg("このスマホの通知をオフにしました。"); return; }
    const ep = await enablePush(info?.publicKey);
    setEndpoint(ep);
    await pushApi("POST", { action: "test", endpoint: ep }).catch(() => {});
    setMsg("オンにしました。お試しの通知を1通送りました。");
  });
  const savePrefs = (patch: Partial<Prefs>) => run(async () => {
    if (!info) return;
    const prefs = { ...info.prefs, ...patch };
    setInfo({ ...info, prefs });
    const data = await pushApi<{ prefs: Prefs }>("POST", { action: "prefs", prefs });
    setInfo(current => current ? { ...current, prefs: data.prefs } : current);
  });
  const test = () => run(async () => { await pushApi("POST", { action: "test", endpoint }); setMsg("お試しの通知を送りました。届かないときは、スマホの設定で REIN の通知が許可されているか確かめてください。"); });

  const prefs = info?.prefs, blocked = open && permissionState() === "denied" && !endpoint;
  const choices = PICK_CHOICES.filter(choice => !choice.only || info?.plan === "all" || info?.plan === choice.only);
  const chosen = choices.filter(choice => prefs?.pickKinds.includes(choice.key));
  const toggleKind = (key: string) => prefs && savePrefs({ pickKinds: prefs.pickKinds.includes(key) ? prefs.pickKinds.filter(k => k !== key) : [...prefs.pickKinds, key] });
  const box = "mb-3 rounded-xl bg-white/5 p-3 text-[13px] leading-6 text-slate-200";

  return <dialog ref={dialog} data-testid="push-settings" data-no-swipe aria-labelledby="rein-push-title" onCancel={event => { event.preventDefault(); setOpen(false); }} onClick={event => { if (event.target === dialog.current) setOpen(false); }}
    className="m-auto max-h-[90dvh] w-[min(480px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-2xl border border-slate-700 bg-panel p-0 text-white backdrop:bg-black/75">
    {open && <>
      <div className="p-4 text-sm leading-7">
        <h2 id="rein-push-title" className="text-lg font-bold">📳 通知の設定</h2>
        <p className="mb-3 text-xs leading-5 text-slate-400">REIN を開いていなくても、スマホに通知が届きます。受け取りたいものだけオンにできて、いつでも変えられます。</p>
        {support === "ios-home" && <div data-testid="push-ios-home" className={box}>
          <b>iPhone は、ホーム画面に追加した REIN で受け取れます</b>
          <p className="mt-1 text-slate-300">Apple の決まりで、Safari で開いたままでは通知が届きません（iOS 16.4 以降）。</p>
          <ol className="mt-1 list-decimal pl-5 text-slate-300">
            <li>Safari の下にある共有ボタン（□に↑）を押す</li>
            <li>「ホーム画面に追加」を選ぶ</li>
            <li>ホーム画面にできた REIN のアイコンから開いて、ログインする</li>
            <li>☰メニューの「通知の設定」でオンにする</li>
          </ol>
        </div>}
        {support === "inapp" && <p className={box}>LINE などのアプリの中では通知を受け取れません。Safari（iPhone）か Chrome（Android）で REIN を開いてください。</p>}
        {support === "unsupported" && <p className={box}>このブラウザは通知に対応していません。iPhone はホーム画面に追加した REIN、Android は Chrome でお使いください。</p>}
        {support === "ok" && <div className="mb-1.5 flex items-center justify-between gap-3 rounded-xl bg-cyan-300 p-3 font-bold text-paper">
          <span>このスマホで通知を受け取る</span>
          <Switch on={Boolean(endpoint)} disabled={busy || !info} onClick={toggleDevice} label="このスマホで通知を受け取る" />
        </div>}
        {support === "ok" && blocked && <p className="my-1 text-xs leading-5 text-rose-300">通知がブロックされています。スマホの設定（Android は Chrome のサイトの設定）で REIN の通知を「許可」にしてから、もう一度オンにしてください。</p>}
        {support === "ok" && endpoint && <button type="button" onClick={test} disabled={busy} className="py-0.5 text-xs text-cyan-300 underline">お試しの通知を送る</button>}
        {msg && <p data-testid="push-msg" className="my-1.5 text-xs leading-5 text-emerald-300">{msg}</p>}
        {err && <p data-testid="push-error" className="my-1.5 text-xs leading-5 text-rose-300">{err}</p>}
        {prefs && <div className="mt-2">
          <p className="mt-2 text-xs text-slate-400">届ける通知（このアカウントの全部の端末に効きます）</p>
          {TYPES.map(type => <div key={type.key} className="flex items-start justify-between gap-3 border-b border-slate-800 py-3">
            <div className="min-w-0 flex-1">{type.icon} {type.label}
              {type.key === "picks" ? <>
                <span className="mt-0.5 block text-xs leading-5 text-slate-400">「これからの狙い目レース」の札が付いたレースを、発走の <LeadSelect value={prefs.lead} disabled={busy} onChange={lead => savePrefs({ lead })} /> に知らせます。札は直前のオッズで変わることがあるので、通知を送る時点の最新の札で判定します。</span>
                <details data-testid="push-picks" className="mt-1.5">
                  <summary className="cursor-pointer rounded-lg border border-cyan-300/60 px-2.5 py-1.5 text-[13px] font-bold text-cyan-200">通知する種類を選ぶ（{chosen.length}つ選択中）</summary>
                  <div className="mt-1.5 overflow-hidden rounded-lg border border-slate-700">
                    {choices.map((choice, index) => <label key={choice.key} className={`flex cursor-pointer items-center gap-2 px-2.5 py-2 text-[13px] ${index ? "border-t border-slate-800" : ""}`}>
                      <input type="checkbox" checked={prefs.pickKinds.includes(choice.key)} disabled={busy} onChange={() => toggleKind(choice.key)} className="size-[18px] flex-none accent-cyan-300" />
                      <span>{choice.label}</span>
                      <span className="ml-auto whitespace-nowrap text-[11px] text-slate-400">{choice.note}</span>
                    </label>)}
                  </div>
                </details>
                {chosen.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{chosen.map(choice => <span key={choice.key} className="rounded-full bg-slate-700 px-2 py-0.5 text-[11px]">{choice.label}</span>)}</div>}
              </> : <span className="mt-0.5 block text-xs leading-5 text-slate-400">{type.note}{type.key === "watch" && <>。発走の {prefs.lead}分前に1通</>}</span>}
            </div>
            <Switch on={prefs[type.key]} disabled={busy} onClick={() => savePrefs({ [type.key]: !prefs[type.key] })} label={type.label} />
          </div>)}
          <p className="mt-2.5 text-xs leading-5 text-slate-400">🌙 夜22時〜朝7時は通知を送りません。「何分前」は狙い目レースと選んだレースで共通です。同じレースに札が2つ以上付いたときは、1つの通知にまとまります。固め・中穴・荒れそうは、選ぶとほとんどのレースで届くので多めです。</p>
          <IdeaBox />
        </div>}
      </div>
      <div className="sticky bottom-0 border-t border-slate-700 bg-panel px-4 py-3">
        <button type="button" data-testid="push-close" onClick={() => setOpen(false)} className="min-h-11 w-full rounded-lg bg-cyan-300 text-sm font-bold text-paper">閉じる</button>
      </div>
    </>}
  </dialog>;
}

// レース画面の「🔔 発走前に通知」。押したレースだけ、発走の少し前にプッシュ通知。当日のこれから走るレースだけに出す。
const watchCache = new Map<string, Promise<Set<string>>>();
export function ReinPushWatch({ raceId, date }: { raceId: string; date: string }) {
  const [on, setOn] = useState(false), [busy, setBusy] = useState(false), [hint, setHint] = useState("");
  useEffect(() => {
    let alive = true;
    setHint("");
    if (!watchCache.has(date)) watchCache.set(date, pushApi<{ watches?: string[] }>("GET", undefined, { watchDate: date }).then(data => new Set(data.watches ?? [])).catch(() => { watchCache.delete(date); return new Set<string>(); }));
    void watchCache.get(date)!.then(set => { if (alive) setOn(set.has(raceId)); });
    return () => { alive = false; };
  }, [raceId, date]);
  const toggle = async () => {
    setBusy(true); setHint("");
    try {
      await pushApi("POST", { action: "watch", raceId, on: !on });
      const set = await (watchCache.get(date) ?? Promise.resolve(new Set<string>()));
      if (on) set.delete(raceId); else set.add(raceId);
      watchCache.set(date, Promise.resolve(set));
      setOn(!on);
      if (!on && !(await currentEndpoint())) setHint("この端末は通知がオフです");
    } catch (error) { setHint(error instanceof Error ? error.message : "保存できませんでした"); }
    setBusy(false);
  };
  return <div data-testid="push-watch" data-on={on ? "1" : "0"} className="mb-2 flex flex-wrap items-center gap-2">
    <button type="button" onClick={toggle} disabled={busy} aria-pressed={on}
      className={`rounded-full border px-3 py-1.5 text-xs font-bold ${on ? "border-amber-300 bg-amber-300/15 text-amber-200" : "border-slate-600 bg-white/5 text-slate-200"}`}>
      {on ? "🔔 発走前に通知（設定中）" : "🔕 発走前に通知"}
    </button>
    {hint && <span className="text-xs text-rose-300">{hint}{hint.includes("オフ") && <> → <button type="button" onClick={() => window.dispatchEvent(new Event(PUSH_SETTINGS_OPEN_EVENT))} className="text-cyan-300 underline">通知の設定</button></>}</span>}
  </div>;
}
