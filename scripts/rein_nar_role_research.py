"""中央所属馬の地方での走り（交流重賞など）を AI の着順モデルに足すと当たりが良くなるかの検証。

いまの着順モデル（rein_ticket_research_v4.py と同じ材料・同じ設定）を基準に、
  gap  : 「前走からの日数」を地方の走りも含めて数え直す＋「前走が地方」
  full : gap に、地方での直近1年の出走数・3着内数・交流重賞での3着内数・前走地方の着順割合を足す
を比べる。各年「前年まで」で学習し、2024年と2025年1〜9月（地方の保存結果がある範囲）で採点する。
研究だけで、モデルは公開しない。
"""
from __future__ import annotations

import json
import os
import re
import sys
import unicodedata
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

OUT = Path(os.environ.get("REIN_NAR_ROLE_OUTPUT", "reports/rein-nar-role-research"))
NAR_COLUMNS = ["race_id", "horse_name", "date", "title", "course", "field_size", "finish", "popularity", "corners", "jockey"]
SPLITS = (("2024", "2024-01-01", "2025-01-01"), ("2025-1~9", "2025-01-01", "2025-10-01"))
GAP_FEATURES = ["last_run_was_nar"]
FULL_FEATURES = GAP_FEATURES + ["nar_starts_365", "nar_top3_365", "nar_graded_top3_365", "nar_last_finish_pct", "nar_days_since"]


def norm_name(value) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(value or "")))


def read_nar_runs(path: Path) -> pd.DataFrame:
    """ログ（NAR-EXCHANGE-BEGIN〜END）か、タブ区切りのファイルを読む。"""
    rows, inside = [], False
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        # GitHub のジョブログは各行の頭に時刻が付く
        text = re.sub(r"^\d{4}-\d{2}-\d{2}T\S+Z ", "", line)
        if text.strip() == "NAR-EXCHANGE-BEGIN":
            inside = True
            continue
        if text.strip() == "NAR-EXCHANGE-END":
            inside = False
            continue
        parts = text.split("\t")
        if (inside or path.suffix == ".tsv") and len(parts) == len(NAR_COLUMNS):
            rows.append(parts)
    nar = pd.DataFrame(rows, columns=NAR_COLUMNS)
    if nar.empty:
        raise SystemExit(f"地方の走りが読めません: {path}")
    nar["name_key"] = nar["horse_name"].map(norm_name)
    nar["race_date"] = pd.to_datetime(nar["date"], errors="coerce")
    for col in ("field_size", "finish"):
        nar[col] = pd.to_numeric(nar[col], errors="coerce")
    nar["graded"] = nar["title"].map(lambda t: bool(re.search(r"Jpn|JPN|G[1-3]|GI", unicodedata.normalize("NFKC", t))))
    nar = nar.dropna(subset=["race_date", "finish"]).drop_duplicates(["race_id", "name_key"])
    return nar.sort_values(["name_key", "race_date"]).reset_index(drop=True)


def nar_features(rows: pd.DataFrame, nar: pd.DataFrame) -> pd.DataFrame:
    """rows（name_key, race_date, prev_jra_date）ごとに、その日より前の地方の走りだけで作る。"""
    cols = {c: np.full(len(rows), np.nan) for c in ["nar_starts_365", "nar_top3_365", "nar_graded_top3_365", "nar_last_finish_pct", "nar_last_date"]}
    for c in ("nar_starts_365", "nar_top3_365", "nar_graded_top3_365"):
        cols[c][:] = 0.0
    position = pd.Series(np.arange(len(rows)), index=rows.index)
    by_name = {k: g for k, g in nar.groupby("name_key", sort=False)}
    for key, group in rows.groupby("name_key", sort=False):
        runs = by_name.get(key)
        if runs is None:
            continue
        dates = runs["race_date"].to_numpy()
        top3 = runs["finish"].between(1, 3).to_numpy()
        graded_top3 = top3 & runs["graded"].to_numpy()
        finish_pct = (runs["finish"] / runs["field_size"]).to_numpy()
        cum_top3 = np.concatenate([[0], np.cumsum(top3)])
        cum_graded = np.concatenate([[0], np.cumsum(graded_top3)])
        current = group["race_date"].to_numpy()
        end = np.searchsorted(dates, current, side="left")
        start = np.searchsorted(dates, current - np.timedelta64(365, "D"), side="left")
        at = position.loc[group.index].to_numpy()
        cols["nar_starts_365"][at] = end - start
        cols["nar_top3_365"][at] = cum_top3[end] - cum_top3[start]
        cols["nar_graded_top3_365"][at] = cum_graded[end] - cum_graded[start]
        has = end > 0
        last = np.maximum(end - 1, 0)
        cols["nar_last_finish_pct"][at[has]] = finish_pct[last[has]]
        cols["nar_last_date"][at[has]] = dates[last[has]].astype("datetime64[D]").astype(float)
    out = pd.DataFrame(cols, index=rows.index)
    out = out.astype(float)
    current = rows["race_date"].to_numpy().astype("datetime64[D]").astype(float)
    out["nar_days_since"] = current - out["nar_last_date"]
    prev = rows["prev_jra_date"].to_numpy().astype("datetime64[D]").astype(float)
    later = out["nar_last_date"].gt(np.nan_to_num(prev, nan=-1e9))
    out["last_run_was_nar"] = later.astype(float)
    return out


