"""REIN pace research, part 2: is the lap data useful horse by horse? Research only.

The race-level "which pace will it be" percentage mostly reflects race conditions, not the
runners (docs/validation/pace-percent-20261205.md). With laps now collected for every flat
JRA race, three horse-level questions are checked here, each against what the horse's
popularity alone would predict (so "the favourite ran well" is never counted as a finding):

A  style x pace   : in races that really were front-loaded (ハイ) or back-loaded (スロー), how
                    did front / stalking / closing types do? This is what the scenario
                    buttons' 追い風・注意 labels assume.
B  pace fit       : does a horse whose past good runs came in ハイ races do better when today
                    is ハイ (and the same for スロー)?
C  pace excuse    : a horse that raced in front in a ハイ race, or at the back in a スロー race,
                    and missed the top three - does it beat its popularity next time out?

Pace = first three laps minus last three laps, cut at the quartiles of each course|going
using races before 2023 only. Popularity baselines also come from before 2023. Results are
reported per year for 2023-2026. A row counts as usable when the difference from the
popularity baseline has the same sign in all four years and is at least 2 points overall.
"""
from __future__ import annotations

import json
import os
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import pandas as pd

import rein_pace_research as pace

OUT = Path(os.environ.get("REIN_PACE_OUTPUT", "reports/rein-pace-research"))
SPLIT = 2023
YEARS = [2023, 2024, 2025, 2026]
STYLES = ["前（序盤3分の1以内）", "中", "後ろ（序盤3分の2より後ろ）"]


def runner_table(x: pd.DataFrame) -> pd.DataFrame:
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")].copy()
    x["race_date"] = pd.to_datetime(x.race_date)
    x["race_id"] = x.race_id.astype(str)
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    seq = x.corner_positions.map(lambda s: [int(v) for v in pace.parse_list(s) if str(v).isdigit()])
    x["field"] = x.groupby("race_id").horse_id.transform("size")
    x["first"] = [s[0] / f if s and 1 <= s[0] <= f else np.nan for s, f in zip(seq, x.field)]
    x["top3"] = x.finish_position.isin([1, 2, 3]).astype(float)
    x["win"] = (x.finish_position == 1).astype(float)
    x["pop"] = pd.to_numeric(x.popularity, errors="coerce").clip(upper=14)
    x["size"] = pd.cut(x.field, [0, 9, 13, 99], labels=["s", "m", "l"]).astype(str)
    x["year"] = x.race_date.dt.year
    return x[["race_id", "race_date", "year", "horse_id", "field", "size", "first", "top3", "win", "pop", "finish_position"]]


def race_pace(races: pd.DataFrame) -> pd.Series:
    """ハイ / スロー / 平均 per race, cut-offs from races before SPLIT only."""
    train = races[(races.year < SPLIT) & races.balance.notna()]
    g = train.groupby(["course", "wet"]).balance
    q = g.quantile([0.25, 0.75]).unstack()
    q.columns = ["q25", "q75"]
    q = q[g.size() >= pace.MIN_COURSE]
    f = races.join(q, on=["course", "wet"])
    label = np.where(f.balance.isna() | f.q25.isna(), None, np.where(f.balance <= f.q25, "ハイ", np.where(f.balance >= f.q75, "スロー", "平均")))
    return pd.Series(label, index=races.race_id.astype(str))


def add_history(r: pd.DataFrame) -> pd.DataFrame:
    """Pre-race facts per runner from its earlier runs (no leakage: updated after each race)."""
    history: dict[str, deque] = defaultdict(lambda: deque(maxlen=8))
    style, fit_high, fit_slow, excuse = [], [], [], []
    for _, race in r.groupby("race_id", sort=False):
        for row in race.itertuples():
            runs = list(history[row.horse_id]) if isinstance(row.horse_id, str) else []
            firsts = [v[0] for v in runs[:5] if v[0] == v[0]]
            style.append(float(np.average(firsts, weights=range(5, 5 - len(firsts), -1))) if firsts else np.nan)
            high = [v[2] for v in runs if v[1] == "ハイ"]
            slow = [v[2] for v in runs if v[1] == "スロー"]
            fit_high.append(float(np.mean(high)) if high else np.nan)
            fit_slow.append(float(np.mean(slow)) if slow else np.nan)
            last = runs[0] if runs else None
            excuse.append("ハイを前で負けた" if last and last[1] == "ハイ" and last[0] <= 1 / 3 and last[3] > 3 else
                          "スローを後ろで負けた" if last and last[1] == "スロー" and last[0] >= 2 / 3 and last[3] > 3 else
                          "それ以外で負けた" if last and last[3] > 3 else None)
        for row in race.itertuples():
            if isinstance(row.horse_id, str) and row.finish_position == row.finish_position:
                # (relative first-corner position, race pace, result beyond popularity, finish)
                history[row.horse_id].appendleft((row.first, row.pace, row.top3 - row.expected, row.finish_position))
    r = r.copy()
    r["style"], r["fit_high"], r["fit_slow"], r["excuse"] = style, fit_high, fit_slow, excuse
    return r


