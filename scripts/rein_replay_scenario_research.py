"""展開を組み立てる（6つの展開ボタン）の倍率を、実際のラップで各展開が起きた中央の過去レースから出す。Research only.

For every flat JRA race the pace is labelled from the furlong laps, with cut-offs per
course x going taken from the training years only:
  lone    単騎逃げ・ゆったり : first three laps in the slowest quarter
  steady  逃げ争い控えめ     : first three laps in the middle half
  duel    逃げ争い激化       : first three laps in the fastest quarter
  closers 差しが届く展開     : first three laps in the fastest tenth
  sustain 早めに動く展開     : middle laps (between the first and last three) in the fastest quarter
Each runner's win is compared with what its popularity (by field size) predicts. A style's
multiplier is its actual/expected wins in races of that pace divided by the same ratio over
all races (the base order already prices the style in general). The leader multiplier is the
actual/expected for the horse that really led at the first corner (1・2番手 for duel/closers),
because the scenario assumes the chosen horse leads.

Then, on the held-out year, the old fixed rank moves (±2〜3) and the multipliers are applied to
the popularity order in the races where that pace really happened, and both are compared with
the plain order (winner hit, top-3 overlap, pair order).

Usage: python scripts/rein_replay_scenario_research.py --history <archive parquet or event dir> --train-end 2025 --output reports/replay-scenarios.json
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import pandas as pd

from train_corner_reference import read_history

STYLES = ["逃げ", "先行", "好位", "差し", "追込"]
LABELS = {"lone": "スロー", "steady": "平均", "duel": "ハイ", "closers": "vhigh", "sustain": "sustain"}


def parse_laps(value):
    try:
        laps = [float(v) for v in (json.loads(value) if isinstance(value, str) else list(value))]
    except Exception:
        return None
    return laps if len(laps) >= 6 else None


def running_style(history):
    """Same rule as rein-web app/api/analyze/route.ts runningStyle (Yahoo passing orders)."""
    early = [(s[0] + s[1]) / 2 if len(s) >= 2 else s[0] for s in history[:5]]
    if not early:
        return None, None
    e = round(sum(v * (len(early) - i) for i, v in enumerate(early)) / sum(len(early) - i for i in range(len(early))), 1)
    return ("逃げ" if e <= 2.4 else "先行" if e <= 4.5 else "好位" if e <= 7.5 else "差し" if e <= 10.5 else "追込"), e


def runner_table(x: pd.DataFrame, train_end: int) -> pd.DataFrame:
    x = x.copy()
    x["race_date"] = pd.to_datetime(x.race_date)
    x = x.drop_duplicates(["race_id", "horse_id"], keep="last")
    x = x[x.surface.isin(["芝", "ダート"]) & ~x.finish_status.fillna("").astype(str).str.contains("取消|除外")]
    x = x.sort_values(["race_date", "race_id", "horse_number"])
    x["field"] = x.groupby("race_id").horse_id.transform("size")
    x["seq"] = x.corner_positions.map(lambda s: [int(v) for v in (json.loads(s) if isinstance(s, str) else list(s if s is not None else [])) if str(v).isdigit()])
    races = []
    for race_id, race in x.groupby("race_id", sort=False):
        r = race.iloc[0]
        laps = parse_laps(r.lap_times)
        races.append({"race": race_id, "year": r.race_date.year, "course": f"{r.racecourse}|{r.surface}|{r.distance_m}", "wet": str(r.going) not in ("良", "nan", "None"),
                      "early": sum(laps[:3]) if laps else np.nan, "middle": float(np.mean(laps[3:-3])) if laps and len(laps) > 6 else np.nan})
    races = pd.DataFrame(races)
    train = races[races.year <= train_end]
    q = train.dropna(subset=["early"]).groupby(["course", "wet"]).early.quantile([0.1, 0.25, 0.75]).unstack()
    q.columns = ["q10", "q25", "q75"]
    qm = train.dropna(subset=["middle"]).groupby(["course", "wet"]).middle.quantile(0.25).rename("m25")
    n = train.dropna(subset=["early"]).groupby(["course", "wet"]).size().rename("cnt")
    races = races.join(q, on=["course", "wet"]).join(qm, on=["course", "wet"]).join(n, on=["course", "wet"])
    ok = races.q25.notna() & races.early.notna() & (races.cnt >= 30)
    races["pace"] = np.where(~ok, None, np.where(races.early <= races.q25, "ハイ", np.where(races.early >= races.q75, "スロー", "平均")))
    races["vhigh"] = ok & (races.early <= races.q10)
    races["sustain"] = ok & races.middle.notna() & (races.middle <= races.m25)
    meta = races.set_index("race")[["pace", "vhigh", "sustain", "year"]].to_dict("index")
    history = defaultdict(lambda: deque(maxlen=5))
    rows = []
    for race_id, race in x.groupby("race_id", sort=False):
        m = meta[race_id]
        firsts = sorted((r.seq[0], r.horse_number) for r in race.itertuples() if len(r.seq) in (2, 3, 4))
        lead1 = firsts[0][1] if firsts else None
        lead2 = {n for _, n in firsts[:2]}
        for r in race.itertuples():
            past = list(history[r.horse_id])
            style, early = running_style(past)
            if r.finish_position == r.finish_position and r.popularity == r.popularity:
                advances = sum(s[-1] < s[0] for s in past)
                rows.append({"race": race_id, "year": m["year"], "pace": m["pace"], "vhigh": m["vhigh"], "sustain": m["sustain"], "field": r.field, "number": r.horse_number,
                             "pop": int(r.popularity), "fin": int(r.finish_position), "style": style, "lead1": r.horse_number == lead1, "lead2": r.horse_number in lead2,
                             "advance": (advances >= -(-len(past) // 2)) if past else None})
        for r in race.itertuples():
            if len(r.seq) in (2, 3, 4) and all(1 <= v <= r.field for v in r.seq):
                history[r.horse_id].appendleft(r.seq)
    t = pd.DataFrame(rows)
    t["size"] = pd.cut(t.field, [0, 9, 13, 99], labels=["s", "m", "l"]).astype(str)
    t["popc"] = t["pop"].clip(upper=12)
    t["win"] = (t.fin == 1).astype(float)
    expected = t[t.year <= train_end].groupby(["size", "popc"]).win.mean().rename("ew")
    t = t.join(expected, on=["size", "popc"])
    t["ew"] = t.ew.fillna(0.005).clip(lower=0.002)
    return t


def mask(t, label):
    return t.vhigh if label == "vhigh" else t.sustain if label == "sustain" else t.pace.notna() if label == "all" else t.pace == label


def ae(t):
    return float(t.win.sum() / t.ew.sum()) if len(t) else float("nan")


def factors(train: pd.DataFrame) -> dict:
    base = {s: ae(train[mask(train, "all") & (train["style"] == s)]) for s in STYLES}
    adv_all = {v: ae(train[mask(train, "all") & (train.advance == v)]) for v in (True, False)}
    out = {}
    for sid, label in LABELS.items():
        z = train[mask(train, label)]
        f = {"races": int(z.race.nunique()), "styles": {s: round(ae(z[z["style"] == s]) / base[s], 2) for s in STYLES}}
        if sid in ("lone", "steady"):
            f["leader"] = round(ae(z[z.lead1]), 2)
        elif sid in ("duel", "closers"):
            f["leader"] = round(ae(z[z.lead2]), 2)
        else:
            f["advance"] = round(ae(z[z.advance == True]) / adv_all[True], 2)  # noqa: E712
            f["steadyRunner"] = round(ae(z[z.advance == False]) / adv_all[False], 2)  # noqa: E712
        out[sid] = f
    return out


def old_shift(style, lead, sid, advance):
    front, back = style in ("逃げ", "先行"), style in ("差し", "追込")
    if sid == "lone":
        return -3 if lead else -2 if front else 2 if back else 0
    if sid == "steady":
        return -2 if front or style == "好位" else 0
    if sid == "duel":
        return 3 if lead else 2 if front else 0 if style == "追込" else -2 if style in ("好位", "差し") else 0
    if sid == "closers":
        return 3 if lead or front else -3 if back else 0
    return -2 if advance else 0


def evaluate(test: pd.DataFrame, f: dict) -> dict:
    result = {}
    for sid, label in LABELS.items():
        z = test[mask(test, label)]
        acc = {k: np.zeros(4) for k in ("plain", "old", "factor")}
        races = 0
        for _, g in z.groupby("race"):
            g = g.sort_values("pop")
            fin = g.fin.to_numpy(float)
            base = np.arange(1, len(g) + 1, dtype=float)
            leaders = set(g.number[g.lead1 if sid in ("lone", "steady") else g.lead2]) if sid != "sustain" else set()
            mult, old = [], []
            for s, n, adv in zip(g["style"], g.number, g.advance):
                lead = n in leaders and "leader" in f[sid]
                if lead:
                    m = f[sid]["leader"]
                elif sid == "sustain":
                    m = (f[sid]["styles"].get(s, 1) if s else 1) * (f[sid]["advance"] if adv else f[sid]["steadyRunner"]) if adv is not None else 1
                else:
                    m = f[sid]["styles"].get(s, 1) if s else 1
                mult.append(m)
                old.append(old_shift(s, n in leaders, sid, adv))
            scores = {"plain": base, "old": base + np.array(old) + base * 1e-3, "factor": -(np.log(g.ew.to_numpy()) + np.log(mult)) + base * 1e-6}
            for k, sc in scores.items():
                rank = sc.argsort(kind="stable").argsort() + 1
                d1, d2 = np.sign(sc[:, None] - sc[None, :]), np.sign(fin[:, None] - fin[None, :])
                m2 = np.triu(d2 != 0, 1)
                acc[k] += [(d1 == d2)[m2].sum(), m2.sum(), int(fin[rank.argmin()] == 1), len(set(np.where(rank <= 3)[0]) & set(np.where(fin <= 3)[0]))]
            races += 1
        result[sid] = {"races": races, **{k: {"pairs": round(v[0] / v[1], 4), "winner": round(v[2] / races, 4), "top3": round(v[3] / races / 3, 4)} for k, v in acc.items()}}
    return result


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--history", required=True)
    p.add_argument("--train-end", type=int, default=2025)
    p.add_argument("--output", required=True)
    a = p.parse_args()
    t = runner_table(read_history(a.history), a.train_end)
    train, test = t[t.year <= a.train_end], t[t.year > a.train_end]
    f = factors(train)
    report = {"trainYears": sorted(int(y) for y in train.year.unique()), "testYears": sorted(int(y) for y in test.year.unique()), "factors": f, "heldOut": evaluate(test, factors(train))}
    Path(a.output).parent.mkdir(parents=True, exist_ok=True)
    Path(a.output).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