def build(raw: pd.DataFrame):
    from rein_research import prepare
    from rein_research_v3 import add_v3_features
    from baken_academia.features import build_feature_frame

    x, added = add_v3_features(prepare(raw))
    base, _, _ = build_feature_frame(x)
    inherited = [c for c in x if c.startswith(("prior_", "recent3_")) or "_recent90_" in c]
    inherited += ["expected_front_count", "relative_early"]
    names = list(dict.fromkeys(inherited + added))
    frame = pd.concat([base, x[names]], axis=1)
    x["wet_for_role"] = x["going"].isin(["重", "不良"]).astype(int)
    x["placed_for_wet_role"] = pd.to_numeric(x["finish_position"], errors="coerce").between(1, 3).astype(float)
    wet = x.groupby(["horse_id", "wet_for_role"], observed=True, dropna=False)
    x["horse_wet_prior_starts"] = wet.cumcount().astype(float)
    x["horse_wet_prior_top3_rate"] = (wet["placed_for_wet_role"].cumsum() - x["placed_for_wet_role"] + 4.5) / (x["horse_wet_prior_starts"] + 20)
    third = pd.concat([frame, x[["horse_wet_prior_starts", "horse_wet_prior_top3_rate"]]], axis=1)
    return x, frame, third


def variants(x: pd.DataFrame, frame: pd.DataFrame, nar: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    rows = pd.DataFrame({"name_key": x["horse_name"].map(norm_name), "race_date": x["race_date"]})
    rows["prev_jra_date"] = x.groupby("horse_id")["race_date"].shift(1)
    extra = nar_features(rows, nar)
    gap = frame.copy()
    if "days_since_last_start" not in gap:
        raise SystemExit("days_since_last_start が材料にありません")
    gap["days_since_last_start"] = np.fmin(gap["days_since_last_start"].to_numpy(dtype=float), extra["nar_days_since"].to_numpy())
    gap["last_run_was_nar"] = extra["last_run_was_nar"]
    full = gap.copy()
    for col in FULL_FEATURES[1:]:
        full[col] = extra[col]
    stats = {
        "rows": int(len(x)),
        "rows_with_nar_365": int(extra["nar_starts_365"].gt(0).sum()),
        "rows_last_run_nar": int(extra["last_run_was_nar"].eq(1).sum()),
        "gap_changed": int((gap["days_since_last_start"] != frame["days_since_last_start"]).sum()),
    }
    return extra, {"base": frame, "gap": gap, "full": full}, stats


def score(y: np.ndarray, p: np.ndarray) -> dict:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return {
        "n": int(len(y)),
        "logloss": float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))),
        "brier": float(np.mean((p - y) ** 2)),
        "auc": float(roc_auc_score(y, p)) if 0 < y.sum() < len(y) else None,
        "mean_p": float(p.mean()), "rate": float(y.mean()),
    }


def top_pick(x: pd.DataFrame, p: np.ndarray, mask: pd.Series, position: int) -> float:
    d = pd.DataFrame({"race": x.loc[mask, "race_id"].to_numpy(), "p": p, "hit": pd.to_numeric(x.loc[mask, "finish_position"], errors="coerce").eq(position).to_numpy()})
    best = d.loc[d.groupby("race")["p"].idxmax()]
    return float(best["hit"].mean())


