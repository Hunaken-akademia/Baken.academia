import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import rein_pace_research as pace


def synthetic(races=900, field=10, seed=3):
    rng = np.random.default_rng(seed)
    speed = {f"h{i}": rng.uniform(0, 1) for i in range(120)}  # low = front-runner
    rows = []
    for n in range(races):
        date = pd.Timestamp("2021-01-02") + pd.Timedelta(days=n * 2)
        horses = rng.choice(list(speed), field, replace=False)
        order = sorted(horses, key=lambda h: speed[h] + rng.normal(0, 0.15))
        front = sum(speed[h] < 0.2 for h in horses)
        early = 36.0 - 0.5 * front + rng.normal(0, 0.3)  # more front-runners -> faster early laps
        laps = [early / 3] * 3 + [12.5, 12.4] + [12.0 + 0.1 * front] * 3
        finish = list(rng.permutation(field) + 1)
        for i, h in enumerate(order):
            rows.append({"race_id": f"r{n:04d}", "race_date": date.date().isoformat(), "racecourse": "東京", "surface": "ダート", "distance_m": 1600,
                         "course_detail": "ダート・左", "going": "良", "race_class": "1勝クラス", "horse_id": h, "horse_number": i + 1, "gate": (i % 8) + 1,
                         "finish_position": int(finish[i]), "finish_status": str(finish[i]), "corner_positions": json.dumps([str(i + 1), str(i + 1)]),
                         "lap_times": json.dumps(laps), "finish_time": f"1:{sum(laps) - 60:.1f}", "race_last_3f": round(sum(laps[-3:]), 1), "race_last_4f": round(sum(laps[-4:]), 1)})
    return pd.DataFrame(rows)


def test_labels_use_training_quartiles_and_inputs_are_pre_race(monkeypatch):
    monkeypatch.setattr(pace, "MIN_COURSE", 20)
    x = synthetic()
    races = pace.add_past_pace(x, pace.choose_sections(pace.race_table(x))[0])
    assert len(races) == 900 and races.iloc[0].known_share == 0  # the first race has no history
    train, test = pace.label(races[races.year < 2025], races[races.year == 2025])
    assert 0.2 < train.fast.mean() < 0.32 and 0.2 < train.slow.mean() < 0.32
    assert ((train.fast + train.slow + train.steady) == 1).all()
    # Changing a test-year race must not move the cut-offs it is judged against.
    changed = races.copy()
    changed.loc[changed.year == 2025, "early"] -= 5
    _, moved = pace.label(changed[changed.year < 2025], changed[changed.year == 2025])
    assert (moved.early_q25 == test.early_q25).all() and moved.fast.mean() == 1


def test_predictable_event_is_found_and_scored(monkeypatch):
    monkeypatch.setattr(pace, "MIN_COURSE", 20)
    monkeypatch.setattr(pace, "TEST_YEARS", [2025])
    x = synthetic()
    races = pace.add_past_pace(x, pace.choose_sections(pace.race_table(x))[0])
    races = races[races.field >= pace.MIN_FIELD].copy()
    races["course_code"] = 0
    train, test = pace.label(races[races.year < 2025], races[races.year == 2025])
    p = pace.fit_predict(train.dropna(subset=["fast"]), test, "fast")
    s = pace.score(test.fast.to_numpy(), p, float(train.fast.mean()))
    assert s["auc"] > 0.65 and s["brier_skill"] > 0 and len(s["fifths"]) == 5
    assert "使え" in pace.summary({"races": 1, "from": "a", "to": "b", "events": {"fast": {"label": "x", "usable": True, "years": {"2025": s}}}})


def test_falls_back_to_winner_time_when_laps_are_missing(monkeypatch):
    monkeypatch.setattr(pace, "MIN_COURSE", 20)
    x = synthetic(races=300)
    x["lap_times"] = "[]"
    races, coverage = pace.choose_sections(pace.race_table(x))
    assert coverage["laps"] == 0 and coverage["fallback"] > 0.95 and races.early.notna().mean() > 0.95
    assert pace.seconds("1:34.5") == 94.5 and pace.seconds("59.8") == 59.8
    train, _ = pace.label(races.iloc[:0], races)  # no training rows must not crash
    assert train.empty


