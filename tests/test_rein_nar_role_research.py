import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import rein_nar_role_research as m  # noqa: E402


def test_log_parse_and_point_in_time(tmp_path):
    log = tmp_path / "log.txt"
    log.write_text("\n".join([
        "2026-12-06T10:50:00.0000000Z NAR-EXCHANGE-BEGIN",
        "2026-12-06T10:50:00.0000000Z 202502050320\tミッキーファイト\t2025-02-05\t大井 11R 川崎記念(JpnI)\tダ2100m 右\t12\t1\t1\t3-3-3-3\t戸崎圭太",
        "2026-12-06T10:50:00.0000000Z 202506010311\tミッキー ファイト\t2025-06-01\t大井 11R 帝王賞(JpnI)\tダ2000m 右\t10\t4\t2\t\t",
        "2026-12-06T10:50:00.0000000Z NAR-EXCHANGE-END",
        "2026-12-06T10:50:00.0000000Z exported 2",
    ]), encoding="utf-8")
    nar = m.read_nar_runs(log)
    assert len(nar) == 2 and nar["graded"].all()
    rows = pd.DataFrame({
        "name_key": ["ミッキーファイト"] * 3,
        "race_date": pd.to_datetime(["2025-02-05", "2025-03-01", "2025-07-01"]),
        "prev_jra_date": pd.to_datetime(["2024-12-01", "2024-12-01", "2025-03-01"]),
    })
    f = m.nar_features(rows, nar)
    # 同じ日の地方の走りは使わない
    assert f.loc[0, "nar_starts_365"] == 0 and f.loc[0, "last_run_was_nar"] == 0
    assert f.loc[1, "nar_days_since"] == 24 and f.loc[1, "last_run_was_nar"] == 1
    assert f.loc[2, "nar_starts_365"] == 2 and f.loc[2, "nar_graded_top3_365"] == 1
    assert f.loc[2, "nar_last_finish_pct"] == 0.4
