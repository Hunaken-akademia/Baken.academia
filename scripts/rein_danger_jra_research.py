"""JRA 危険人気馬 research: is a 1-3番人気 that REIN's 1着適性 ranks well below its
popularity really weaker than the market says? Research only, publishes nothing.

Why: the NAR "危険人気馬" push notice (docs/validation/danger-popular-20261215.md) held up,
but the JRA version looked only 4-8pt weaker over ~10 weeks with mixed win returns. This
checks the same rule over 2021-2026 out of sample.

Protocol (JRA flat races, history archive races-2019-2026):
- Expanding windows: for each test year Y every model is fit on races before Y-01-01 and
  predicts Y only. The model is the production-style first-place model on history features
  only (no odds), the same "role" model as scripts/rein_gap_research.py. Its in-race rank is
  the 1着適性 order.
- Rule (fixed before looking at results): popularity 1-3 and role rank - popularity >= g,
  for g = 2..5, plus "role rank 6 or worse".
- Baselines, so a weak signal cannot hide behind popularity:
  * same popularity x field-size band x year (every year, popularity is in the archive);
  * same win-odds band x year, and win ROI, where final odds exist
    (release jra-final-odds-2019-2025-02-v1, i.e. through 2025-02).
- Pooled differences carry day-cluster bootstrap 95% intervals. A rule counts as usable
  only if top-3 is lower than the popularity baseline in every year.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "src"))

import rein_gap_research as gap  # noqa: E402

OUT = Path(os.environ.get("REIN_DANGER_OUTPUT", "reports/rein-danger-jra"))
GAPS = [2, 3, 4, 5]
ODDS_BANDS = [0, 2, 3, 5, 8, np.inf]
ODDS_LABELS = ["<2", "2-3", "3-5", "5-8", "8+"]


def build_frame(raw: pd.DataFrame, odds: pd.DataFrame) -> pd.DataFrame:
    from rein_research import prepare  # noqa: E402
    from rein_research_v3 import add_v3_features  # noqa: E402
    from baken_academia.features import build_feature_frame  # noqa: E402

    print("[features] point-in-time history", flush=True)
    x, added = add_v3_features(prepare(raw))
    base, _, _ = build_feature_frame(x)
    inherited = [c for c in x if c.startswith(("prior_", "recent3_")) or "_recent90_" in c]
    inherited += ["expected_front_count", "relative_early"]
    names = list(dict.fromkeys(inherited + added))
    history = pd.concat([base, x[names]], axis=1)
    history = history.loc[:, ~history.columns.duplicated()]
    x["race_id"] = x["race_id"].astype(str)
    x["horse_number"] = pd.to_numeric(x["horse_number"], errors="coerce")
    merged = x[["race_id", "horse_number"]].merge(odds, on=["race_id", "horse_number"], how="left")
    x["win_odds"] = merged["win_odds"].to_numpy()
    pop = pd.to_numeric(x["popularity"], errors="coerce")
    fp = pd.to_numeric(x["finish_position"], errors="coerce")
    ok = x["surface"].isin(["芝", "ダート"]) & pop.gt(0)
    # A race counts only when every starter has a popularity and exactly one winner.
    complete = ok.groupby(x["race_id"]).transform("all") & fp.eq(1).groupby(x["race_id"]).transform("sum").eq(1)
    keep = complete & x["race_date"].dt.year.ge(2019)
    x, history = x.loc[keep].reset_index(drop=True), history.loc[keep].reset_index(drop=True)
    y = pd.to_numeric(x["finish_position"], errors="coerce").eq(1).astype(int)
    x["p_role"] = gap.fit_predict(history, y, x["race_date"], x["race_id"], seed=901)
    return x.loc[x["p_role"].notna()].reset_index(drop=True)


def prepare_eval(e: pd.DataFrame) -> pd.DataFrame:
    e = e.copy()
    e["year"] = e["race_date"].dt.year
    e["month"] = e["race_date"].dt.month
    e["pop"] = pd.to_numeric(e["popularity"], errors="coerce")
    fp = pd.to_numeric(e["finish_position"], errors="coerce")
    e["top3"] = fp.between(1, 3).astype(float)
    e["win"] = fp.eq(1).astype(float)
    e["field"] = e.groupby("race_id")["race_id"].transform("size")
    e["size"] = pd.cut(e["field"], [0, 9, 13, 99], labels=["~9", "10-13", "14+"]).astype(str)
    e["role_rank"] = e.groupby("race_id")["p_role"].rank(ascending=False, method="first")
    e["gap"] = e["role_rank"] - e["pop"]
    base = e.groupby(["year", "pop", "size"])[["top3", "win"]].transform("mean")
    e["xp_top3"] = 100 * (e["top3"] - base["top3"])
    e["xp_win"] = 100 * (e["win"] - base["win"])
    has_odds = e["win_odds"].gt(0)
    e["band"] = pd.cut(e["win_odds"], ODDS_BANDS, labels=ODDS_LABELS, right=False).astype(str)
    e["win_ret"] = np.where(has_odds, np.where(e["win"].eq(1), e["win_odds"] * 100, 0.0), np.nan)
    fav = e["pop"].le(3) & has_odds
    ob = e.loc[fav].groupby(["year", "band"])[["top3", "win_ret"]].transform("mean")
    e["xo_top3"] = np.nan
    e["xo_ret"] = np.nan
    e.loc[fav, "xo_top3"] = 100 * (e.loc[fav, "top3"] - ob["top3"])
    e.loc[fav, "xo_ret"] = e.loc[fav, "win_ret"] - ob["win_ret"]
    return e


def rules(e: pd.DataFrame) -> dict[str, pd.Series]:
    fav = e["pop"].le(3)
    out = {"1〜3番人気（全部）": fav}
    for g in GAPS:
        out[f"1〜3番人気・1着適性が人気より{g}つ以上下"] = fav & e["gap"].ge(g)
    out["1〜3番人気・1着適性6位以下"] = fav & e["role_rank"].ge(6)
    out["1番人気・1着適性4位以下"] = e["pop"].eq(1) & e["role_rank"].ge(4)
    return out


def summarise(s: pd.DataFrame, races: int) -> dict:
    from baken_academia.market_stack import day_bootstrap  # noqa: E402

    o = s.loc[s["win_odds"].gt(0)]
    return {
        "horses": int(len(s)), "per_race": float(len(s) / max(races, 1)),
        "top3": float(100 * s["top3"].mean()) if len(s) else float("nan"),
        "win": float(100 * s["win"].mean()) if len(s) else float("nan"),
        "xp_top3": day_bootstrap(s["xp_top3"], s["race_date"]),
        "xp_win": day_bootstrap(s["xp_win"], s["race_date"]),
        "odds_horses": int(len(o)),
        "win_roi": float(o["win_ret"].mean()) if len(o) else float("nan"),
        "xo_top3": day_bootstrap(o["xo_top3"], o["race_date"]),
        "xo_ret": day_bootstrap(o["xo_ret"], o["race_date"]),
    }


def evaluate(e: pd.DataFrame) -> dict:
    e = prepare_eval(e)
    races_year = e.groupby("year")["race_id"].nunique()
    result = {"races": int(e["race_id"].nunique()), "years": {int(k): int(v) for k, v in races_year.items()},
              "rules": {}}
    for name, mask in rules(e).items():
        s = e.loc[mask]
        per_year = {int(y): summarise(g, int(races_year[y])) for y, g in s.groupby("year")}
        by_pop = {int(p): summarise(g, result["races"]) for p, g in s.groupby("pop")}
        by_band = {str(b): summarise(g, result["races"]) for b, g in s.loc[s["win_odds"].gt(0)].groupby("band")}
        halves = {("1-6月" if h else "7-12月"): summarise(g, result["races"]) for h, g in s.groupby(s["month"].le(6))}
        whole = summarise(s, result["races"])
        whole["years_top3_below"] = int(sum(v["xp_top3"]["mean"] < 0 for v in per_year.values()))
        whole["years_roi_below"] = int(sum(v["xo_ret"]["mean"] < 0 for v in per_year.values() if v["odds_horses"] >= 30))
        whole["years_with_odds"] = int(sum(v["odds_horses"] >= 30 for v in per_year.values()))
        result["rules"][name] = {"all": whole, "per_year": per_year, "by_popularity": by_pop,
                                 "by_odds_band": by_band, "by_half": halves}
    # Unflagged favourites for context (same popularity, gap below the smallest cut).
    rest = e.loc[e["pop"].le(3) & e["gap"].lt(min(GAPS))]
    result["unflagged_by_popularity"] = {int(p): summarise(g, result["races"]) for p, g in rest.groupby("pop")}
    return result


def _ci(d: dict) -> str:
    if not d or d.get("races", 0) == 0 or np.isnan(d["mean"]):
        return "—"
    return f"{d['mean']:+.1f} ({d['low']:+.1f}, {d['high']:+.1f})"


def summary_markdown(r: dict) -> str:
    years = list(r["years"])
    lines = ["# JRA 危険人気馬 research (out of sample)", "",
             "Races: " + ", ".join(f"{y}: {n:,}" for y, n in r["years"].items()), "",
             "xp = vs same popularity x field size x year (all years). xo = vs same win-odds band x year (odds through 2025-02).", "",
             "| rule | horses | per race | top3 | win | xp_top3 pt (95%) | xp_win pt | odds horses | win ROI | xo_top3 pt | xo_ret pt | years top3 below | years ROI below |",
             "| --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: | --- | --- | ---: | ---: |"]
    for name, rr in r["rules"].items():
        a = rr["all"]
        lines.append(f"| {name} | {a['horses']:,} | {a['per_race']:.2f} | {a['top3']:.1f} | {a['win']:.1f} | {_ci(a['xp_top3'])} | "
                     f"{_ci(a['xp_win'])} | {a['odds_horses']:,} | {a['win_roi']:.1f} | {_ci(a['xo_top3'])} | {_ci(a['xo_ret'])} | "
                     f"{a['years_top3_below']}/{len(rr['per_year'])} | {a['years_roi_below']}/{a['years_with_odds']} |")
    lines += ["", "## Per year: horses / top3 / xp_top3 / win ROI / xo_ret", "",
              "| rule | " + " | ".join(str(y) for y in years) + " |", "| --- | " + " | ".join("---" for _ in years) + " |"]
    for name, rr in r["rules"].items():
        cells = []
        for y in years:
            v = rr["per_year"].get(y)
            if not v:
                cells.append("—")
                continue
            roi = f"{v['win_roi']:.0f}" if v["odds_horses"] >= 30 else "—"
            xo = f"{v['xo_ret']['mean']:+.0f}" if v["odds_horses"] >= 30 else "—"
            cells.append(f"{v['horses']} / {v['top3']:.1f} / {v['xp_top3']['mean']:+.1f} / {roi} / {xo}")
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    lines += ["", "## By popularity: horses / top3 / xp_top3", "", "| rule | 1番人気 | 2番人気 | 3番人気 |", "| --- | --- | --- | --- |"]
    for name, rr in list(r["rules"].items()) + [("（該当なし: gap<2）", {"by_popularity": r["unflagged_by_popularity"]})]:
        cells = []
        for p in (1, 2, 3):
            v = rr["by_popularity"].get(p)
            cells.append(f"{v['horses']} / {v['top3']:.1f} / {v['xp_top3']['mean']:+.1f}" if v else "—")
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    lines += ["", "## By win-odds band (through 2025-02): horses / top3 / xo_top3 / ROI / xo_ret", "",
              "| rule | " + " | ".join(ODDS_LABELS) + " |", "| --- | " + " | ".join("---" for _ in ODDS_LABELS) + " |"]
    for name, rr in r["rules"].items():
        cells = []
        for b in ODDS_LABELS:
            v = rr["by_odds_band"].get(b)
            cells.append(f"{v['horses']} / {v['top3']:.1f} / {v['xo_top3']['mean']:+.1f} / {v['win_roi']:.0f} / {v['xo_ret']['mean']:+.0f}" if v else "—")
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    lines += ["", "## Half of year: horses / xp_top3", "", "| rule | 1-6月 | 7-12月 |", "| --- | --- | --- |"]
    for name, rr in r["rules"].items():
        cells = [f"{rr['by_half'][h]['horses']} / {rr['by_half'][h]['xp_top3']['mean']:+.1f}" if h in rr["by_half"] else "—"
                 for h in ("1-6月", "7-12月")]
        lines.append(f"| {name} | " + " | ".join(cells) + " |")
    return "\n".join(lines) + "\n"


def main() -> None:
    raw = pd.read_parquet(os.environ.get("REIN_HISTORY_PATH", "data/raw/jra/races-2019-2026.parquet"))
    raw["race_id"] = raw["race_id"].astype(str)
    odds = gap.load_odds(Path(os.environ.get("REIN_DANGER_ODDS", ".odds")))
    print(f"[odds] rows={len(odds):,}", flush=True)
    e = build_frame(raw, odds)
    report = evaluate(e)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=float))
    summary = summary_markdown(report)
    (OUT / "summary.md").write_text(summary)
    print(summary, flush=True)


if __name__ == "__main__":
    main()
