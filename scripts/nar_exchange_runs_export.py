"""中央所属馬の地方での走り（交流重賞など）を、地方の8年分の保存結果から取り出してログに出す。

出力はタブ区切り（ログの NAR-EXCHANGE-BEGIN〜END の間）。Supabase の rein_nar_runs に入れて、
中央のレース画面の近走・通過順に使う（rein-web/lib/nar-exchange-runs.ts）。
"""
from __future__ import annotations
import os
import re
import sys
import unicodedata
from pathlib import Path
import pandas as pd

JRA = re.compile(r"JRA|ＪＲＡ|美浦|栗東|中央")
COLUMNS = ["race_date", "racecourse", "baba_code", "race_no", "race_name", "surface", "distance_m", "direction",
           "finish_position", "horse_name", "horse_number", "affiliation", "corner_positions", "jockey_name", "popularity"]


def clean(value) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    return re.sub(r"[\t\r\n]+", " ", str(value)).strip()


def load(root: Path) -> pd.DataFrame:
    frames = []
    for path in sorted(root.rglob("*.parquet")):
        frame = pd.read_parquet(path)
        frames.append(frame[[c for c in COLUMNS if c in frame.columns]])
    if not frames:
        raise SystemExit("No NAR parquet found")
    data = pd.concat(frames, ignore_index=True)
    return data.drop_duplicates(["race_date", "baba_code", "race_no", "horse_name"], keep="last")


def race_url(date: str, baba_code, race_no) -> str:
    return ("https://www.keiba.go.jp/KeibaWeb/TodayRaceInfo/RaceMarkTable?"
            f"k_raceDate={date.replace('-', '/')}&k_babaCode={int(baba_code)}&k_raceNo={int(race_no)}")


def fetch_corners(picked: pd.DataFrame, cache: Path, budget_minutes: float) -> dict[tuple[str, str], tuple[str, str]]:
    """保存分に通過順が無いので、該当レースの結果ページだけを3〜4秒おきに読み直す。"""
    import asyncio
    import time
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
    from baken_academia.nar_backfill import PoliteNarClient, parse_result_page

    races = picked.drop_duplicates(["race_date", "baba_code", "race_no"])
    found: dict[tuple[str, str], tuple[str, str]] = {}

    async def run() -> None:
        started, failed = time.monotonic(), 0
        async with PoliteNarClient(cache, 3.0, 4.0) as client:
            for i, r in enumerate(races.itertuples(), 1):
                if time.monotonic() - started > budget_minutes * 60:
                    print(f"[corners] budget reached at {i - 1}/{len(races)}", flush=True)
                    break
                url = race_url(str(r.race_date)[:10], r.baba_code, r.race_no)
                try:
                    rows = parse_result_page(await client.fetch(url), url)
                except Exception as exc:  # noqa: BLE001 - 1ページの失敗で全体を止めない
                    failed += 1
                    print(f"[corners] skip {url}: {exc}", flush=True)
                    continue
                for row in rows:
                    corners = unicodedata.normalize("NFKC", clean(row.get("corner_positions"))).replace("ー", "-").replace(" ", "")
                    found[(url, clean(row.get("horse_name")))] = (corners, clean(row.get("jockey_name")).replace(" ", ""))
                if i % 100 == 0:
                    print(f"[corners] {i}/{len(races)} pages, failed {failed}", flush=True)
        print(f"[corners] done pages={len(races)} failed={failed} runners={len(found)}", flush=True)

    asyncio.run(run())
    return found


def pick(data: pd.DataFrame) -> pd.DataFrame:
    jra = data["affiliation"].fillna("").astype(str).str.contains(JRA)
    return data.loc[jra & data["finish_position"].notna()]


