// プッシュ通知の送信（毎分）。中身は lib/rein-push-server.ts の runPushCron。
import { NextResponse, type NextRequest } from "next/server";
import { hasBearerSecret } from "@/lib/internal-auth";
import { runPushCron } from "@/lib/rein-push-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request.headers.get("authorization"), process.env.CRON_SECRET || "")) return NextResponse.json({ ok: false }, { status: 401 });
  try { return NextResponse.json({ ok: true, ...(await runPushCron()) }); }
  catch (error) { console.error("rein push cron", error); return NextResponse.json({ ok: false }, { status: 503 }); }
}