def test_simple_inputs_match_what_the_app_can_rebuild(monkeypatch):
    row = pace.simple_row([[[1, 1, 2], [2, 2]], [[8, 7, 3]], [], [[5, 5], [6, 6], [4, 3]]], 4, 1, 1600, 0)
    assert row is not None and abs(row["e_min"] - (1 * 5 + 2 * 4) / 9 / 4) < 1e-9 and row["known_share"] == 0.75
    assert row["lead_share"] == 0.25 and row["e_mean"] <= 1  # positions beyond today's field are capped
    assert pace.simple_row([[[1, 1]], [], [], []], 4, 0, 1200, 0) is None  # too few horses with history
    monkeypatch.setattr(pace, "MIN_COURSE", 20)
    monkeypatch.setattr(pace, "TEST_YEARS", [2025])
    monkeypatch.setattr(pace, "MIN_TRAIN", 300)
    monkeypatch.setattr(pace, "MIN_TEST", 50)
    x = synthetic()
    races = pace.race_table(x)
    result = pace.evaluate_simple(races, pace.simple_table(x))
    assert set(result) == {"closers", "front"} and set(result["front"]["weights"]) == set(pace.SIMPLE)
    pace.diagnostics(x)


def test_derived_front_is_the_leaders_time_to_the_last_600m():
    race = pd.DataFrame({"finish_position": [1, 2, 3, 4], "finish_time": ["1:36.0", "1:36.2", "1:36.5", "1:37.0"], "avg_1f": [35.0, 36.5, 34.0, 37.5]})
    assert pace.derived_front(race, 1600) == 59.5  # 4着馬: 97.0 - 37.5
    assert np.isnan(pace.derived_front(race, 800))
    assert np.isnan(pace.derived_front(race.assign(avg_1f=[None, None, None, 36.0]), 1600))


def test_merge_laps_fills_missing_laps(tmp_path):
    import gzip
    x = synthetic(races=3).assign(lap_times="[]", race_last_3f=None, race_last_4f=None)
    path = tmp_path / "laps.jsonl.gz"
    with gzip.open(path, "wt", encoding="utf-8") as handle:
        handle.write(json.dumps({"race_id": "r0001", "lap_times": [12.0] * 8, "race_last_3f": 36.0, "race_last_4f": 48.0}) + "\n")
    merged = pace.merge_laps(x, path)
    assert set(merged[merged.race_id == "r0001"].lap_times) == {json.dumps([12.0] * 8)}
    assert set(merged[merged.race_id == "r0000"].lap_times) == {"[]"}
    assert set(merged[merged.race_id == "r0001"].race_last_3f) == {36.0}


def test_horse_level_analysis_runs_and_finds_a_planted_style_effect():
    import rein_pace_horse_research as horse
    rng = np.random.default_rng(5)
    speed = {f"h{i}": rng.uniform(0, 1) for i in range(150)}  # low = front-runner
    rows = []
    for n in range(1400):
        date = pd.Timestamp("2020-01-02") + pd.Timedelta(days=n * 1.7)
        horses = rng.choice(list(speed), 10, replace=False)
        order = sorted(horses, key=lambda h: speed[h] + rng.normal(0, 0.1))
        fast = rng.random() < 0.5
        laps = ([11.5] * 3 if fast else [12.8] * 3) + [12.3, 12.3] + ([12.6] * 3 if fast else [11.6] * 3)
        # planted: closers finish in front when the race is fast, front-runners when it is slow
        finish = sorted(horses, key=lambda h: (-speed[h] if fast else speed[h]) + rng.normal(0, 0.25))
        pops = list(rng.permutation(10) + 1)
        for i, h in enumerate(order):
            rows.append({"race_id": f"r{n:04d}", "race_date": date.date().isoformat(), "racecourse": "東京", "surface": "ダート", "distance_m": 1600, "course_detail": "ダート・左",
                         "going": "良", "race_class": "1勝クラス", "horse_id": h, "horse_number": i + 1, "gate": (i % 8) + 1, "popularity": int(pops[i]),
                         "finish_position": finish.index(h) + 1, "finish_status": str(finish.index(h) + 1), "corner_positions": json.dumps([str(i + 1), str(i + 1)]),
                         "lap_times": json.dumps(laps), "finish_time": "1:38.0", "race_last_3f": round(sum(laps[-3:]), 1), "race_last_4f": round(sum(laps[-4:]), 1), "avg_1f": 37.0})
    x = pd.DataFrame(rows)
    races, _ = pace.choose_sections(pace.race_table(x))
    result = {r["label"]: r for r in horse.analyse(x, races)}
    assert result["A 実際にハイだったレース × 近走の位置が後ろ（序盤3分の2より後ろ）"]["diff"] > 0.2
    assert result["A 実際にスローだったレース × 近走の位置が前（序盤3分の1以内）"]["diff"] > 0.2
    assert "見たもの" in horse.summary(list(result.values()))
