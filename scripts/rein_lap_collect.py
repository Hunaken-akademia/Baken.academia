"""Re-collect furlong laps for the licensed JRA history (research input only).

The saved 2019-2026 history has passing orders and times but no laps, because the lap table
was not where the first parser looked. This reads each saved result page address again,
slowly (one request every 3-4 seconds, same client as the original backfill), and writes one
line per race: race_id, lap_times, race_last_3f, race_last_4f.

It stops early, with the page structure printed, if the first pages still yield no laps, so
a wrong parser never costs hours of requests.
"""
from __future__ import annotations

import asyncio
import gzip
import json
import os
import sys
import time
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from baken_academia.jra_backfill import PoliteJraClient, parse_results_page  # noqa: E402

HISTORY = Path(os.environ.get("REIN_HISTORY_PATH", "data/raw/jra/races-2019-2026.parquet"))
OUTPUT = Path(os.environ.get("REIN_LAPS_PATH", "data/raw/jra/laps-2019-2026.jsonl.gz"))
BUDGET_MINUTES = float(os.environ.get("REIN_LAP_BUDGET_MINUTES", "270"))
PROBE_PAGES = 5
MAX_PAGES = int(os.environ.get("REIN_LAP_MAX_PAGES", "0"))


def page_laps(payload: bytes, cname: str) -> dict[str, dict]:
    races: dict[str, dict] = {}
    for row in parse_results_page(payload, cname):
        races.setdefault(str(row["race_id"]), {"race_id": str(row["race_id"]), "lap_times": json.loads(str(row["lap_times"])),
                                               "race_last_3f": row["race_last_3f"], "race_last_4f": row["race_last_4f"]})
    return races


def structure(payload: bytes) -> str:
    text = payload.decode("cp932", errors="replace")
    at = text.find("ハロンタイム")
    if at < 0:
        return "この結果ページには「ハロンタイム」の文字がありません（ラップは個別のレース結果ページにしか無い可能性）。"
    return "「ハロンタイム」の前後：\n" + text[max(0, at - 1500):at + 600]


def load_done() -> dict[str, dict]:
    if not OUTPUT.is_file():
        return {}
    with gzip.open(OUTPUT, "rt", encoding="utf-8") as handle:
        return {r["race_id"]: r for r in map(json.loads, filter(str.strip, handle))}


def save(done: dict[str, dict]) -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUTPUT, "wt", encoding="utf-8") as handle:
        for race_id in sorted(done):
            handle.write(json.dumps(done[race_id], ensure_ascii=False) + "\n")


async def collect() -> int:
    history = pd.read_parquet(HISTORY, columns=["race_id", "source_cname"])
    pages = history.groupby("source_cname").race_id.agg(lambda v: sorted(set(map(str, v))))
    done = load_done()
    todo = [(cname, ids) for cname, ids in pages.items() if isinstance(cname, str) and not all(i in done for i in ids)]
    todo.sort(key=lambda v: v[1][0], reverse=True)  # newest first: recent years matter most if time runs out
    if MAX_PAGES:
        todo = todo[:MAX_PAGES]
    print(json.dumps({"pages": int(len(pages)), "todo": len(todo), "races_done": len(done)}), flush=True)
    started, errors, with_laps = time.monotonic(), [], 0
    async with PoliteJraClient(Path(".lap-cache"), 3, 4) as client:
        for index, (cname, _) in enumerate(todo, 1):
            if (time.monotonic() - started) / 60 > BUDGET_MINUTES:
                print(f"time budget reached at page {index}/{len(todo)}", flush=True)
                break
            try:
                payload = await client.fetch(cname, use_cache=False)
                races = page_laps(payload, cname)
                with_laps += sum(bool(r["lap_times"]) for r in races.values())
                done.update(races)
                if index == PROBE_PAGES and not with_laps:
                    print(structure(payload), flush=True)
                    print("最初の5ページでラップを1つも読めなかったので止めます。", flush=True)
                    return 2
            except Exception as exc:  # keep going; report at the end
                errors.append({"cname": cname, "error": str(exc)[:200]})
                if len(errors) >= 30 and len(errors) > index / 2:
                    print(json.dumps(errors[:5], ensure_ascii=False), flush=True)
                    print("失敗が多すぎるので止めます。", flush=True)
                    return 3
            if index == 1 or index % 50 == 0 or index == len(todo):
                print(json.dumps({"progress": f"{index}/{len(todo)}", "races": len(done), "races_with_laps_now": with_laps, "errors": len(errors)}), flush=True)
            if index % 200 == 0:
                save(done)
    save(done)
    have = sum(bool(r["lap_times"]) for r in done.values())
    print(json.dumps({"races": len(done), "with_laps": have, "history_races": int(history.race_id.nunique()), "errors": len(errors), "error_samples": errors[:5]}, ensure_ascii=False), flush=True)
    return 0 if have else 2


if __name__ == "__main__":
    raise SystemExit(asyncio.run(collect()))
