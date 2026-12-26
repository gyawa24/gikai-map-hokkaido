"""清水町の開催情報だけを検査する。外部通信や本番データ書き換えは行わない。"""
import io
import json
import os
from contextlib import redirect_stdout
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import shimizu_facts as facts


class ShimizuFactsTest(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 12, 26)
        self.title = "令和8年第1回清水町議会臨時会（2月4日） 議事日程表"
        self.year = facts.BASE + "8/"
        self.url = facts.BASE + "details/8124.html"
        self.pages = {
            facts.BASE: '<a href="8/">令和８年</a>',
            self.year: f'<a href="{self.url}">{self.title}</a>',
            self.url: (
                f'<div class="page-title">{self.title}</div><p>令和８年２月４日</p>'
                '<p>○議長（仮）会議録署名議員の指名。</p>'
                '<p>○議長（仮）令和８年第１回清水町議会臨時会を閉会します。</p>'
                '<div class="inquiry-box">問い合わせ先</div>'
            ),
        }
        self.calls = []

    def get(self, url):
        self.calls.append(url)
        return self.pages[url]

    def check(self, ids=None):
        return facts.double_check(self.get, {2026}, ids or set(), self.today)

    def test_two_pass_facts_only(self):
        self.assertEqual(self.check(), [{
            "council_id": 20262001, "name": "令和8年第1回臨時会",
            "dates": ["2026-02-04"], "schedule_count": 1,
        }])
        self.assertEqual(self.calls, [facts.BASE, self.year, self.url] * 2)

    def test_known_and_duplicate_are_skipped(self):
        self.pages[self.year] *= 2
        self.assertEqual(self.check({20262001}), [])
        self.assertNotIn(self.url, self.calls)

    def test_schedule_without_record_and_foreign_links_are_held(self):
        original = self.pages[self.url]
        for fragment in [original.replace("閉会", "休憩"), original.replace("２月", "３月")]:
            self.pages[self.url] = fragment
            with self.assertRaises(ValueError):
                self.check()
        self.pages[self.year] = self.pages[self.year].replace(self.url, "https://example.invalid/x")
        with self.assertRaises(ValueError):
            self.check()

    def test_two_parts_one_day_and_duplicate_link(self):
        def link(file):
            return f'<p>令和8年2月4日【<a href="{file}">当日の全会議録へ</a>】</p>'
        self.pages[self.url] = (
            f'<div class="page-title">{self.title}</div>'
            + link("21.html") + link("21.html#part") + link("21_2.html")
        )
        row, = self.check()
        self.assertEqual((row["dates"], row["schedule_count"]), (["2026-02-04"], 2))

    def test_2025_january_exception_is_scoped(self):
        title = "令和7年第1回清水町議会臨時会（1月22日） 議事日程表"
        body = (f'<div class="page-title">{title}</div><p>令和7年1月22日</p>'
                '<p>〇議長(仮)会議録署名議員の指名。</p>'
                '<p>〇議長(仮)令和７年第１回清水町臨時会を閉会します。</p>')
        def detect(day):
            return facts.meeting(20252001, facts.plain(title.replace("22日", day)),
                                 self.url, body.replace("22日", day), self.today)
        self.assertEqual(detect("22日")["dates"], ["2025-01-22"])
        with self.assertRaises(ValueError):
            detect("23日")

    def test_no_result_on_conflict(self):
        def unstable(url):
            if url == self.url and url in self.calls:
                return f'<div class="page-title">{self.title}</div>' + "".join(
                    f'<p>令和8年2月4日<a href="{i}.html">当日の全会議録</a></p>' for i in [1, 2])
            return self.get(url)
        with self.assertRaises(ValueError):
            facts.double_check(unstable, {2026}, set(), self.today)

    def test_unknown_year_target_held(self):
        self.pages[facts.BASE] = '<a href="7/">令和8年</a>'
        with self.assertRaises(ValueError):
            self.check()
        self.assertEqual(self.calls, [facts.BASE])

    def test_failure_log_does_not_include_response(self):
        with TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()) as out:
            summary = Path(tmp) / "summary.md"
            with patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}), \
                    patch.object(facts, "published", side_effect=ValueError("private-marker")):
                facts.main()
            self.assertIn("保留", summary.read_text())
            self.assertNotIn("private-marker", out.getvalue() + summary.read_text())

    def test_public_data_is_separate_and_has_no_free_text(self):
        facts.published(facts.ROOT)
        rows = json.loads((facts.ROOT / "data/shimizu/meeting-facts.json").read_bytes())
        self.assertEqual(len(rows), 14)
        self.assertEqual(sum(len(r["dates"]) for r in rows), 27)
        self.assertEqual(sum(r["schedule_count"] for r in rows), 28)
        for r in rows:
            self.assertEqual(set(r), {"council_id", "name", "dates", "schedule_count"})
            year, code = divmod(r["council_id"], 10000)
            kind = {1: "定例会", 2: "臨時会"}[code // 1000]
            self.assertEqual(r["name"], f"令和{year-2018}年第{code%1000}回{kind}")
            self.assertIs(type(r["schedule_count"]), int)
            self.assertGreaterEqual(r["schedule_count"], len(r["dates"]))
            self.assertEqual(r["dates"], sorted(set(r["dates"])))
            for d in r["dates"]:
                self.assertRegex(d, r"^\d{4}-\d{2}-\d{2}$")
                self.assertEqual(date.fromisoformat(d).year, year)


if __name__ == "__main__":
    unittest.main()
