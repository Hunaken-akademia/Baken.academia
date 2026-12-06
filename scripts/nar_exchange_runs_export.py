"""中央所属馬の地方での走り（交流重賞など）を、地方の8年分の保存結果から取り出してログに出す。

出力はタブ区切り（ログの NAR-EXCHANGE-BEGIN〜END の間）。Supabase の rein_nar_runs に入れて、
中央のレース画面の近走・通過順に使う（rein-web/lib/nar-exchange-runs.ts）。
"""
from __future__ import annotations
import re
import sys
from pathlib import Path
import pandas as pd

JRA = re.compile(r"JRA|ＪＲＡ|美浦|栗東|中央")
COLUMNS = ["race_date", "racecourse", "baba_code", "race_no", "race_name", "surface", "distance_m", "direction",
           "finish_position", "horse_name", "horse_number", "affiliation", "corner_positions", "jockey_name", "popularity"]


def clean(value) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    return re.sub(r"[\t\r\n]+", " ", str(value)).strip()


def load(root: Path) -> pd.DataFrame:
    frames = []
    for path in sorted(root.rglob("*.parquet")):
        frame = pd.read_parquet(path)
        frames.append(frame[[c for c in COLUMNS if c in frame.columns]])
    if not frames:
        raise SystemExit("No NAR parquet found")
    data = pd.concat(frames, ignore_index=True)
    return data.drop_duplicates(["race_date", "baba_code", "race_no", "horse_name"], keep="last")


def export(data: pd.DataFrame, out=sys.stdout) -> int:
    data = data.copy()
    data["race_key"] = data["race_date"].astype(str) + "|" + data["baba_code"].astype(str) + "|" + data["race_no"].astype(str)
    field = data.groupby("race_key")["horse_name"].transform("count")
    jra = data["affiliation"].fillna("").astype(str).str.contains(JRA)
    picked = data.loc[jra & data["finish_position"].notna()].copy()
    picked["field_size"] = field[picked.index]
    print("NAR-EXCHANGE-BEGIN", file=out)
    count = 0
    for r in picked.sort_values(["race_date", "baba_code", "race_no"]).itertuples():
        date = str(r.race_date)[:10]
        race_id = date.replace("-", "") + str(int(r.baba_code)).zfill(2) + str(int(r.race_no)).zfill(2)
        title = f"{clean(r.racecourse)} {int(r.race_no)}R {clean(r.race_name)}"
        course = f"{clean(r.surface)}{'' if pd.isna(r.distance_m) else int(r.distance_m)}m {clean(r.direction)}".strip()
        corners = clean(getattr(r, "corner_positions", "")).replace("ー", "-")
        if not re.fullmatch(r"\d{1,2}(?:-\d{1,2}){0,3}", corners):
            corners = ""
        print("\t".join([race_id, clean(r.horse_name), date, title, course, str(int(r.field_size)),
                         str(int(r.finish_position)), "" if pd.isna(getattr(r, "popularity", None)) else str(int(r.popularity)),
                         corners, clean(getattr(r, "jockey_name", "")).replace(" ", "")]), file=out)
        count += 1
    print("NAR-EXCHANGE-END", file=out)
    return count


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".nar-dataset")
    data = load(root)
    print("columns", list(data.columns))
    print("rows", len(data), "dates", data["race_date"].min(), data["race_date"].max())
    print("affiliation top", data["affiliation"].fillna("").astype(str).value_counts().head(25).to_dict())
    sample = data.loc[data["affiliation"].fillna("").astype(str).str.contains(JRA)].head(3)
    print("sample", sample.to_dict("records"))
    print("exported", export(data))
