// Yahoo 出馬表（detail=1）の過去走テーブルを、出馬表の並び（馬番順）のまま1頭1行で返す。
export function pastPerformanceRows(html: string) {
  const table =
    html.match(
      /<table[^>]*id=["']denma_past["'][^>]*>([\s\S]*?)<\/table>/i,
    )?.[1] || "";
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((match) => match[1])
    // One row per runner in card order. Runners with no passing order (first starters,
    // overseas-only horses) must keep their empty row: dropping them shifted every later
    // runner onto the next horse's past races.
    .filter((row) => /hr-tableScroll__data--name/.test(row));
}
