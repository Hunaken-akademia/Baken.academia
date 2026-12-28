import sys
import unittest
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
from rein_core import rotation_facts  # noqa: E402


def history(rows):
    frame = pd.DataFrame(rows, columns=["race_date", "surface", "race_class", "finish_position"])
    frame["race_date"] = pd.to_datetime(frame["race_date"])
    return frame


RACE = {"race_date": "2026-12-27", "surface": "ダート", "race_class": "2勝クラス"}


class RotationFactsTest(unittest.TestCase):
    def test_layoff_class_rise_and_first_dirt(self):
        facts = rotation_facts(history([["2026-01-10", "芝", "未勝利", 3], ["2026-05-30", "芝", "1勝クラス", 1]]), RACE)
        self.assertEqual(facts, {"last_date": "2026-05-30", "days": 211, "days_before_last": 140,
                                 "last_finish": 1, "class_up": True, "first_dirt": True})

    def test_jump_races_are_not_the_previous_start(self):
        facts = rotation_facts(history([["2026-11-01", "ダート", "2勝クラス", 2], ["2026-12-06", "障害", "オープン", 5]]), RACE)
        self.assertEqual((facts["last_date"], facts["days"], facts["last_finish"], facts["class_up"], facts["first_dirt"]),
                         ("2026-11-01", 56, 2, False, False))
        self.assertIsNone(facts["days_before_last"])

    def test_no_history_or_jump_race(self):
        self.assertIsNone(rotation_facts(history([]), RACE))
        self.assertIsNone(rotation_facts(history([["2026-11-01", "ダート", "2勝クラス", 2]]), {**RACE, "surface": "障害"}))

    def test_unfinished_previous_start(self):
        facts = rotation_facts(history([["2026-11-01", "ダート", "2勝クラス", None]]), RACE)
        self.assertIsNone(facts["last_finish"])


if __name__ == "__main__":
    unittest.main()
