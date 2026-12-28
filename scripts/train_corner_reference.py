"""Corner-position reference model v2 (展開ビュー・隊列マップ). Research-checked, small, auditable.

中央: ridge (alpha=20) on each horse's past passing positions, trained on races through
2025 and checked on 2026 (the shipped JSON). Two variants per stage: `base` (passing history
only, used when popularity is not out yet, e.g. the day-before preview) and `market`
(+ ln(人気)). Stronger horses sit closer to the front at the later corners, so the market
variant orders the 3角・4角 noticeably better.

地方: no result archive with passing orders is available to Actions, so the 地方 stages
(0 = first passing point, 3, 4) are fitted from aggregated sums (X'X, X'y) of the server
snapshots and passed in with --nar-coefficients (docs/validation/replay-accuracy-20261228.md).

Features (same order as rein-web/lib/corner-reference.ts cornerFeatures, positions divided
by today's field size): last, weighted (weights 5..1 by recency), spread, samples (runs/5),
early (mean first point), late (mean last point), gate/8, field/18; 中央 adds
weighted_relative (each run divided by its own field size) and distance_change (km since the
last run); the market variant adds ln(popularity).
"""
from __future__ import annotations

import argparse
import glob
import json
from collections import Counter, defaultdict, deque
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

FEATURES = ["last", "weighted", "spread", "samples", "early", "late", "gate", "field"]
# 中央 only: needs each past run's field size and the last run's distance (Yahoo past-run cells).
EXTENDED = ["weighted_relative", "distance_change"]
MARKET = ["log_popularity"]
TRAIN_END, CHECK_YEAR, AUDIT_YEAR = "2025-12-31", 2026, 2026


def position(seq, stage):
    if stage == 0:
        return seq[0] if seq else None
    index = stage - (5 - len(seq))
    return seq[index] if 2 <= len(seq) <= 4 and 0 <= index < len(seq) else None


def features(history, stage, field, gate):
    runs = history[:5]
    values = [(position(seq, stage), 5 - i) for i, seq in enumerate(runs)]
    values = [(v, w) for v, w in values if v is not None]
    if not values:
        return None
    vals = [v for v, _ in values]
    weighted = sum(v * w for v, w in values) / sum(w for _, w in values)
    mean = sum(vals) / len(vals)
    spread = (sum((v - mean) ** 2 for v in vals) / len(vals)) ** 0.5
    early = sum(s[0] for s in runs) / len(runs)
    late = sum(s[-1] for s in runs) / len(runs)
    return [vals[0] / field, weighted / field, spread / field, len(runs) / 5, early / field, late / field, gate / 8, field / 18]


def extended_features(history, fields, distances, stage, field, distance):
    """weighted_relative: like weighted, but each run divided by that run's own field size.
    distance_change: (today - last run) in km. Unknown field -> today's field, unknown distance -> 0."""
    runs = history[:5]
    values = [(position(seq, stage), fields[i] or field, 5 - i) for i, seq in enumerate(runs)]
    values = [(v / f, w) for v, f, w in values if v is not None]
    if not values:
        return None
    relative = sum(v * w for v, w in values) / sum(w for _, w in values)
    change = (distance - distances[0]) / 1000 if distances and distances[0] else 0.0
    return [relative, change]


def layout_key(row):
    detail = str(row.course_detail)
    layout = "直線" if "直線" in detail else "外" if "外" in detail else "内" if "内" in detail else "標準"
    return f"{row.racecourse}|{row.surface}|{row.distance_m}|{layout}"


def read_history(path: str) -> pd.DataFrame:
    if path.endswith(".parquet"):
        return pd.read_parquet(path)
    files = sorted(glob.glob(f"{path}/**/*.jsonl.gz", recursive=True))
    return pd.concat([pd.read_json(f, lines=True, compression="gzip", dtype={"race_id": str, "horse_id": str}) for f in files], ignore_index=True)


