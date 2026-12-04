"""REIN pace research: can "which pace scenario will this race be?" be given as a percentage?

Research only. Nothing here changes the deployed model, tickets or web app.

Why: the race page lets the user switch between pace assumptions (単騎逃げ・ゆったり /
逃げ争い控えめ / 逃げ争い激化 / 早めに動く展開 / 差しが届く展開). The owner asked whether an
"AI %" can be shown for each. Saved web snapshots hold no lap times, so the first check
(docs/validation/ai-percent-20261204.md) could not label past races. The licensed JRA
history does hold furlong laps and passing orders for every race, so this job labels
every flat race and tests whether the label is predictable before the race.

Events (each is its own yes/no question; they are not forced to add up to 100%):
- slow     単騎逃げ・ゆったり : first three laps in the slowest quarter for that course
- steady   逃げ争い控えめ     : first three laps in the middle half
- fast     逃げ争い激化       : first three laps in the fastest quarter
- sustain  早めに動く展開     : middle section (between the first and last three laps)
                               in the fastest quarter for that course (needs >=1 middle lap)
- closers  差しが届く展開     : at least two of the top three were in the back half at the
                               last corner
- front    (reference) 前残り : at least two of the top three were in the front third at
                               the last corner
"Course" is racecourse|surface|distance|layout, split by dry/wet going, and needs at
least MIN_COURSE races. Quartile cut-offs come from races before the test year only.

Inputs are pre-race only: each horse's last five passing orders (flat races), field
size, course, going, class, month. No odds, no popularity, nothing from the race itself.

Protocol: expanding windows. For each test year Y, cut-offs and a small LightGBM model
per event are fit on races before Y-01-01 and scored on Y. Reported per event and year:
base rate, Brier skill and log-loss gain against "always say the training base rate",
AUC, and calibration by fifths of the predicted probability. An event counts as usable
only if, in every test year, the Brier skill is positive, the top fifth happens at least
1.5 times as often as the bottom fifth, and no fifth is off by more than 8 points.
"""
from __future__ import annotations

import json
import math
import os
from collections import defaultdict, deque
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

OUT = Path(os.environ.get("REIN_PACE_OUTPUT", "reports/rein-pace-research"))
HISTORY = Path(os.environ.get("REIN_HISTORY_PATH", "data/raw/jra/races-2019-2026.parquet"))
LAPS = Path(os.environ.get("REIN_LAPS_PATH", "data/raw/jra/laps-2019-2026.jsonl.gz"))
TEST_YEARS = [int(y) for y in os.environ.get("REIN_PACE_TEST_YEARS", "2023,2024,2025,2026").split(",")]
MIN_COURSE = int(os.environ.get("REIN_PACE_MIN_COURSE", "40"))
MIN_FIELD = 8
MIN_TRAIN = 2000
MIN_TEST = 200
EVENTS = {
    "slow": "単騎逃げ・ゆったり（序盤が遅い）",
    "steady": "逃げ争い控えめ（序盤が平均的）",
    "fast": "逃げ争い激化（序盤が速い）",
    "sustain": "早めに動く展開（中盤が速い）",
    "slow_rel": "スロー（前半が後半より遅い＝後傾）",
    "steady_rel": "平均ペース（前半と後半が同じくらい）",
    "fast_rel": "ハイ（前半が後半より速い＝前傾）",
    "closers": "差しが届く展開（3着内に後方から2頭以上）",
    "front": "参考：前残り（3着内に前から2頭以上）",
}
CLASSES = ["新馬", "未勝利", "1勝", "2勝", "3勝", "オープン"]
CONTEXT = ["field", "distance", "dirt", "wet", "class_level", "month", "course_code"]  # race conditions only, no horse information
FEATURES = [
    "field", "distance", "dirt", "wet", "class_level", "month", "course_code",
    "known_share", "leaders", "front_runners", "early_min", "early_second", "early_gap",
    "early_mean", "early_std", "lead_share_max", "lead_share_sum", "back_runners",
    "advance_mean", "leader_past_pace", "field_past_pace", "leader_gate",
]


def layout_key(racecourse, surface, distance, detail) -> str:
    detail = str(detail)
    layout = "直線" if "直線" in detail else "外" if "外" in detail else "内" if "内" in detail else "標準"
    return f"{racecourse}|{surface}|{int(distance)}|{layout}"


