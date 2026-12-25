// 会員ごとの閲覧記録の見張り（毎日23:10 日本時間）。その日の回数が飛び抜けて多い会員と、
// 人の手ではないログインを運営（REIN_ADMIN_EMAILS）にメールで知らせる。何も無ければ送らない。止めることはしない。
import { NextResponse, type NextRequest } from "next/server";
import { hasBearerSecret } from "@/lib/internal-auth";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { runAccessWatch, serviceRpc } from "@/lib/access-watch.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request.headers.get("authorization"), process.env.CRON_SECRET || "")) return NextResponse.json({ ok: false }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "service key missing" }, { status: 503 });
  try {
    const rpc = serviceRpc(SUPABASE_URL, key);
    const result = await runAccessWatch({ call: (name: string, body: unknown) => rpc(name, body, 15000) });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("rein access watch cron", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
