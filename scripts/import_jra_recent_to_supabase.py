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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-date")
    parser.add_argument("--end-date")
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--work-dir", type=Path, default=Path(".jra-recent"))
    args = parser.parse_args()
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
