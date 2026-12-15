"""Build a compact final win-odds file from the archived all-bet-type odds chunks.

The research release jra-final-odds-2019-2025-02-v1 stops at 2025-02. The archived
chunks (jra/odds/all-bets/v1/<year>/<period>.tar.gz) hold the same official final odds
for later months inside data/raw/jra-all-odds/normalized/win-place.parquet. This reads only
that member from each chunk and writes race_id / horse_number / win_odds in the same race_id
form as the JRA history archive ("YYYYMMDD-場名-RR").

Usage: python scripts/export_jra_win_odds.py OUT.parquet CHUNK.tar.gz [...]
"""
from __future__ import annotations

import io
import sys
import tarfile
from pathlib import Path

import pandas as pd

COURSES = {"01": "札幌", "02": "函館", "03": "福島", "04": "新潟", "05": "東京",
           "06": "中山", "07": "中京", "08": "京都", "09": "阪神", "10": "小倉"}


def read_chunk(path: Path) -> pd.DataFrame:
    with tarfile.open(path, "r:gz") as t:
        for m in t.getmembers():
            if m.isfile() and m.name.endswith("normalized/win-place.parquet"):
                return pd.read_parquet(io.BytesIO(t.extractfile(m).read()))
    print(f"[warn] no win-place.parquet in {path.name}", flush=True)
    return pd.DataFrame()


def to_rows(x: pd.DataFrame) -> pd.DataFrame:
    if x.empty:
        return pd.DataFrame(columns=["race_id", "race_date", "horse_number", "win_odds"])
    x = x.copy()
    x["race_date"] = pd.to_datetime(x["race_date"])
    venue = x["course_code"].astype(str).str.zfill(2).map(COURSES)
    x["race_id"] = x["race_date"].dt.strftime("%Y%m%d") + "-" + venue + "-" + x["race_no"].astype(int).map("{:02d}".format)
    x["horse_number"] = pd.to_numeric(x["horse_number"], errors="coerce")
    x["win_odds"] = pd.to_numeric(x["win_odds"], errors="coerce")
    x = x.loc[venue.notna() & x["horse_number"].notna()]
    return x[["race_id", "race_date", "horse_number", "win_odds"]]


def main() -> None:
    out = Path(sys.argv[1])
    frames = [to_rows(read_chunk(Path(p))) for p in sys.argv[2:]]
    x = pd.concat(frames, ignore_index=True).drop_duplicates(["race_id", "horse_number"], keep="last")
    x = x.loc[x["race_date"].ge("2025-03-01")].sort_values(["race_date", "race_id", "horse_number"])
    out.parent.mkdir(parents=True, exist_ok=True)
    x.to_parquet(out, index=False)
    by_month = x.groupby(x["race_date"].dt.strftime("%Y-%m"))["race_id"].nunique()
    print(f"rows={len(x):,} races={x['race_id'].nunique():,}")
    print(by_month.to_string())


if __name__ == "__main__":
    main()
