"""千歳市の事業抽出と公開データの検査。外部通信・PDF不要。"""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import extract


DATA = Path(__file__).resolve().parents[2] / "site/data/chitose/budget-projects/2026.json"


def sheets(page, text):
    return {i: text if i == page else "" for i in range(10, 36)}


class Parser(unittest.TestCase):
    pair = "☆水道事業繰出金【増額】(R7:65,271→R8:97,631)"

    def test_pair_matches_whole_name_and_year_order(self):
        text = "☆下水道事業繰出金【増額】(R7:1,064,111→R8:1,140,913)\n" + self.pair
        self.assertEqual(extract.pair(sheets(21, text), "水道事業繰出金"), (97631, 65271, 21))

    def test_ambiguous_wrong_direction_or_malformed_pair(self):
        for row in (self.pair + "\n" + self.pair, self.pair.replace("R8", "R9"),
                    self.pair.replace("増額", "減額"), self.pair.replace("97,631", "9,76,31"),
                    self.pair.replace("☆", "☆下")):
            with self.subTest(row=row), self.assertRaises(ValueError):
                extract.pair(sheets(21, row), "水道事業繰出金")

    def test_investment_uses_project_total(self):
        text = "    道路整備費  橋梁長寿命化対策事業費  ○  25,684   14,300   1,210"
        name = "橋梁長寿命化対策事業費"
        self.assertEqual(extract.investment(sheets(28, text), name), (25684, 28))
        self.assertIsNone(extract.investment(sheets(28, text), "長寿命化対策事業費"))
        with self.assertRaises(ValueError):
            extract.investment(sheets(28, text + "\n" + text), name)

    def test_main_table_rejects_duplicates(self):
        row = " 4   ◇    給食提供業務経費      1,031,125"
        self.assertEqual(extract.policy_table(sheets(11, row)), {"給食提供業務経費": (1031125, 11)})
        with self.assertRaises(ValueError):
            extract.policy_table({10: row, 11: row})

    def test_unreviewed_file_pauses_before_parsing(self):
        with TemporaryDirectory() as folder:
            path = Path(folder, "new.pdf")
            path.write_bytes(b"%PDF-1.7")
            with self.assertRaisesRegex(ValueError, "差分"):
                extract.read_pdf(path, 2026)

    def test_check_does_not_change_output(self):
        with TemporaryDirectory() as folder:
            output = Path(folder, "data", "projects.json")
            extract.save({"year": 2026}, output, False)
            content = output.read_bytes()
            extract.save({"year": 2026}, output, True)
            with self.assertRaisesRegex(ValueError, "生成差分"):
                extract.save({"year": 2027}, output, True)
            self.assertEqual(output.read_bytes(), content)


class PublishedData(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(DATA.read_text(encoding="utf-8"))
        self.rows = self.data["projects"]
        self.items = {row["id"]: row for row in self.rows}

    def test_contract_and_fiscal_year(self):
        extract.validate(self.rows)
        self.assertEqual((self.data["city"], self.data["year"]), ("chitose", 2026))
        self.assertEqual(sum(row["previous"] is not None for row in self.rows), 129)
        self.assertEqual(sum(bool(row["reason"]) for row in self.rows), 85)

    def test_full_cost_vs_partial_expense(self):
        self.assertEqual(self.items["school-center"]["scope"], "目")
        self.assertEqual(self.items["school-food"]["scope"], "内訳")
        self.assertEqual(self.items["school-food"]["amount"], 611948)
        self.assertEqual(self.items["school-lunch"]["amount"], 1031125)
        self.assertEqual(self.items["school-center"]["amount"], 1060593)
        self.assertEqual(self.items["school-center"]["previous"], 996423)
        self.assertEqual(self.items["zero-carbon"]["amount"], 7066)
        self.assertEqual(self.items["zero-carbon"]["previous"], 3579)
        self.assertIsNone(self.items["osatsu"]["previous"])

    def test_breakdown_excludes_double_counting(self):
        self.items["school-lunch"]["amount"] += self.items["school-food"]["amount"]
        with self.assertRaisesRegex(ValueError, "4事業"):
            extract.validate(self.rows)

    def test_reject_unreviewed_change_or_source(self):
        for field, value in (("previous", None), ("id", "school-center"), ("scope", "不明"),
                             ("amount", -1), ("sources", [extract.pdf(2026, 0)])):
            with self.subTest(field=field), self.assertRaises(ValueError):
                extract.validate([dict(row, **{field: value}) if row["id"] == "perinatal" else row
                                  for row in self.rows])


if __name__ == "__main__":
    unittest.main()
