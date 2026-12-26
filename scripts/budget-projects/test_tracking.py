"""市の議決欄、事業・金額の同一性、新着追加と公開保留の検査。ネットワーク不要。"""
from copy import deepcopy
from unittest.mock import patch
import unittest

import supplements
import track_votes as v
import tracking as t


class VoteTest(unittest.TestCase):
    session = '令和8年第4回定例会'
    pdf = """第４回千歳市議会定例会付議事件及び結果表
    令和８年１２月１日開会
    令和８年１２月１４日閉会
    委員会  本会議
    審査結果  議決結果
    R8.12.1 R8.12.7 R8.12.8
    議案 令和８年度千歳市一般会計補正予算に
    市長
    第１号 ついて（第５回） 補正予算特 原案可決 原案可決
    """

    def test_plenary_vote_not_committee_date(self):
        result = v.parse(self.pdf, self.session)['entries']
        self.assertEqual(result, [dict(year=2026, kind='supplement', number=5, bill=1,
                                       date='2026-12-08', page=1)])
        self.assertFalse(v.parse(self.pdf.replace('一般会計', '介護保険特別会計'), self.session)['entries'])

    def test_unconfirmed_vote_is_not_published(self):
        for old, new in [('原案可決 原案可決', '原案可決 否決'), ('原案可決 原案可決', '原案可決'),
                         ('R8.12.8', 'R8.12.18'), ('第４回千歳', '第１回千歳'),
                         ('第５回', '第０回'), ('議決結果', '審査結果')]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                v.parse(self.pdf.replace(old, new), self.session)

    def test_duplicate_or_changed_vote(self):
        items = t.read(t.VOTES)['votes']
        links = t.read(t.DATA/'decisions.json')
        item = items[self.session]
        with patch('track_votes.fetch', return_value=b'changed'), self.assertRaisesRegex(ValueError, '変更'):
            v.verify_online(items, links)
        item['entries'].append(item['entries'][0])
        with self.assertRaisesRegex(ValueError, '重複'):
            v.index_by_vote(items, links)

    def test_previous_fiscal_year_after_closing(self):
        items = t.read(t.VOTES)['votes']
        items[self.session]['entries'][0].update(year=2025, number=9)
        with self.assertRaisesRegex(ValueError, '会計年度'):
            v.index_by_vote(items, t.read(t.DATA/'decisions.json'))

    def test_missing_proof(self):
        item = t.read(t.DATA/'decisions.json')[0]
        item['pdf_links'][0]['url'] = 'https://example.org/other.pdf'
        with self.assertRaisesRegex(ValueError, 'URL'):
            v.listings([item])


class TrackingTest(unittest.TestCase):
    def setUp(self):
        self.archive = t.read(t.VOTES)
        self.votes = v.index_by_vote(self.archive['votes'], t.read(t.DATA/'decisions.json'))
        self.projects = t.read(t.DATA/'budget-projects/2026.json')['projects']

    def test_known_history(self):
        rows = t.assemble(self.projects, self.votes, supplements.build(self.projects),
                          t.settled.build(self.projects))['projects']
        current, previous = rows['school-center']
        self.assertEqual((current['year'], current['initialYen']), (2026, 1060593000))
        self.assertNotIn('settlement', current)
        self.assertEqual((previous['year'], previous['initialYen']), (2025, 996423000))
        self.assertEqual([(a['number'], a['deltaYen']) for a in previous['amendments']], [(2, 30210000)])
        closing = previous['settlement']
        self.assertEqual((closing['amendmentTotalYen'], closing['finalBudgetYen'], closing['spentYen'],
                          closing['carryoverYen']), (30210000, 1026633000, 1011332326, 0))
        self.assertEqual(previous['initialYen'] + closing['amendmentTotalYen'], closing['finalBudgetYen'])
        self.assertEqual(closing['spentYen'], sum(rows[code][1]['settlement']['spentYen']
                         for code in ('school-lunch', 'school-fee', 'school-kitchen', 'school-facilities')))
        self.assertEqual(sum(r[1]['initialYen'] is None for r in rows.values()), 21)

    def test_different_budget_year_and_session_year(self):
        vote = self.votes[2025, 'supplement', 7]
        self.assertEqual((vote['date'], vote['bill']), ('2026-03-09', 1))
        self.assertNotEqual(vote['session'], self.votes[2025, 'initial', 0]['session'])

    def test_no_inference_from_other_accounts_or_sources(self):
        row = dict(year=2025, sourceType='settlement', spentYen=12000, finalBudgetYen=12000,
                   sources=[dict(label='決算書', url=t.BOOK+'#page=355')])
        t.check_settlement(row)
        for edit in [dict(year=2026), dict(carryoverYen=1), dict(spentYen=-1),
                     dict(sourceType='evaluation'), dict(sources=[])]:
            with self.assertRaises(ValueError):
                t.check_settlement({**row, **edit})

    def test_ambiguous_amount_or_duplicate(self):
        events = supplements.build(self.projects)
        for edit in [dict(kind='funding'), dict(deltaYen=0), dict(deltaYen=123), dict(bill=99)]:
            row = {**events['school-center'][0], **edit}
            with self.assertRaises(ValueError):
                t.assemble(self.projects, self.votes, {'school-center': [row]}, {})
        with self.assertRaises(ValueError):
            t.assemble(self.projects, self.votes, {'school-center': events['school-center']*2}, {})

    def test_bulletin_and_minutes_are_one_change(self):
        listing = next(e for e in supplements.build(self.projects)['osatsu'] if e['kind'] == 'listed')
        self.assertIsNone(listing['deltaYen'])
        self.assertEqual(listing['listedYen'], 49799000)
        rows = [listing]
        confirmed = {**listing, 'kind': 'amount', 'sources': [], 'deltaYen': 49799000}
        with self.assertRaisesRegex(ValueError, '不一致'):
            t.add_automatic(rows, {**confirmed, 'deltaYen': 40000000})
        t.add_automatic(rows, confirmed)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['sources'], listing['sources'])
        self.assertEqual(rows[0]['kind'], 'amount')

    def test_refresh_and_replay(self):
        # 自動反映条件を模すテスト用の議案。実データへの書き込みなし。
        meeting = dict(council_id=987, name='令和 ８年 第４回定例会', type_label='本会議',
                       start_date='2026-12-01', end_date='2026-12-14')
        group = dict(year=2026, number=5, bill=1, council=987, date=meeting['start_date'],
                     events={'test': dict(year=2026, number=5, bill=1, kind='amount', deltaYen=1000)})

        def run(old=None, votes=None):
            with patch('tracking.read', return_value=[meeting]), patch.dict('supplements.REVIEWED', {}, clear=True), \
                    patch('supplements.build', return_value={}), patch('supplements.candidates', return_value=[group]):
                return t.verified_supplements([], t.DATA, self.votes if votes is None else votes,
                                              deepcopy(old or []), old is None)
        self.assertEqual(run(votes={}), ({}, []))
        self.assertEqual(run([]), ({}, []))
        events, accepted = run()
        self.assertEqual(len(accepted), 1)
        self.assertEqual(run(accepted), (events, accepted))
        group['events']['test']['deltaYen'] *= 2
        with self.assertRaisesRegex(ValueError, '出典'):
            run(accepted)
        for k, bad in [('bill', 5), ('date', '2026-12-10')]:
            with patch.dict(group, {k: bad}), self.assertRaisesRegex(ValueError, '会期'):
                run()
        meeting['name'] = '令和8年第3回定例会'
        with self.assertRaisesRegex(ValueError, '会期'):
            run()
