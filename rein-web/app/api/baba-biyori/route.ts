// 馬場日和のデータ。保存済みを返し、古ければ裏で取り直す（JRA・Open-Meteo へはサーバーからだけ取りに行く）。
import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { loadSnapshot } from "@/lib/baba-biyori-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  try {
    const { snapshot, refreshing } = await loadSnapshot(job => waitUntil(job));
    return NextResponse.json({ ok: true, snapshot, refreshing, now: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("baba-biyori", error);
    return NextResponse.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