def concordance(frame: pd.DataFrame, column: str) -> float:
    agree = total = 0.0
    for _, race in frame.groupby("race"):
        p, a = race[column].to_numpy(), race.y.to_numpy()
        dp, da = np.sign(p[:, None] - p[None, :]), np.sign(a[:, None] - a[None, :])
        mask = np.triu(da != 0, 1)
        agree += (dp == da)[mask].sum() + 0.5 * (dp == 0)[mask].sum()
        total += mask.sum()
    return float(agree / total) if total else float("nan")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--history", required=True, help="JRA archive parquet or a directory of jra_backfill event files")
    p.add_argument("--nar-coefficients", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--report", required=True)
    p.add_argument("--train-end", default=TRAIN_END)
    p.add_argument("--check-year", type=int, default=CHECK_YEAR)
    p.add_argument("--audit-year", type=int, default=AUDIT_YEAR)
    a = p.parse_args()
    train_end, check_year, audit_year = a.train_end, a.check_year, a.audit_year
    x = read_history(a.history)
    x["race_date"] = pd.to_datetime(x.race_date)
    x = x.drop_duplicates(["race_id", "horse_id"], keep="last")
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")].copy()
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    x["field"] = x.groupby("race_id").horse_id.transform("size")
    x["seq"] = x.corner_positions.map(lambda s: [int(v) for v in (json.loads(s) if isinstance(s, str) else list(s if s is not None else [])) if str(v).isdigit()])
    course_counts = defaultdict(Counter)
    for _, race in x[x.race_date <= train_end].groupby("race_id", sort=False):
        r = next(race.itertuples())
        n = Counter(map(len, race.seq)).most_common(1)[0][0]
        if n in (0, 2, 3, 4):
            course_counts[layout_key(r)][n] += 1
    courses = {}
    for k, v in course_counts.items():
        n, c = v.most_common(1)[0]
        if c >= 10 and c / sum(v.values()) >= 0.9:
            courses[k] = list(range(5 - n, 5)) if n else []
    history = defaultdict(lambda: deque(maxlen=5))
    rows = {s: [] for s in range(5)}
    for r in x.itertuples():
        past = list(history[r.horse_id])
        seq = r.seq
        valid = len(seq) in (2, 3, 4) and all(1 <= v <= r.field for v in seq)
        gate_ok = r.gate == r.gate and 1 <= r.gate <= 8
        pop = r.popularity if r.popularity == r.popularity and r.popularity >= 1 else None
        if valid and past and gate_ok:
            seqs, fields, distances = [p[0] for p in past], [p[1] for p in past], [p[2] for p in past]
            for stage in range(5):
                y = position(seq, stage)
                f = features(seqs, stage, r.field, r.gate)
                e = extended_features(seqs, fields, distances, stage, r.field, r.distance_m)
                if y is not None and f is not None:
                    rows[stage].append([r.race_date.year, str(r.race_date.date()), r.race_id, r.field, y, pop, *f, *e])
        if valid:
            history[r.horse_id].appendleft((seq, r.field, r.distance_m))
    stages, report = {}, {"protocol": f"Ridge alpha=20, train <={train_end}, check {check_year}, audit {audit_year}. Concordance = share of same-race pairs put in the actual order.", "data_through": str(x.race_date.max().date()), "jra": {}}
    for stage, data in rows.items():
        d = pd.DataFrame(data, columns=["year", "date", "race", "n", "y", "pop", *FEATURES, *EXTENDED])
        d["log_popularity"] = np.log(d["pop"].astype(float))
        d["weighted_only"] = d["weighted"]
        out, rep = {}, {}
        for variant, cols in [("base", FEATURES + EXTENDED), ("market", FEATURES + EXTENDED + MARKET)]:
            z = d.dropna(subset=cols) if variant == "market" else d
            train = z.date <= train_end
            fit = Ridge(alpha=20).fit(z.loc[train, cols], z.loc[train, "y"] / z.loc[train, "n"])
            z = z.assign(prediction=np.clip(fit.predict(z[cols]) * z.n, 1, z.n))
            metrics = {}
            for year in (check_year, audit_year):
                t = z[z.year == year]
                err = (t.prediction - t.y).abs()
                metrics[str(year)] = {"races": int(t.race.nunique()), "mae": round(float(err.mean()), 4), "q80": round(float(err.quantile(0.8)), 4),
                                      "concordance": round(concordance(t, "prediction"), 4), "weighted_only_concordance": round(concordance(t, "weighted_only"), 4)}
            out[variant] = {"intercept": float(fit.intercept_), "coef": [float(c) for c in fit.coef_], "checkError": metrics[str(check_year)]["q80"], "mae": metrics[str(audit_year)]["mae"]}
            rep[variant] = {"trainingRows": int(train.sum()), **metrics}
        stages[str(stage)] = out
        report["jra"][str(stage)] = rep
        print(stage, json.dumps(rep, ensure_ascii=False), flush=True)
    nar = json.loads(Path(a.nar_coefficients).read_text())
    audit = {"jra": {s: {"mae": v["market"]["mae"]} for s, v in stages.items()}, "nar": {s: {"mae": v["market"]["mae"]} for s, v in nar.items()}}
    result = {"version": "corner-ridge-v2", "trainedThrough": train_end, "features": {"jra": FEATURES + EXTENDED, "nar": FEATURES}, "marketFeatures": MARKET,
              "leagues": {"jra": stages, "nar": {s: {k: {kk: vv for kk, vv in m.items()} for k, m in v.items()} for s, v in nar.items()}},
              "audit": audit, "courses": courses}
    Path(a.output).parent.mkdir(parents=True, exist_ok=True)
    Path(a.output).write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
    Path(a.report).parent.mkdir(parents=True, exist_ok=True)
    Path(a.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
