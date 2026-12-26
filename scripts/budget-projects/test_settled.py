"""市公開版決算書の対応関係、単位、ページと独立した合計を点検。"""
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import settled
import supplements


PROJECTS = Path(__file__).resolve().parents[2] / 'data/chitose/budget-projects/2026.json'


class Settlement(unittest.TestCase):
    def setUp(self):
        self.items = json.loads(PROJECTS.read_text(encoding='utf8'))['projects']
        self.rows = settled.build(self.items)

    def test_coverage_and_scope(self):
        self.assertEqual(len(self.rows), 123)
        for key, expected in [('finalBudgetYen', 98), ('carryoverYen', 11), ('amendmentTotalYen', 5)]:
            self.assertEqual(sum(key in row for row in self.rows.values()), expected)
        for row in self.rows.values():
            self.assertEqual((row['year'], row['sourceType']), (2025, 'settlement'))
            self.assertIs(type(row['spentYen']), int)
            self.assertTrue(row['sources'])
            for link in row['sources']:
                books = [settled.BOOK]
                if 'incomingYen' in row:
                    books.append(settled.PREVIOUS_BOOK)
                self.assertTrue(any(link['url'].startswith(book + '#page=') for book in books))
        # 評価表の千円単位の0や未掲載事業を、決算書の0円とみなさない。
        for code in ('housing-access', 'shukubai-care', 'osatsu', 'flu', 'pneumonia'):
            self.assertNotIn(code, self.rows)

    def test_year_total_and_final_budget_are_distinct(self):
        center = self.rows['school-center']
        lunch = self.rows['school-lunch']
        self.assertEqual(center['amendmentTotalYen'], 30210000)
        self.assertEqual(center['finalBudgetYen'], 1026633000)
        self.assertEqual(center['spentYen'], 1011332326)
        self.assertEqual(center['carryoverYen'], 0)
        self.assertEqual(lunch['finalBudgetYen'], 983974000)
        self.assertEqual(954624000 + 30210000 - lunch['finalBudgetYen'], 860000)
        self.assertNotIn('amendmentTotalYen', lunch)
        self.assertEqual(self.rows['school-food']['spentYen'], 564591011)
        self.assertNotIn('finalBudgetYen', self.rows['school-food'])

    def test_carry_is_neither_spending_nor_an_amendment(self):
        bridge = self.rows['bridge']
        self.assertEqual(bridge['finalBudgetYen'], 1002993000)
        self.assertEqual(bridge['spentYen'], 110160000)
        self.assertEqual(bridge['carryoverYen'], 885980000)
        self.assertNotIn('amendmentTotalYen', bridge)
        self.assertEqual(self.rows['roads']['carryoverYen'], 128893000)
        self.assertEqual(self.rows['street-29']['carryoverYen'], 38409000)
        self.assertNotIn('carryoverYen', self.rows['street-led'])

    def test_carry_in_and_carry_out_are_different(self):
        amounts = {'bibi': (477, 2372000000), 'roads': (487, 159450000),
                   'bridge': (489, 19615000), 'primary-work': (501, 246853000),
                   'school-cooling': (505, 190916000)}
        self.assertEqual({code for code, r in self.rows.items() if 'incomingYen' in r}, amounts.keys())
        for code, (page, value) in amounts.items():
            row = self.rows[code]
            self.assertEqual(row['incomingYen'], value)
            self.assertEqual([s['url'] for s in row['sources'][-2:]],
                             [f'{settled.PREVIOUS_BOOK}#page={n}' for n in (page, page+1)])
        self.assertEqual(self.rows['bridge']['carryoverYen'], 885980000)
        self.assertNotIn('carryoverYen', self.rows['school-cooling'])

    def test_incoming_matches_prior_report_independently_of_residuals(self):
        prior = {item['id']: item['previous'] for item in self.items}
        amounts = {code: delta for code, delta, *_ in supplements.DETAILS[2025, 7]}
        gaps = {'bridge': 4728000, 'primary-work': -3278000}
        for code in settled.INCOMING:
            row = self.rows[code]
            expected = (prior[code] + amounts[code]) * 1000 + row['incomingYen']
            self.assertEqual(row['finalBudgetYen'] - expected, gaps.get(code, 0))
            if code in gaps:
                self.assertIn('差額の理由は未確認', row['note'])

    def test_reject_wrong_incoming_amount_or_page(self):
        for pair in ((488, 19615000), (489, -1), (489, 19615000000)):
            with patch.dict(settled.INCOMING, bridge=pair), self.assertRaisesRegex(ValueError, '前年度から'):
                settled.build(self.items)

    def test_duplicate_amount_is_not_a_match(self):
        # 461頁にある同額の消防負担金を避け、495頁の街路灯維持整備事業費を使う。
        street = self.rows['street-light']
        self.assertEqual(street['spentYen'], 1254000)
        self.assertEqual(street['finalBudgetYen'], 1500000)
        self.assertEqual(street['sources'][0]['url'], settled.BOOK + '#page=495')
        for code in ('smart-farm', 'university-aid'):
            self.assertNotIn('finalBudgetYen', self.rows[code])

    def test_breakdowns(self):
        self.assertEqual(self.rows['school-ict']['spentYen'], 189737456 + 74308715)
        self.assertEqual(self.rows['school-ict']['finalBudgetYen'], 297031000)
        self.assertEqual(self.rows['festivals']['spentYen'], 12800000)
        self.assertEqual(self.rows['day-care']['spentYen'], 851856482)
        self.assertEqual(self.rows['day-care']['sources'][1]['url'], settled.BOOK + '#page=414')

    def test_reject_duplicate_or_changed_scope(self):
        with self.assertRaisesRegex(ValueError, '重複'):
            settled.build(self.items + [self.items[0]])
        for edit in [dict(name='異なる事業'), dict(previous=None), dict(scope='内訳')]:
            with self.subTest(edit=edit), self.assertRaises(ValueError):
                settled.build([{**p, **edit} if p['id'] == 'bridge' else p for p in self.items])

    def test_mismatched_totals_and_pages_are_rejected(self):
        for before, after in [('1011332326', '1011332325'), ('971376103', '971376102'),
                              ('495 1500000', '494 1500000')]:
            with self.subTest(before=before), patch.object(settled, 'ROWS', settled.ROWS.replace(before, after)):
                with self.assertRaises(ValueError):
                    settled.build(self.items)


if __name__ == '__main__':
    unittest.main()
