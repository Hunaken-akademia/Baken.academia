// 馬場日和の定期更新（25分間隔）。開く前から新しい状態にしておく。
import { NextResponse, type NextRequest } from "next/server";
import { hasBearerSecret } from "@/lib/internal-auth";
import { refreshNow } from "@/lib/baba-biyori-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request.headers.get("authorization"), process.env.CRON_SECRET || "")) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const { snapshot, refreshed } = await refreshNow(true);
    return NextResponse.json({ ok: true, refreshed, weatherError: snapshot?.weatherError?.message || null, babaError: snapshot?.babaError?.message || null });
  } catch (error) {
    console.error("baba-biyori cron", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
