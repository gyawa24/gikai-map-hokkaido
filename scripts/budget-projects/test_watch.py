import unittest
from unittest.mock import patch

import watch


class Monitor(unittest.TestCase):
    landing = '<h1>令和９年度各会計予算</h1><a href="a.pdf">令和9年度千歳市予算編成方針</a>'
    report = '<a href="' + watch.PDF + '007/043/report.pdf">令和9年度各会計予算（予算編成説明資料）</a>'
    row = '（単位：千円）\n☆給食提供業務経費【増額】（Ｒ８：1,031,125→Ｒ９：1,040,500）'
    project = dict(id='lunch', name='給食提供業務経費', amount=1031125)

    def candidates(self, text):
        return watch.candidate_pairs(text, [self.project], 2027)

    def test_policy_only(self):
        self.assertEqual(watch.annual_links(self.landing), [])

    def test_new_report(self):
        links = watch.annual_links(self.landing + self.report)
        self.assertEqual(links, [('予算編成説明資料', watch.PDF+'007/043/report.pdf')])

    def test_no_foreign_or_unexpected_link(self):
        for report in [self.report.replace('9年度', '8年度'), self.report.replace(watch.CITY, 'https://example.org'),
                       self.report.replace('report.pdf', 'report.htm'), '']:
            with self.assertRaises(ValueError):
                watch.annual_links('<h1>令和9年度各会計予算</h1>' + report)

    def test_recheck(self):
        with patch('watch.fetch', side_effect=[(self.landing + self.report).encode(), self.landing.encode()]):
            with self.assertRaisesRegex(ValueError, '不一致'):
                watch.check_next()

    def test_next_year_pair(self):
        self.assertEqual(self.candidates('\f'+self.row), {'lunch': (2, 1031125, 1040500)})

    def test_exclude_unreliable_rows(self):
        for value in ['\n'.join([self.row]*2), self.row.replace('1,031', '1,032'),
                      self.row.replace('Ｒ９', 'Ｒ７'), self.row.replace('増額', '減額'),
                      self.row.replace('提供', '配送'), self.row.replace('1,040,500', '10,4,500')]:
            self.assertEqual(self.candidates(value), {})

    def test_wrong_unit_or_different_project(self):
        for value in [self.row.replace('千円', '万円'), self.row.splitlines()[-1],
                      self.row.replace('☆給食', '☆臨時給食')]:
            self.assertEqual(self.candidates(value), {})

    def test_incomplete_sources(self):
        with patch('watch.fetch', side_effect=[{}, b'bad']):
            with self.assertRaisesRegex(ValueError, '差し替え'):
                watch.check_current(None, False)