def compare(frame: pd.DataFrame, label: str) -> dict:
    years = {}
    for year in YEARS:
        f = frame[frame.year == year]
        if len(f) >= 100:
            years[str(year)] = {"n": int(len(f)), "top3": float(f.top3.mean()), "expected": float(f.expected.mean()), "diff": float(f.top3.mean() - f.expected.mean()),
                                "win_diff": float(f.win.mean() - f.expected_win.mean())}
    f = frame[frame.year >= SPLIT]
    total = float(f.top3.mean() - f.expected.mean()) if len(f) else float("nan")
    signs = {np.sign(v["diff"]) for v in years.values()}
    return {"label": label, "n": int(len(f)), "diff": total, "win_diff": float(f.win.mean() - f.expected_win.mean()) if len(f) else float("nan"), "years": years,
            "usable": bool(len(years) == len(YEARS) and len(signs) == 1 and abs(total) >= 0.02)}


def analyse(x: pd.DataFrame, races: pd.DataFrame) -> list[dict]:
    r = runner_table(x)
    r["pace"] = r.race_id.map(race_pace(races))
    base = r[(r.year < SPLIT) & r["pop"].notna()].groupby(["pop", "size"])[["top3", "win"]].mean().rename(columns={"top3": "expected", "win": "expected_win"})
    r = r.join(base, on=["pop", "size"]).dropna(subset=["expected"])
    r = add_history(r)
    test = r[r.year >= SPLIT]
    out = []
    # A: running style x actual pace
    kind = np.where(test["style"].isna(), None, np.where(test["style"] <= 1 / 3, STYLES[0], np.where(test["style"] >= 2 / 3, STYLES[2], STYLES[1])))
    for p in ("ハイ", "スロー"):
        for s in STYLES:
            out.append(compare(test[(test.pace == p) & (kind == s)], f"A 実際に{p}だったレース × 近走の位置が{s}"))
    # B: pace fit (needs past runs in both kinds of race)
    both = test[test.fit_high.notna() & test.fit_slow.notna()]
    pref = both.fit_high - both.fit_slow
    for p in ("ハイ", "スロー"):
        out.append(compare(both[(both.pace == p) & (pref >= 0.2)], f"B 実際に{p}だったレース × 過去はハイのほうが良かった馬"))
        out.append(compare(both[(both.pace == p) & (pref <= -0.2)], f"B 実際に{p}だったレース × 過去はスローのほうが良かった馬"))
    # C: pace excuse last time out (today's pace not used: known before the race)
    for e in ("ハイを前で負けた", "スローを後ろで負けた", "それ以外で負けた"):
        out.append(compare(test[test.excuse == e], f"C 前走 {e}（4着以下）馬の今回"))
    return out


def summary(rows: list[dict]) -> str:
    lines = ["# REIN ラップを馬ごとの材料に使えるか", "",
             "数字は「3着内率 − 人気と頭数から見込まれる3着内率」（ポイント）。プラスなら人気以上に走っている。ペースの線引きと人気の見込みは2022年までのレースで作り、2023〜2026年で確かめた。", "",
             "| 見たもの | 判定 | 頭数 | 3着内の差 | 1着の差 | 2023 | 2024 | 2025 | 2026 |", "|---|---|---|---|---|---|---|---|---|"]
    for row in rows:
        cells = [f"{row['years'][str(y)]['diff']*100:+.1f}" if str(y) in row["years"] else "—" for y in YEARS]
        lines.append(f"| {row['label']} | {'使える' if row['usable'] else '—'} | {row['n']:,} | {row['diff']*100:+.1f}pt | {row['win_diff']*100:+.1f}pt | " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"


def main() -> None:
    x = pd.read_parquet(pace.HISTORY)
    if pace.LAPS.is_file():
        x = pace.merge_laps(x, pace.LAPS)
    races, coverage = pace.choose_sections(pace.race_table(x))
    print("coverage:", json.dumps(coverage, ensure_ascii=False))
    rows = analyse(x, races)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "horse-results.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n")
    (OUT / "horse-summary.md").write_text(summary(rows))
    print(summary(rows))


if __name__ == "__main__":
    main()