def parse_list(value) -> list:
    if isinstance(value, (list, tuple, np.ndarray)):
        return list(value)
    try:
        return list(json.loads(value)) if isinstance(value, str) and value else []
    except ValueError:
        return []


def valid_laps(laps: list, distance: int) -> bool:
    return len(laps) == math.ceil(distance / 200) and len(laps) >= 5 and all(isinstance(v, (int, float)) and 5 <= v <= 30 for v in laps)


def number(value) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return float("nan")


def seconds(value) -> float:
    """'1:34.5' or '59.8' -> seconds."""
    parts = str(value).strip().split(":")
    try:
        return float(parts[0]) * 60 + float(parts[1]) if len(parts) == 2 else float(parts[0])
    except ValueError:
        return float("nan")


def derived_front(race: pd.DataFrame, distance: int) -> float:
    """Seconds the leader took to reach the point 600 m from the finish.

    Each finisher's own time minus its own last-3F time is when that horse passed that point; the
    smallest is the leader's. The history column `avg_1f` holds the horse's last-3F seconds.
    """
    if distance <= 800 or "avg_1f" not in race.columns:
        return float("nan")
    passed = [t - f for t, f in ((seconds(r.finish_time), number(r.avg_1f)) for r in race.itertuples() if r.finish_position == r.finish_position)
              if t == t and f == f and 28 <= f <= 50 and t > f]
    return round(min(passed), 2) if len(passed) >= max(3, len(race) // 2) else float("nan")


def merge_laps(x: pd.DataFrame, path: Path) -> pd.DataFrame:
    """Fill lap_times / race_last_3f / race_last_4f from a re-collected laps file (one JSON object per line)."""
    import gzip
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        rows = [json.loads(line) for line in handle if line.strip()]
    laps = {r["race_id"]: r for r in rows if r.get("lap_times")}
    x = x.copy()
    ids = x.race_id.astype(str)
    x["lap_times"] = [json.dumps(laps[i]["lap_times"]) if i in laps else v for i, v in zip(ids, x.lap_times)]
    for col in ("race_last_3f", "race_last_4f"):
        x[col] = [laps[i].get(col) if i in laps else v for i, v in zip(ids, x[col])]
    print(f"laps file: {len(laps):,} races with laps, matched {ids.isin(set(laps)).groupby(ids).first().mean():.3f} of history races")
    return x


def choose_sections(races: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Use furlong laps when most races have them, otherwise the winner-time/last-3F fallback."""
    coverage = {"races": int(len(races)), "laps": float(races.early_laps.notna().mean()), "fallback": float(races.early_total.notna().mean()),
                "derived": float(races.early_derived.notna().mean())}
    source = "laps" if coverage["laps"] >= 0.8 else "total" if coverage["fallback"] >= 0.8 else "derived"
    coverage["source"] = {"laps": "ハロンごとのラップ（序盤＝最初の3ハロン、中盤＝その後〜残り3ハロンまで）",
                          "total": "勝ち時計と上がり（序盤＝勝ち時計−上がり3F、中盤＝上がり4F−上がり3F）",
                          "derived": "各馬の走破時計と上がり3Fから出した「残り600m地点を先頭が通過した時計」（前半全体の速さ。中盤は測れない）"}[source]
    races = races.copy()
    races["early"], races["middle"], races["balance"] = races[f"early_{source}"], races[f"middle_{source}"], races[f"balance_{source}"]
    return races, coverage


def class_level(text) -> int:
    text = str(text)
    for i, name in enumerate(CLASSES):
        if name in text or (name == "1勝" and "500万" in text) or (name == "2勝" and "1000万" in text) or (name == "3勝" and "1600万" in text):
            return i
    return len(CLASSES) - 1


def race_table(x: pd.DataFrame) -> pd.DataFrame:
    """One row per flat race: sections, result-based facts and pre-race field features."""
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")].copy()
    x["race_date"] = pd.to_datetime(x.race_date)
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    x["seq"] = x.corner_positions.map(lambda s: [int(v) for v in parse_list(s) if str(v).isdigit()])
    history: dict[str, deque] = defaultdict(lambda: deque(maxlen=5))
    rows = []
    for race_id, race in x.groupby("race_id", sort=False):
        first = race.iloc[0]
        field = len(race)
        distance = int(first.distance_m)
        laps = [float(v) for v in parse_list(first.lap_times) if isinstance(v, (int, float))]
        past = []
        for r in race.itertuples():
            runs = list(history[r.horse_id]) if isinstance(r.horse_id, str) else []
            if runs:
                early = np.average([v[0] for v in runs], weights=range(len(runs), 0, -1))
                gate = r.gate if isinstance(r.gate, (int, float)) and r.gate == r.gate else 0
                past.append((early, np.mean([v[1] for v in runs]), np.mean([v[2] for v in runs]), gate))
        row = {"race_id": str(race_id), "date": first.race_date, "year": first.race_date.year, "field": field,
               "course": layout_key(first.racecourse, first.surface, distance, first.course_detail), "distance": distance,
               "dirt": int(first.surface == "ダート"), "wet": int(str(first.going) not in ("良", "None", "nan", "")),
               "class_level": class_level(first.race_class), "month": first.race_date.month,
               "known_share": len(past) / field}
        if past:
            p = sorted(past)
            early = np.array([v[0] for v in p])
            row.update(leaders=int(sum(v[1] >= 0.4 for v in p)), front_runners=int((early <= 0.25).sum()), early_min=early[0],
                       early_second=early[1] if len(p) > 1 else np.nan, early_gap=(early[1] - early[0]) if len(p) > 1 else np.nan,
                       early_mean=early.mean(), early_std=early.std(), lead_share_max=max(v[1] for v in p), lead_share_sum=sum(v[1] for v in p),
                       back_runners=int((early >= 0.6).sum()), advance_mean=float(np.mean([v[2] for v in p])),
                       leader_gate=p[0][3] / 8)
        ok = valid_laps(laps, distance)
        row["early_laps"] = round(sum(laps[:3]), 2) if ok else np.nan
        row["middle_laps"] = round(sum(laps[3:-3]) / len(laps[3:-3]), 3) if ok and len(laps) > 6 else np.nan
        # Pace balance: first three laps minus last three laps (seconds). Negative = front-loaded race.
        row["balance_laps"] = round(sum(laps[:3]) - sum(laps[-3:]), 2) if ok and len(laps) >= 6 else np.nan
        # Fallback when furlong laps were not saved: the race's own last 3F/4F and the winner's time.
        winner = race[race.finish_position == 1]
        total = seconds(winner.iloc[0].finish_time) if len(winner) else np.nan
        last3, last4 = number(first.get("race_last_3f")), number(first.get("race_last_4f"))
        row["balance_total"] = np.nan
        row["early_total"] = round(total - last3, 2) if total == total and last3 == last3 and distance > 600 and 20 < last3 < 60 and total > last3 else np.nan
        row["middle_total"] = round(last4 - last3, 2) if last3 == last3 and last4 == last4 and distance >= 1000 and 9 < last4 - last3 < 20 else np.nan
        row["early_derived"], row["middle_derived"] = derived_front(race, distance), np.nan
        # Same idea without laps: the leader's pace to the 600 m point, per 600 m, minus the race's last 600 m.
        front = row["early_derived"]
        row["balance_derived"] = round(front / (distance - 600) * 600 - (total - front), 2) if front == front and total == total and 30 < total - front < 50 else np.nan
        top3 = race[race.finish_position.isin([1, 2, 3])]
        last = [s[-1] / field for s in top3.seq if s and 1 <= s[-1] <= field]
        row["closers"] = float(sum(v > 0.5 for v in last) >= 2) if len(last) == 3 else np.nan
        row["front"] = float(sum(v <= 1 / 3 for v in last) >= 2) if len(last) == 3 else np.nan
        rows.append(row)
        # Update histories only after the race is fully described (no leakage).
        for r in race.itertuples():
            s = r.seq
            if isinstance(r.horse_id, str) and s and all(1 <= v <= field for v in s):
                # (relative first-corner position, led, places gained)
                history[r.horse_id].appendleft((s[0] / field, float(s[0] == 1), (s[0] - s[-1]) / field))
    return pd.DataFrame(rows)


def add_past_pace(x: pd.DataFrame, races: pd.DataFrame) -> pd.DataFrame:
    """Second pass: the likely leader's and the field's past race pace, as a z-score per course.

    The z-score uses each course's mean/std over all years. It is an input only (never a
    label), is built from races that finished before the race being predicted, and a
    course-level constant cannot carry any single future result.
    """
    stats = races.dropna(subset=["early"]).groupby(["course", "wet"]).early.agg(["mean", "std", "size"])
    stats = stats[stats["size"] >= MIN_COURSE]
    z = races.join(stats, on=["course", "wet"])
    z["z"] = (z.early - z["mean"]) / z["std"].replace(0, np.nan)
    pace_of = dict(zip(z.race_id, z.z))
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")].copy()
    x["race_date"] = pd.to_datetime(x.race_date)
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    x["c1"] = x.corner_positions.map(lambda s: next((int(v) for v in parse_list(s) if str(v).isdigit()), None))
    history: dict[str, deque] = defaultdict(lambda: deque(maxlen=5))
    leader, field_pace = {}, {}
    for race_id, race in x.groupby("race_id", sort=False):
        n = len(race)
        past = []
        for r in race.itertuples():
            runs = list(history[r.horse_id]) if isinstance(r.horse_id, str) else []
            if runs:
                vals = [v[1] for v in runs if v[1] == v[1]]
                past.append((np.average([v[0] for v in runs], weights=range(len(runs), 0, -1)), np.mean(vals) if vals else np.nan))
        if past:
            past.sort(key=lambda v: v[0])
            leader[str(race_id)] = past[0][1]
            vals = [v[1] for v in past if v[1] == v[1]]
            field_pace[str(race_id)] = float(np.mean(vals)) if vals else np.nan
        pace = pace_of.get(str(race_id), np.nan)
        for r in race.itertuples():
            if isinstance(r.horse_id, str) and r.c1 == r.c1 and r.c1 and 1 <= r.c1 <= n:
                history[r.horse_id].appendleft((r.c1 / n, pace))
    races = races.copy()
    races["leader_past_pace"] = races.race_id.map(leader)
    races["field_past_pace"] = races.race_id.map(field_pace)
    return races


def label(train: pd.DataFrame, test: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Quartile cut-offs per course from training races only, applied to both frames."""
    def cuts(col):
        g = train.dropna(subset=[col]).groupby(["course", "wet"])[col]
        if not g.ngroups:
            return pd.DataFrame(columns=[f"{col}_q25", f"{col}_q75"], index=pd.MultiIndex.from_arrays([[], []], names=["course", "wet"]), dtype=float)
        q = g.quantile([0.25, 0.75]).unstack()
        q.columns = [f"{col}_q25", f"{col}_q75"]
        return q[g.size() >= MIN_COURSE]
    out = []
    for frame in (train, test):
        f = frame.join(cuts("early"), on=["course", "wet"]).join(cuts("middle"), on=["course", "wet"]).join(cuts("balance"), on=["course", "wet"])
        have_bal = f.balance.notna() & f.balance_q25.notna()
        f["slow_rel"] = np.where(have_bal, (f.balance >= f.balance_q75).astype(float), np.nan)
        f["fast_rel"] = np.where(have_bal, (f.balance <= f.balance_q25).astype(float), np.nan)
        f["steady_rel"] = np.where(have_bal, ((f.balance > f.balance_q25) & (f.balance < f.balance_q75)).astype(float), np.nan)
        have = f.early.notna() & f.early_q25.notna()
        f["slow"] = np.where(have, (f.early >= f.early_q75).astype(float), np.nan)
        f["fast"] = np.where(have, (f.early <= f.early_q25).astype(float), np.nan)
        f["steady"] = np.where(have, ((f.early > f.early_q25) & (f.early < f.early_q75)).astype(float), np.nan)
        have_mid = f.middle.notna() & f.middle_q25.notna()
        f["sustain"] = np.where(have_mid, (f.middle <= f.middle_q25).astype(float), np.nan)
        out.append(f)
    return out[0], out[1]


SIMPLE = ["e_min", "e_second", "e_mean", "e_std", "front_share", "back_share", "lead_share", "advance_mean", "field18", "dirt", "distance2000", "wet", "known_share"]


def simple_row(histories: list[list[list[int]]], field: int, dirt: int, distance: int, wet: int) -> dict | None:
    """Race inputs the web app can rebuild from each horse's saved passing orders (latest first, up to 5).

    Positions are divided by today's field size because the app does not know the size of past fields.
    Mirrors positionEvidence() in rein-web/lib/pace-scenarios.ts.
    """
    horses = []
    for runs in histories:
        runs = [r for r in runs if r][:5]
        if runs:
            weights = range(5, 5 - len(runs), -1)
            early = sum(r[0] * w for r, w in zip(runs, weights)) / sum(weights)
            horses.append((min(early / field, 1.0), sum(r[0] == 1 for r in runs) / len(runs), sum(r[-1] < r[0] for r in runs) / len(runs)))
    if len(horses) < 2 or len(horses) / field < 0.5:
        return None
    e = sorted(h[0] for h in horses)
    return {"e_min": e[0], "e_second": e[1], "e_mean": float(np.mean(e)), "e_std": float(np.std(e)), "front_share": sum(v <= 0.25 for v in e) / field,
            "back_share": sum(v >= 0.6 for v in e) / field, "lead_share": sum(h[1] >= 0.4 for h in horses) / field, "advance_mean": float(np.mean([h[2] for h in horses])),
            "field18": field / 18, "dirt": dirt, "distance2000": distance / 2000, "wet": wet, "known_share": len(horses) / field}


def simple_table(x: pd.DataFrame) -> pd.DataFrame:
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")].copy()
    x["race_date"] = pd.to_datetime(x.race_date)
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    x["seq"] = x.corner_positions.map(lambda s: [int(v) for v in parse_list(s) if str(v).isdigit()])
    history: dict[str, deque] = defaultdict(lambda: deque(maxlen=5))
    rows = []
    for race_id, race in x.groupby("race_id", sort=False):
        first, field = race.iloc[0], len(race)
        row = simple_row([list(history[h]) if isinstance(h, str) else [] for h in race.horse_id], field, int(first.surface == "ダート"), int(first.distance_m),
                         int(str(first.going) not in ("良", "None", "nan", "")))
        if row:
            rows.append({"race_id": str(race_id), **row})
        for r in race.itertuples():
            if isinstance(r.horse_id, str) and r.seq and all(1 <= v <= field for v in r.seq):
                history[r.horse_id].appendleft(r.seq)
    return pd.DataFrame(rows)


def evaluate_simple(races: pd.DataFrame, simple: pd.DataFrame) -> dict:
    """Plain logistic regression on SIMPLE inputs: walk-forward scores, then coefficients fit on every year for the app."""
    from sklearn.linear_model import LogisticRegression

    d = races[races.field >= MIN_FIELD][["race_id", "year", "closers", "front"]].merge(simple, on="race_id")
    out = {}
    for event in ("closers", "front"):
        z = d.dropna(subset=[event])
        years = {}
        for year in TEST_YEARS:
            tr, te = z[z.year < year], z[z.year == year]
            if len(tr) < MIN_TRAIN or len(te) < MIN_TEST:
                continue
            mean, std = tr[SIMPLE].mean(), tr[SIMPLE].std().replace(0, 1)
            model = LogisticRegression(C=1.0, max_iter=2000).fit((tr[SIMPLE] - mean) / std, tr[event].astype(int))
            years[str(year)] = score(te[event].to_numpy(), model.predict_proba((te[SIMPLE] - mean) / std)[:, 1], float(tr[event].mean()))
        mean, std = z[SIMPLE].mean(), z[SIMPLE].std().replace(0, 1)
        model = LogisticRegression(C=1.0, max_iter=2000).fit((z[SIMPLE] - mean) / std, z[event].astype(int))
        weights = model.coef_[0] / std.to_numpy()
        usable = len(years) == len(TEST_YEARS) and all(v["brier_skill"] > 0 and v["lift"] >= 1.5 and v["max_calibration_gap"] <= 0.08 for v in years.values())
        out[event] = {"label": EVENTS[event] + "［画面用の簡易式］", "usable": bool(usable), "years": years, "races": int(len(z)), "base_rate": float(z[event].mean()),
                      "intercept": float(model.intercept_[0] - (weights * mean.to_numpy()).sum()), "weights": {k: float(w) for k, w in zip(SIMPLE, weights)}}
    return out


def diagnostics(x: pd.DataFrame) -> None:
    """Why are laps missing? Show what the saved history actually holds (read-only)."""
    for col in ("lap_times", "finish_time", "race_last_3f", "race_last_4f", "avg_1f", "margin"):
        if col in x.columns:
            v = x[col]
            filled = v.notna() & ~v.astype(str).isin(["", "[]", "None", "nan"])
            print(f"diag {col}: dtype={v.dtype} filled={filled.mean():.3f} samples={[repr(s)[:60] for s in v[filled].head(3).tolist()]}")
    events = Path("data/raw/jra")
    if events.exists():
        counts: dict[str, int] = defaultdict(int)
        for path in events.rglob("*"):
            if path.is_file():
                counts[str(path.parent.relative_to(events)) + "/*" + "".join(path.suffixes[-2:])] += 1
        print("diag files:", dict(sorted(counts.items())[:30]))
        sample = next(iter(sorted(events.rglob("*.jsonl.gz"))), None)
        if sample:
            import gzip
            with gzip.open(sample, "rt") as handle:
                row = json.loads(handle.readline())
            print("diag event row keys:", sorted(row), "| laps:", repr(row.get("lap_times"))[:80], "| time:", row.get("finish_time"), "| 3f:", row.get("race_last_3f"))


def auc(y: np.ndarray, p: np.ndarray) -> float:
    pos, neg = y == 1, y == 0
    if not pos.any() or not neg.any():
        return float("nan")
    ranks = pd.Series(p).rank().to_numpy()
    return float((ranks[pos].sum() - pos.sum() * (pos.sum() + 1) / 2) / (pos.sum() * neg.sum()))


def score(y: np.ndarray, p: np.ndarray, base: float) -> dict:
    p = np.clip(p, 1e-4, 1 - 1e-4)
    base = min(max(base, 1e-4), 1 - 1e-4)
    brier, brier0 = float(np.mean((p - y) ** 2)), float(np.mean((base - y) ** 2))
    ll = float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    ll0 = float(-np.mean(y * np.log(base) + (1 - y) * np.log(1 - base)))
    order = np.argsort(p)
    fifths = [{"predicted": float(p[i].mean()), "actual": float(y[i].mean()), "races": int(len(i))} for i in np.array_split(order, 5)]
    low, high = fifths[0]["actual"], fifths[-1]["actual"]
    return {"races": int(len(y)), "base_rate_train": base, "actual_rate": float(y.mean()), "brier_skill": 1 - brier / brier0 if brier0 else 0.0,
            "logloss_gain": ll0 - ll, "auc": auc(y, p), "fifths": fifths, "lift": (high / low) if low > 0 else float("inf"),
            "max_calibration_gap": float(max(abs(f["predicted"] - f["actual"]) for f in fifths))}


def fit_predict(train: pd.DataFrame, test: pd.DataFrame, event: str, features: list[str] | None = None) -> np.ndarray:
    features = features or FEATURES
    model = lgb.LGBMClassifier(n_estimators=300, learning_rate=0.03, num_leaves=15, min_child_samples=80, subsample=0.8, subsample_freq=1,
                               colsample_bytree=0.8, reg_lambda=5.0, random_state=7, verbose=-1, n_jobs=2)
    model.fit(train[features], train[event].astype(int), categorical_feature=["course_code"])
    return model.predict_proba(test[features])[:, 1]


def evaluate(races: pd.DataFrame) -> dict:
    races = races[races.field >= MIN_FIELD].copy()
    races["course_code"] = races.course.astype("category").cat.codes
    result = {"events": {}, "years": TEST_YEARS, "races": int(len(races)), "from": str(races.date.min().date()), "to": str(races.date.max().date())}
    per_event: dict[str, dict] = {e: {} for e in EVENTS}
    for year in TEST_YEARS:
        train, test = label(races[races.year < year], races[races.year == year])
        for event in EVENTS:
            tr, te = train.dropna(subset=[event]), test.dropna(subset=[event])
            if len(tr) < MIN_TRAIN or len(te) < MIN_TEST or tr[event].nunique() < 2:
                continue
            per_event[event][str(year)] = score(te[event].to_numpy(), fit_predict(tr, te, event), float(tr[event].mean()))
            # How much of that comes from race conditions alone (class, course, field size), without any horse information?
            per_event[event][str(year)]["context_brier_skill"] = score(te[event].to_numpy(), fit_predict(tr, te, event, CONTEXT), float(tr[event].mean()))["brier_skill"]
    for event, years in per_event.items():
        usable = bool(years) and len(years) == len(TEST_YEARS) and all(v["brier_skill"] > 0 and v["lift"] >= 1.5 and v["max_calibration_gap"] <= 0.08 for v in years.values())
        result["events"][event] = {"label": EVENTS[event], "usable": usable, "years": years}
    return result


def summary(result: dict) -> str:
    lines = ["# REIN 展開の％ 検証（中央・ラップあり）", "",
             f"対象：中央の平地 {result['races']:,}レース（{result['from']}〜{result['to']}、{MIN_FIELD}頭以上）。各年の予測は、その年より前のレースだけで作ったもの。", "",
             f"ペースの測り方：{result.get('sections', {}).get('source', '—')}。ラップあり {result.get('sections', {}).get('laps', 0)*100:.0f}%、勝ち時計と上がりあり {result.get('sections', {}).get('fallback', 0)*100:.0f}%、各馬の時計から算出 {result.get('sections', {}).get('derived', 0)*100:.0f}%。", "",
             "判定：全年で、Brier改善がプラス、「高いと予想した上位2割」の発生率が「低いと予想した下位2割」の1.5倍以上、5段階どこでも予想と実際の差が8pt以内なら「使える」。", "",
             "| 展開 | 判定 | 年 | レース数 | 実際の発生率 | Brier改善 | うちレース条件だけで出る分 | AUC | 下位2割→上位2割（予想％→実際％） | 予想と実際の最大差 |", "|---|---|---|---|---|---|---|---|---|---|"]
    for event, info in result["events"].items():
        for year, v in info["years"].items():
            lo, hi = v["fifths"][0], v["fifths"][-1]
            lines.append(f"| {info['label']} | {'使える' if info['usable'] else '使えない'} | {year} | {v['races']:,} | {v['actual_rate']*100:.1f}% | {v['brier_skill']*100:+.2f}% | {('%+.2f%%' % (v['context_brier_skill']*100)) if 'context_brier_skill' in v else '—'} | {v['auc']:.3f} | "
                         f"{lo['predicted']*100:.0f}%→{lo['actual']*100:.0f}% ／ {hi['predicted']*100:.0f}%→{hi['actual']*100:.0f}% | {v['max_calibration_gap']*100:.1f}pt |")
    lines += ["", "## 5段階の当たり具合（予想％→実際％）", ""]
    for event, info in result["events"].items():
        for year, v in info["years"].items():
            lines.append(f"- {info['label']} {year}：" + "、".join(f"{f['predicted']*100:.0f}→{f['actual']*100:.0f}" for f in v["fifths"]))
    return "\n".join(lines) + "\n"


def main() -> None:
    x = pd.read_parquet(HISTORY)
    print("columns:", sorted(x.columns))
    if LAPS.is_file():
        x = merge_laps(x, LAPS)
    races, coverage = choose_sections(race_table(x))
    print("coverage:", json.dumps(coverage, ensure_ascii=False))
    print(races.groupby("year")[["early_laps", "early_total", "early_derived", "closers"]].agg(lambda v: round(float(v.notna().mean()), 3)).to_string())
    races = add_past_pace(x, races)
    diagnostics(x)
    result = evaluate(races)
    result["sections"] = coverage
    simple = evaluate_simple(races, simple_table(x))
    for key, info in simple.items():
        result["events"][f"{key}_simple"] = info
    print("simple-model:", json.dumps({k: {"intercept": v["intercept"], "weights": v["weights"], "base_rate": v["base_rate"], "races": v["races"]} for k, v in simple.items()}, ensure_ascii=False))
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "results.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    (OUT / "summary.md").write_text(summary(result))
    print(summary(result))


if __name__ == "__main__":
    main()
