import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import rein_danger_jra_research as d  # noqa: E402


def synthetic(races=600, field=12, seed=3):
    rng = np.random.default_rng(seed)
    rows = []
    for r in range(races):
        date = pd.Timestamp("2021-01-03") + pd.Timedelta(days=int(r * 3))
        odds = np.sort(rng.uniform(1.5, 120, field))
        order = rng.permutation(field)
        for i in range(field):
            rows.append({"race_id": f"R{r}", "race_date": date, "horse_number": i + 1,
                         "win_odds": odds[i] if date.year < 2025 else np.nan,
                         "popularity": i + 1, "finish_position": int(np.where(order == i)[0][0]) + 1,
                         "p_role": rng.random()})
    return pd.DataFrame(rows)


def test_baselines_are_zero_for_all_favourites():
    r = d.evaluate(synthetic())
    fav = r["rules"]["1〜3番人気（全部）"]["all"]
    assert abs(fav["xp_top3"]["mean"]) < 1e-9
    assert abs(fav["xo_top3"]["mean"]) < 1e-9
    assert fav["odds_horses"] < fav["horses"]  # no odds in 2025
    assert fav["per_race"] == 3


def test_flagged_are_nested_and_markdown():
    r = d.evaluate(synthetic())
    n = [r["rules"][f"1〜3番人気・1着適性が人気より{g}つ以上下"]["all"]["horses"] for g in d.GAPS]
    assert n == sorted(n, reverse=True)
    md = d.summary_markdown(r)
    assert "| 1〜3番人気（全部） |" in md
    assert "2025" in md


def test_export_race_id_matches_history_form():
    import export_jra_win_odds as ex
    x = pd.DataFrame({"course_code": ["06", "9"], "race_date": ["2026-03-08", "2025-04-06"],
                      "race_no": [1, 11], "horse_number": [3, 7], "win_odds": [2.5, 10.1]})
    r = ex.to_rows(x)
    assert list(r["race_id"]) == ["20260308-中山-01", "20250406-阪神-11"]
