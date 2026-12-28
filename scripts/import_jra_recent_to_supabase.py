"""Fetch JRA official results (final popularity) and payouts for a date range and
upsert them into the private analysis tables (private.jra_runners / jra_payouts).

Reuses the audited parsers: jra_backfill for runners and jra_all_payouts for
refunds, reading the same cached result pages, so each page is requested once.
Runs only inside jra-supabase-import.yml (the import function checks the OIDC
workflow claim).
"""
from __future__ import annotations
import argparse
import asyncio
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from baken_academia import jra_backfill
from baken_academia.jra_all_payouts import parse_all_payouts
import import_jra_analysis_to_supabase as importer

RUNNER_COLUMNS = ["race_id","race_date","racecourse","race_no","race_name","race_class","surface","distance_m","course_detail","going","weather","horse_id","horse_number","gate","horse_name","blinkers","breeder_name","breeder_source_cname","finish_position","finish_status","popularity","horse_weight","horse_weight_change","weight_carried","jockey_id","jockey_name","trainer_id","trainer_name","avg_1f","source_cname"]


# Payouts are saved from this day on; these race days were missing from the first payout import.
PAYOUTS_FROM = "2021-08-14"
MISSING_PAYOUT_DAYS = {
    "2021-08-28", "2021-08-29", "2021-09-04", "2021-09-05", "2022-12-03", "2022-12-04", "2022-12-10", "2022-12-11",
    "2024-08-24", "2024-08-25", "2024-08-31", "2024-09-01", "2024-11-02", "2024-11-03", "2024-11-09", "2024-11-10",
    "2025-05-31", "2025-06-01", "2025-06-07", "2025-06-08", "2026-01-10", "2026-01-11", "2026-01-12", "2026-01-17",
    "2026-01-18", "2026-02-07", "2026-02-08", "2026-02-10", "2026-02-14", "2026-02-15",
}


def date_range(start: str | None, end: str | None, days: int) -> tuple[date, date]:
    today = datetime.now(timezone(timedelta(hours=9))).date()
    last = date.fromisoformat(end) if end else today - timedelta(days=1)
    first = date.fromisoformat(start) if start else last - timedelta(days=days - 1)
    if first > last or last > today:
        raise ValueError("Invalid date range")
    return first, last


async def collect(first: date, last: date, work: Path):
    output = work / "races.parquet"
    result = await jra_backfill.backfill(argparse.Namespace(
        work_dir=work / "raw", output=output, min_delay=3.0, max_delay=4.0, permission_confirmed=True,
        continue_on_error=False, allow_empty=True, start_date=str(first), end_date=str(last), max_events=None))
    if result.get("errors"):
        raise ValueError("Incomplete JRA capture")
    if not result.get("races"):
        return None, []
    races = pd.read_parquet(output)
    payouts: list[dict] = []
    async with jra_backfill.PoliteJraClient(work / "raw" / "cache", 3.0, 4.0) as client:
        for cname in sorted(races["source_cname"].dropna().astype(str).unique()):
            payouts.extend(parse_all_payouts(await client.fetch(cname), cname))
    return races, payouts


def upload(races: pd.DataFrame, payouts: list[dict]):
    rows = [{c: importer.clean(row.get(c)) for c in RUNNER_COLUMNS} for row in races.to_dict("records")]
    for batch in importer.batches(rows):
        importer.post("runners", batch)
    pay_rows = {}
    for row in payouts:
        key = importer.selection_key(row)
        if not key:
            continue
        pay_rows[(str(row["race_id"]), str(row["bet_type"]), key)] = {
            "race_id": str(row["race_id"]), "race_date": importer.clean(pd.to_datetime(row["race_date"])),
            "race_no": int(row["race_no"]), "bet_type": str(row["bet_type"]), "selection_key": key,
            "selection_1": importer.clean(row.get("selection_1")), "selection_2": importer.clean(row.get("selection_2")),
            "selection_3": importer.clean(row.get("selection_3")), "payout_yen_per_100": int(row["payout_yen_per_100"]),
            "source_cname": row.get("source_cname"),
        }
    for batch in importer.batches(list(pay_rows.values())):
        importer.post("payouts", batch)
    return len(rows), len(pay_rows)


