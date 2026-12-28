import json
import unittest

from baken_academia.jra_backfill import (
    parse_all_results_cname,
    parse_event_cnames,
    parse_current_year_month,
    parse_month_checksums,
    parse_results_page,
)


class JraBackfillTest(unittest.TestCase):
    def test_discovers_navigation_cnames(self) -> None:
        page = b'''<script>objParam["2609"]="BA"; var yearMonth = "202609";</script>
        <a onclick="return doAction('/JRADB/accessS.html', 'pw01srl10062026040420260913/75');">day</a>
        <a onclick="return doAction('/JRADB/accessS.html', 'pw01ses10062026040420260913/7E');">all</a>'''
        self.assertEqual(parse_month_checksums(page), {"2609": "BA"})
        self.assertEqual(parse_current_year_month(page), 202609)
        self.assertEqual(parse_event_cnames(page), ["pw01srl10062026040420260913/75"])
        self.assertEqual(parse_all_results_cname(page), "pw01ses10062026040420260913/7E")

    def test_today_and_history_navigation_are_both_recognized(self):
        page = b"<a onclick=\"doAction('/JRADB/accessS.html','pw01srl00062026040920260927/D1')\">today</a><a onclick=\"doAction('/JRADB/accessS.html','pw01ses01062026040920260927/E2')\">results</a>"
        self.assertEqual(parse_event_cnames(page), ['pw01srl00062026040920260927/D1'])
        self.assertEqual(parse_all_results_cname(page), 'pw01ses01062026040920260927/E2')

    def test_parses_runner_and_race_fields(self) -> None:
        page = '''<!doctype html><html><body>
        <div class="race_result_unit" id="race_result_2R">
          <table class="basic narrow-xy striped">
            <caption>
              <div class="race_header"><div class="date_line"><div class="cell date">2026年9月13日（日曜） 4回中山4日</div><div class="cell time"><strong>10時35分</strong></div><li class="weather"><span class="cap">天候</span><span class="txt">曇</span></li><li class="turf"><span class="cap">芝</span><span class="txt">重</span></li></div>
              <div class="race_title"><span class="race_name">2歳未勝利</span><div class="cell category">2歳</div><div class="cell class">未勝利</div><div class="cell rule">（混合）</div><div class="cell weight">馬齢</div><div class="cell course">コース：2,000メートル（芝・右）</div></div></div>
            </caption>
            <tbody><tr><td class="place">1</td><td class="waku"><img alt="枠4青"></td><td class="num">4</td><td class="horse"><a href="/JRADB/accessU.html?CNAME=pw01dud102021109096/DA">モナコブル</a><img alt="ブリンカー着用"></td><td class="age">牡5</td><td class="weight">57.0</td><td class="jockey"><a onclick="doAction('/JRADB/accessK.html','pw04kmk001069/9C')">騎手</a></td><td class="time">2:01.2</td><td class="margin"></td><td class="corner"><li>3</li><li>2</li></td><td class="f_time">12.1</td><td class="h_weight">470<span>(+2)</span></td><td class="trainer"><a onclick="doAction('/JRADB/accessC.html','pw05cmk001051/14')">調教師</a></td><td class="pop">2</td></tr></tbody>
          </table>
          <table class="basic narrow"><tr><th>ハロンタイム</th><td>12.0 - 11.9</td></tr><tr><th>上り</th><td>4F 47.8 - 3F 36.0</td></tr></table>
        </div></body></html>'''.encode("cp932")
        rows = parse_results_page(page, "sample")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["race_id"], "20260913-中山-02")
        self.assertEqual(rows[0]["horse_id"], "2021109096")
        self.assertEqual(rows[0]["surface"], "芝")
        self.assertEqual(rows[0]["horse_weight_change"], 2)
        self.assertEqual(rows[0]["race_last_3f"], 36.0)
        self.assertTrue(rows[0]["blinkers"])
        link = b"<a onclick=\"doAction('/JRADB/accessK.html','pw04kmk001069/9C')\">"
        guest_page = page.replace(link + "騎手".encode("cp932") + b"</a>", "◇C.デムーロ".encode("cp932"))
        self.assertNotEqual(guest_page, page)
        guest = parse_results_page(guest_page, "no-profile-link")
        self.assertEqual((guest[0]["jockey_id"], guest[0]["jockey_name"]), (None, "C.デムーロ"))
        same_day_rows = parse_results_page(page.replace(b"pw01dud10", b"pw01dud00"), "same-day")
        self.assertEqual(same_day_rows[0]["horse_id"], "2021109096")

    def test_laps_are_found_when_the_table_is_nested_or_follows_the_race_block(self) -> None:
        def unit(no: int, laps: str, where: str) -> str:
            table = f'<div class="result_time_data"><table class="basic narrow-xy"><tr><th>ハロンタイム</th><td>{laps}</td></tr><tr><th>上り</th><td>4F 47.8 - 3F 36.{no}</td></tr></table></div>'
            return f'''<div class="race_result_unit" id="race_result_{no}R">
          <table class="basic narrow-xy striped"><caption>
            <div class="race_header"><div class="date_line"><div class="cell date">2026年9月13日（日曜） 4回中山4日</div><li class="turf"><span class="cap">芝</span><span class="txt">良</span></li></div>
            <div class="race_title"><div class="cell category">2歳</div><div class="cell class">未勝利</div><div class="cell course">コース：1,200メートル（芝・右）</div></div></div></caption>
            <tbody><tr><td class="place">1</td><td class="num">4</td><td class="horse"><a href="/JRADB/accessU.html?CNAME=pw01dud102021109096/DA">馬</a></td><td class="age">牡2</td><td class="time">1:09.2</td></tr></tbody>
          </table>{table if where == "inside" else ""}</div>{table if where == "after" else ""}'''
        page = ("<!doctype html><html><body>" + unit(1, "12.0 - 11.1 - 11.5", "inside") + unit(2, "12.3 - 11.2 - 11.6", "after") + unit(3, "12.4 - 11.3 - 11.7", "after") + "</body></html>").encode("cp932")
        rows = {row["race_no"]: row for row in parse_results_page(page, "sample")}
        self.assertEqual(json.loads(rows[1]["lap_times"]), [12.0, 11.1, 11.5])
        self.assertEqual(json.loads(rows[2]["lap_times"]), [12.3, 11.2, 11.6])
        self.assertEqual(json.loads(rows[3]["lap_times"]), [12.4, 11.3, 11.7])
        self.assertEqual([rows[n]["race_last_3f"] for n in (1, 2, 3)], [36.1, 36.2, 36.3])


