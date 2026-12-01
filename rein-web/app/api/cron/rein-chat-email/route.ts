// 運営チャットのメール通知のやり直し（5分ごと）。送れなかった通知を最大10件ずつ送る。
import { NextResponse, type NextRequest } from "next/server";
import { hasBearerSecret } from "@/lib/internal-auth";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { processChatEmail, serviceDb } from "@/lib/support-chat-email.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!hasBearerSecret(request.headers.get("authorization"), process.env.CRON_SECRET || "")) return NextResponse.json({ ok: false }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "service key missing" }, { status: 503 });
  try {
    const context = { db: serviceDb(SUPABASE_URL, key), apiKey: process.env.RESEND_API_KEY, adminEmails: process.env.REIN_ADMIN_EMAILS };
    const results: string[] = [];
    for (let i = 0; i < 10; i++) {
      const result = await processChatEmail(context);
      if (result.status === "empty") break;
      results.push(result.status);
      await new Promise(resolve => setTimeout(resolve, 600));
    }
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    console.error("rein chat email cron", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
