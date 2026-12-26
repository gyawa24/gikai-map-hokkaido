import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import supplements as s


class Supplements(unittest.TestCase):
    # 架空の議案。事業の金額と説明の中の総額は全てテスト用。
    body = (
        "議案第１号は、令和８年度千歳市一般会計補正予算（第４回）であります。"
        "歳入歳出予算の総額に、それぞれ3億1,100万4,000円を追加し、"
        "歳入歳出予算の総額を、それぞれ630億7,070万3,000円としようとするものであります。"
        "歳入歳出補正予算事項別明細書の歳出8、9ページをお開きください。"
        "次に、2目公園緑地費に830万円の追加は、市内公園整備事業費であり、予算を追加します。"
        "以上、歳出に3億1,100万4,000円を追加し、歳出合計を630億7,070万3,000円としようとするものであります。"
        "議案第2号は、令和8年度千歳市介護保険特別会計補正予算(第2回)であります。"
        "次に、市内公園整備事業費から222万円の減額は、事業見直しのためです。"
    )
    record = (1, 999, 2, 73, "2026-09-10", 1, "digest")
    parks = dict(id="parks", scope="事業", name="市内公園整備事業費", amount=118020, previous=107350)
    detail = "次に、市内公園整備事業費に830万円の追加は、遊具更新のためです。"

    def test_yen(self):
        self.assertEqual(s.amount("1億2,345万6,000円"), 123456000)
        self.assertEqual(s.amount("1,047万円"), 10470000)
        self.assertEqual(s.amount("2,000円"), 2000)
        for value in ["0円", "円", "3,21万円", "1000", "900円", "3,000万円増", "10000万円", "1万千円", "1万円億"]:
            self.assertIsNone(s.amount(value))

    def test_total_checks_and_account_boundary(self):
        key, bill, detail = s.expenditure(s.normalize(self.body))
        self.assertEqual((key, bill), ((2026, 4), 1))
        self.assertNotIn("222万円", detail)
        self.assertEqual(s.single_delta(self.parks["name"], detail), 8_300_000)
        for old, new in [("3億1,100", "3億1,131"), ("630億", "629億"), ("を追加", "を減額"),
                         ("一般会計", "特別会計"), ("歳出合計を", "歳入合計を")]:
            self.assertIsNone(s.expenditure(s.normalize(self.body.replace(old, new, 1))))
        self.assertIsNone(s.expenditure(s.normalize(self.body * 2)))

    def test_ambiguous_changes_and_financing(self):
        name = self.parks["name"]
        for value in [self.detail * 2, self.detail.replace("に830", "から830"),
                      self.detail.replace("830", "8,30"), self.detail.replace("遊具", "財源内訳"),
                      self.detail.replace("公園", "公園等"), self.detail.replace(name, "新" + name),
                      self.detail.replace("遊具", "繰越"), self.detail.replace("遊具", "他事業に10万円の追加と遊具")]:
            self.assertIsNone(s.single_delta(name, value), value)
        self.assertIsNone(s.single_delta("水道事業繰出金", "次に、下水道事業繰出金に10万円の追加は、追加分。"))
        self.assertEqual(s.single_delta(name, self.detail.replace("に830万円の追加", "から830万円の減額")), -8300000)

    def test_funding_and_overlapping_totals(self):
        projects = json.loads((s.ROOT / "data/chitose/budget-projects/2026.json").read_text())["projects"]
        events = s.build(projects)
        self.assertEqual(len(events), 40)
        self.assertEqual(sum(map(len, events.values())), 41)
        finance, listed = events["osatsu"]
        self.assertEqual((finance["kind"], finance["number"]), ("funding", 2))
        self.assertEqual((listed["kind"], listed["number"], listed["listedYen"]), ("listed", 4, 49799000))
        self.assertIsNone(listed["deltaYen"])
        self.assertEqual(listed["sources"][0]["url"], s.NEWSLETTER + "#page=2")
        self.assertEqual(events["housing"][0]["kind"], "funding")
        self.assertIsNone(events["housing"][0]["deltaYen"])
        self.assertEqual(events["autonomous-bus"][0]["deltaYen"], -183480000)
        self.assertEqual(events["school-center"][0]["deltaYen"], 30210000)
        self.assertEqual(events["school-ict"][0]["deltaYen"], 43352000)
        self.assertEqual(events["bus"][0]["year"], 2025)
        self.assertIn("view_years=2026", events["bus"][0]["sources"][0]["url"])
        self.assertTrue(events["bus"][0]["sources"][1]["url"].endswith("/578/records/2#minute-2-83"))
        with patch.object(s, "reports", return_value=[]), self.assertRaises(ValueError):
            s.build(projects, Path("missing"))

    def test_only_unique_and_new_matches(self):
        row = ((2026, 4), self.record, self.detail)
        with patch.object(s, "reports", return_value=[row, row]):
            self.assertEqual(s.candidates([self.parks], None), [])
        with patch.object(s, "reports", return_value=[row]):
            for projects in [[self.parks, {**self.parks, "id": "other"}], [{**self.parks, "scope": "内訳"}]]:
                self.assertEqual(s.candidates(projects, None)[0]["events"], {})
        with patch.object(s, "reports", return_value=[((2026, 2), self.record, self.detail)]):
            self.assertEqual(s.candidates([self.parks], None), [])
            self.assertIn("parks", s.candidates([self.parks], None, include_reviewed=True)[0]["events"])

    def test_new_meeting_page_and_speaker(self):
        entry = dict(council_id=999, name="第3回定例会", file="999.json", year="2026",
                     type_label="全会議 > 本会議 > 定例会", schedule_count=1,
                     start_date="2026-09-10", end_date="2026-09-30")
        speech = dict(minute_id=73, title="山田総務部長", minute_type="◎答弁", text=self.body)
        schedule = dict(schedule_id=2, name="09月10日－01号", minutes=[
            dict(minute_id=72, title="市長", minute_type="◎答弁", text="あ" * 23000), speech,
            dict(minute_id=75, title="市長", minute_type="◎答弁", text="あ" * 1600)])
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root/"index.json").write_text(json.dumps([entry]))
            for role in ["山田総務部長", "田中委員長"]:
                speech["title"] = role
                (root/"999.json").write_text(json.dumps(dict(**entry, schedules=[schedule])))
                reports = s.candidates([self.parks], root)
                if role == "田中委員長":
                    self.assertEqual(reports, [])
                    continue
                self.assertEqual(len(reports), 1)
                event = reports[0]["events"]["parks"]
                self.assertEqual(event["deltaYen"], 8300000)
                self.assertEqual(event["bill"], 1)
                self.assertEqual(reports[0]["council"], 999)
                self.assertTrue(event["sources"][1]["url"].endswith("/999/records/2#minute-2-73"))