def run(x, frames: dict, third_extra: pd.DataFrame, extra: pd.DataFrame) -> dict:
    flat = x["surface"].isin(["芝", "ダート"])
    nar_recent = extra["nar_starts_365"].gt(0)
    results: dict = {}
    for label, start, end in SPLITS:
        train = x["race_date"].lt(start) & flat
        test = x["race_date"].ge(start) & x["race_date"].lt(end) & flat
        if test.sum() == 0:
            continue
        for role, position in (("first", 1), ("second", 2), ("third", 3)):
            y = pd.to_numeric(x["finish_position"], errors="coerce").eq(position)
            for name, frame in frames.items():
                use = pd.concat([frame, third_extra], axis=1) if role == "third" else frame
                print(f"[fit] {label} {role} {name}", flush=True)
                model = lgb.LGBMClassifier(
                    n_estimators=650, learning_rate=.03, num_leaves=15, min_child_samples=250,
                    feature_fraction=.8, bagging_fraction=.9, bagging_freq=1, reg_lambda=8,
                    n_jobs=4, verbosity=-1, random_state=900 + position,
                )
                model.fit(use.loc[train], y.loc[train])
                p = model.predict_proba(use.loc[test])[:, 1]
                yt = y.loc[test].to_numpy().astype(float)
                sub = nar_recent.loc[test].to_numpy()
                entry = {"all": score(yt, p), "nar_recent": score(yt[sub], p[sub]) if sub.sum() else None,
                         "top_pick_hit": top_pick(x, p, test, position)}
                if name != "base":
                    gain = model.booster_.feature_importance("gain")
                    imp = dict(zip(use.columns, gain / max(gain.sum(), 1)))
                    entry["importance_share"] = {c: round(float(imp.get(c, 0)), 5) for c in ["days_since_last_start", *FULL_FEATURES] if c in imp}
                results.setdefault(label, {}).setdefault(role, {})[name] = entry
    return results


def summary(stats: dict, results: dict, matched: dict) -> str:
    lines = ["# 地方の走りを着順モデルに足す検証", "",
             f"- 中央の出走 {stats['rows']:,} 件のうち、直近1年に地方の走りがあるもの {stats['rows_with_nar_365']:,} 件、前走が地方 {stats['rows_last_run_nar']:,} 件、前走からの日数が変わるもの {stats['gap_changed']:,} 件",
             f"- 地方の走り {matched['nar_runs']:,} 件・{matched['nar_horses']:,} 頭のうち、中央の履歴と馬名で結びついた馬 {matched['matched_horses']:,} 頭", "",
             "数字は改善率（基準＝いまの材料に対して logloss がどれだけ下がったか、＋が良い）。地方組＝直近1年に地方の走りがある馬だけ。", ""]
    for label, roles in results.items():
        lines.append(f"## {label}")
        lines.append("| 役割 | 版 | logloss 全体 | 改善 | 地方組 logloss | 改善 | 本命の的中 |")
        lines.append("|---|---|---|---|---|---|---|")
        for role, by in roles.items():
            base = by["base"]
            for name, e in by.items():
                g_all = (base["all"]["logloss"] - e["all"]["logloss"]) / base["all"]["logloss"] * 100
                if e["nar_recent"] and base["nar_recent"]:
                    g_sub = (base["nar_recent"]["logloss"] - e["nar_recent"]["logloss"]) / base["nar_recent"]["logloss"] * 100
                    sub = f"{e['nar_recent']['logloss']:.4f}"
                else:
                    g_sub, sub = float("nan"), "-"
                lines.append(f"| {role} | {name} | {e['all']['logloss']:.5f} | {g_all:+.2f}% | {sub} | {g_sub:+.2f}% | {e['top_pick_hit']*100:.2f}% |")
        lines.append("")
    return "\n".join(lines)


def main() -> None:
    history = Path(os.environ.get("REIN_HISTORY_PATH", "data/raw/jra/races-2019-2026.parquet"))
    nar_path = Path(os.environ.get("REIN_NAR_RUNS_PATH", ".dataset/nar-exchange-log.txt"))
    raw = pd.read_parquet(history)
    raw["race_id"] = raw["race_id"].astype(str)
    if "horse_name" not in raw:
        raise SystemExit("中央の履歴に馬名がありません。地方の走りと結びつけられません")
    nar = read_nar_runs(nar_path)
    print(f"[nar] {len(nar):,} runs {nar['race_date'].min()}〜{nar['race_date'].max()}", flush=True)
    x, frame, third = build(raw)
    third_extra = third[["horse_wet_prior_starts", "horse_wet_prior_top3_rate"]]
    extra, frames, stats = variants(x, frame, nar)
    jra_names = set(x["horse_name"].map(norm_name))
    matched = {"nar_runs": int(len(nar)), "nar_horses": int(nar["name_key"].nunique()),
               "matched_horses": int(len(set(nar["name_key"]) & jra_names))}
    print("[stats]", stats, matched, flush=True)
    results = run(x, frames, third_extra, extra)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "result.json").write_text(json.dumps({"stats": stats, "matched": matched, "results": results}, ensure_ascii=False, indent=2))
    text = summary(stats, results, matched)
    (OUT / "summary.md").write_text(text)
    print(text, flush=True)


if __name__ == "__main__":
    main()