def export(data: pd.DataFrame, out=sys.stdout, corners_from: dict | None = None) -> int:
    data = data.copy()
    data["race_key"] = data["race_date"].astype(str) + "|" + data["baba_code"].astype(str) + "|" + data["race_no"].astype(str)
    field = data.groupby("race_key")["horse_name"].transform("count")
    jra = data["affiliation"].fillna("").astype(str).str.contains(JRA)
    picked = data.loc[jra & data["finish_position"].notna()].copy()
    picked["field_size"] = field[picked.index]
    print("NAR-EXCHANGE-BEGIN", file=out)
    count = 0
    for r in picked.sort_values(["race_date", "baba_code", "race_no"]).itertuples():
        date = str(r.race_date)[:10]
        race_id = date.replace("-", "") + str(int(r.baba_code)).zfill(2) + str(int(r.race_no)).zfill(2)
        title = f"{clean(r.racecourse)} {int(r.race_no)}R {clean(r.race_name)}"
        course = f"{clean(r.surface)}{'' if pd.isna(r.distance_m) else int(r.distance_m)}m {clean(r.direction)}".strip()
        corners = clean(getattr(r, "corner_positions", "")).replace("ー", "-")
        jockey = clean(getattr(r, "jockey_name", "")).replace(" ", "")
        if corners_from is not None:
            got = corners_from.get((race_url(date, r.baba_code, r.race_no), clean(r.horse_name)))
            if got:
                corners = corners or got[0]
                jockey = jockey or got[1]
        if not re.fullmatch(r"\d{1,2}(?:-\d{1,2}){0,3}", corners):
            corners = ""
        print("\t".join([race_id, clean(r.horse_name), date, title, course, str(int(r.field_size)),
                         str(int(r.finish_position)), "" if pd.isna(getattr(r, "popularity", None)) else str(int(r.popularity)),
                         corners, jockey]), file=out)
        count += 1
    print("NAR-EXCHANGE-END", file=out)
    return count


def import_rows(lines: list[str], url: str, batch: int = 500) -> None:
    """書き出した行を rein-server-data に送って rein_nar_runs に入れる（GitHub の OIDC で認証）。"""
    import json
    import time
    import urllib.request

    def num(v: str):
        return int(v) if v.isdigit() else None

    rows = []
    for line in lines:
        p = line.split("\t")
        rows.append({"race_id": p[0], "horse_name": p[1], "race_date": p[2], "title": p[3] or None, "course": p[4] or None,
                     "field_size": num(p[5]), "finish": num(p[6]), "popularity": num(p[7]), "corners": p[8] or None, "jockey": p[9][:30] or None})
    total_filled = 0
    for i in range(0, len(rows), batch):
        for attempt in range(5):
            try:
                req = urllib.request.Request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=rein-supabase-archive-v1",
                                             headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
                token = json.load(urllib.request.urlopen(req, timeout=30))["value"]
                body = json.dumps({"action": "import-nar-exchange-runs", "rows": rows[i:i + batch]}, ensure_ascii=False).encode()
                req = urllib.request.Request(url, data=body, headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
                result = json.load(urllib.request.urlopen(req, timeout=120))
                total_filled += int(result.get("filled", 0))
                break
            except Exception as exc:  # noqa: BLE001
                if attempt == 4:
                    raise
                print(f"[import] retry {i}: {exc}", flush=True)
                time.sleep(5 * (attempt + 1))
    print(f"[import] sent {len(rows)} rows, filled corners/jockey on {total_filled} existing rows", flush=True)


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".nar-dataset")
    data = load(root)
    print("columns", list(data.columns))
    print("rows", len(data), "dates", data["race_date"].min(), data["race_date"].max())
    print("affiliation top", data["affiliation"].fillna("").astype(str).value_counts().head(25).to_dict())
    sample = data.loc[data["affiliation"].fillna("").astype(str).str.contains(JRA)].head(3)
    print("sample", sample.to_dict("records"))
    corners_from = None
    if os.environ.get("NAR_FETCH_CORNERS") == "1":
        corners_from = fetch_corners(pick(data), Path(".nar-corner-cache"), float(os.environ.get("NAR_CORNER_BUDGET_MINUTES", "150")))
    import io
    buffer = io.StringIO()
    count = export(data, buffer, corners_from=corners_from)
    sys.stdout.write(buffer.getvalue())
    print("exported", count, "with corners", sum(1 for l in buffer.getvalue().splitlines() if l.count("\t") == 9 and l.split("\t")[8]))
    if os.environ.get("NAR_EXCHANGE_IMPORT_URL"):
        import_rows([l for l in buffer.getvalue().splitlines() if l.count("\t") == 9], os.environ["NAR_EXCHANGE_IMPORT_URL"])
