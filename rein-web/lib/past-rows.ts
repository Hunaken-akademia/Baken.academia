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

// Each past-run cell of one runner's row (newest first): the passing order with that race's
// field size (「9頭 8番」) and distance (「ダート・右1800m 良」). Cells without a passing order
// are skipped, the same as extractMapPositions, so the list lines up with mapPositions.
export function pastRunFacts(row: string) {
  const strip = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim();
  return [...row.matchAll(/<td\b[^>]*class=["'][^"']*\bhr-tableScroll__data--race\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi)]
    .map((cell) => {
      const html = cell[1];
      const passing = strip(html.match(/<p\b[^>]*class=["'][^"']*\bhr-denma__passing\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "");
      const dates = [...html.matchAll(/<p\b[^>]*class=["'][^"']*\bhr-denma__date\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/gi)].map((m) => strip(m[1]));
      const distance = Number(dates[1]?.match(/(\d{3,4})m/)?.[1] ?? NaN);
      const field = Number(strip(html).match(/(\d{1,2})頭/)?.[1] ?? NaN);
      return {
        passing,
        ...(Number.isFinite(field) && field >= 2 && field <= 18 ? { field } : {}),
        ...(Number.isFinite(distance) && distance >= 800 && distance <= 4000 ? { distance } : {}),
      };
    })
    .filter((run) => /^\d{1,2}(?:-\d{1,2}){1,3}$/.test(run.passing))
    .slice(0, 5);
}