if __name__ == "__main__":
    unittest.main()


class MonthBeforeFirstMeetingTest(unittest.TestCase):
    class FakeClient:
        def __init__(self, pages):
            self.pages = pages
            self.fetched = []

        async def fetch(self, cname):
            self.fetched.append(cname)
            return self.pages[cname]

    def _run(self, client, start, end=None, current=202612):
        import asyncio
        from datetime import date

        from baken_academia.jra_backfill import _month_before_first_meeting

        start = date.fromisoformat(start)
        end = date.fromisoformat(end) if end else start
        return asyncio.run(_month_before_first_meeting(client, {"2611": "AB", "2612": "CD"}, current, start, end))

    def test_early_current_month_is_empty_when_previous_month_still_parses(self):
        prev = b"<a onclick=\"doAction('/JRADB/accessS.html','pw01srl10052026050820261129/A1')\">day</a>"
        client = self.FakeClient({"pw01skl10202611/AB": prev})
        self.assertTrue(self._run(client, "2026-12-01"))
        self.assertEqual(client.fetched, ["pw01skl10202611/AB"])

    def test_parser_break_is_not_treated_as_no_meeting(self):
        client = self.FakeClient({"pw01skl10202611/AB": b"<html>changed layout</html>"})
        self.assertFalse(self._run(client, "2026-12-01"))

    def test_past_months_and_multi_month_ranges_still_fail(self):
        client = self.FakeClient({})
        self.assertFalse(self._run(client, "2026-11-03"))
        self.assertFalse(self._run(client, "2026-11-30", "2026-12-01"))
        self.assertEqual(client.fetched, [])
