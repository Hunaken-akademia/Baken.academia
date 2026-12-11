import type { Metadata } from "next";
import { BabaBiyori } from "@/components/baba-biyori";

export const metadata: Metadata = {
  title: "馬場日和｜JRA全10場の天気と馬場",
  description: "JRA全10場の天気と、開催場の馬場状態・クッション値・含水率を、レースの朝の1画面で確認できます。",
};

export default async function BabaBiyoriPage({ searchParams }: { searchParams: Promise<{ venue?: string }> }) {
  const { venue } = await searchParams;
  return <BabaBiyori initialVenue={typeof venue === "string" ? venue : undefined} />;
}