def gap_pages(history: pd.DataFrame, missing_days: set[str], since: str = PAYOUTS_FROM) -> list[str]:
    """Saved result pages to read again: runners without a rider name, or days without payouts."""
    dates = pd.to_datetime(history["race_date"]).dt.strftime("%Y-%m-%d")
    unnamed = history["popularity"].notna() & history["jockey_name"].fillna("").astype(str).str.strip().eq("")
    wanted = dates.ge(since) & (unnamed | dates.isin(missing_days))
    return sorted(history.loc[wanted, "source_cname"].dropna().astype(str).unique())


async def fill_gaps(pages: list[str], work: Path, chunk: int = 40) -> dict:
    """Request each page once, uploading as we go so that a stopped run keeps its progress."""
    totals = {"pages": 0, "runners": 0, "payouts": 0, "unnamed": 0}
    skipped: list[str] = []
    async with jra_backfill.PoliteJraClient(work / "raw" / "cache", 3.0, 4.0) as client:
        for start in range(0, len(pages), chunk):
            rows, payouts = [], []
            for cname in pages[start:start + chunk]:
                payload = await client.fetch(cname)
                page_rows = jra_backfill.parse_results_page(payload, cname)
                page_payouts = parse_all_payouts(payload, cname)
                problem = page_problem(page_rows, page_payouts)
                if problem:
                    skipped.append(cname)
                    print(json.dumps({"skipped": cname, "reason": problem}, ensure_ascii=False), flush=True)
                    continue
                rows.extend(page_rows)
                payouts.extend(page_payouts)
            runners, pays = upload(pd.DataFrame(rows), payouts) if rows else (0, 0)
            totals["pages"] += len(pages[start:start + chunk])
            totals["runners"] += runners
            totals["payouts"] += pays
            totals["unnamed"] += sum(1 for r in rows if r["popularity"] is not None and not r["jockey_name"])
            print(json.dumps({**totals, "of": len(pages)}), flush=True)
    if skipped:
        raise ValueError(f"{len(skipped)} pages did not parse completely and were left unchanged: {skipped[:5]}")
    return totals


def page_problem(rows: list[dict], payouts: list[dict]) -> str | None:
    """Never replace saved data with a page that did not parse completely."""
    winners = {(r["race_id"], r["horse_number"]) for r in rows if r["finish_position"] == 1}
    paid = {(str(r["race_id"]), r["selection_1"]) for r in payouts if r["bet_type"] == "win"}
    if not winners:
        return "no winners"
    return None if winners <= paid else f"winners without a win payout: {sorted(winners - paid)[:3]}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-date")
    parser.add_argument("--end-date")
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--work-dir", type=Path, default=Path(".jra-recent"))
    parser.add_argument("--gaps-from", type=Path, help="saved races parquet: re-read only its incomplete pages")
    args = parser.parse_args()
    if args.gaps_from:
        columns = ["race_date", "popularity", "jockey_name", "source_cname"]
        pages = gap_pages(pd.read_parquet(args.gaps_from, columns=columns), MISSING_PAYOUT_DAYS)
        print(json.dumps({"gap_pages": len(pages)}), flush=True)
        asyncio.run(fill_gaps(pages, args.work_dir))
        return
    first, last = date_range(args.start_date, args.end_date, args.days)
    races, payouts = asyncio.run(collect(first, last, args.work_dir))
    if races is None:
        print(json.dumps({"start": str(first), "end": str(last), "races": 0}), flush=True)
        return
    winners = races.loc[pd.to_numeric(races["finish_position"], errors="coerce").eq(1), "race_id"].nunique()
    paid = len({str(r["race_id"]) for r in payouts if r.get("bet_type") == "win"})
    if paid < winners:
        raise ValueError(f"Payouts missing for some races: {paid}/{winners}")
    runners, pays = upload(races, payouts)
    print(json.dumps({"start": str(first), "end": str(last), "races": int(races["race_id"].nunique()), "runners": runners, "payouts": pays}), flush=True)


if __name__ == "__main__":
    main()
