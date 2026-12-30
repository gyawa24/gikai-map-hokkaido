"""外部通信・実データへの書き込みなしで、千歳市の通告書の検査条件を確認する。"""
from copy import deepcopy
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

import question_notices as notices


class QuestionNoticeTest(unittest.TestCase):
    def setUp(self):
        self.archive = dict(city="chitose", index=notices.INDEX, sessions=[])
        self.url = notices.OFFICIAL + "/_res/projects/default_project/_page_/001/003/992/r8.pdf"
        self.html = (
            '<h1>千歳市議会定例会審議日程</h1><h2>令和8年第4回定例会審議日程</h2>'
            '<a href="../../../../_res/projects/default_project/_page_/001/003/992/r8.pdf">'
            '第４回定例会 一般質問通告書 （PDF 113.3 KB）<img alt="原典"/></a>'
            '<table><tr><td>12月8日(火曜日)</td><td>本会議</td><td>一般質問①</td></tr></table>'
        )
        self.first = '一 般 質 問 通 告 書\n〈質問日：Ｒ８．１２．８ ①〉\n【 山 田 太 郎 】会派\n１ 防災について\n（１）避難所'
        self.last = self.first.replace("①", "②").replace("太 郎", "花 子")
        self.document = self.first + "\f" + self.last + "\f\n"
        self.names = ["山田 太郎", "山田 花子"]
        self.pdf = b"%PDF-one"

    def collect(self, pages=None, texts=None):
        calls = []
        responses = iter(pages or [self.html.encode(), self.pdf] * 2)

        def get(url):
            calls.append(url)
            return next(responses)

        with patch.object(notices, "extract", side_effect=texts or [self.document] * 2):
            notices.collect(self.archive, self.names, get=get, delay=lambda _: None)
        return calls

    def test_double_check_and_unchanged(self):
        self.assertEqual(self.collect(), [notices.INDEX, self.url] * 2)
        session, = self.archive["sessions"]
        self.assertEqual(session["sha256"], sha256(self.pdf).hexdigest())
        self.assertEqual(session["rows"][-1], dict(
            name="山田 花子", date="2026-12-08", order=2, page=2,
            items=[dict(title="防災について", details=["避難所"])]))
        saved = deepcopy(self.archive)
        self.assertEqual(self.collect(), [notices.INDEX, self.url])
        self.assertEqual(self.archive, saved)

    def test_missing_bad_or_ambiguous_source(self):
        self.assertIsNone(notices.source(self.html.split("<a ")[0]))
        for old, new in [("../../../../", "https://example.com/"), ("第４回", "第３回"),
                         ("火曜日", "金曜日"), ("本会議", "委員会"), ("r8.pdf", "r8.html")]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                notices.source(self.html.replace(old, new))
        with self.assertRaises(ValueError):
            notices.source(self.html + self.html[self.html.index("<a "):])

    def test_change_during_fetch(self):
        first = [self.html.encode(), self.pdf]
        for attempts in [first + [first[0], b"%PDF-two"],
                         first + [self.html.replace("r8.pdf", "r9.pdf").encode()]]:
            with self.assertRaises(ValueError):
                self.collect(attempts)
        with self.assertRaises(ValueError):
            self.collect(texts=[self.document, self.document.replace("避難所", "学校")])
        self.assertFalse(self.archive["sessions"])

    def test_date_order_identity_and_items(self):
        for old, new in [("１２．８", "１２．９"), ("Ｒ８", "Ｒ９"), ("花 子", "太 郎"),
                         ("太 郎", "太"), ("①", "③"), ("（１）", "（２）"), ("１ 防災", "２ 防災"),
                         ("防災", "防�"), ("通 告 書", "発 言"), ("所", "所\n別の行")]:
            with self.subTest(old=old), self.assertRaises(ValueError):
                self.collect(texts=[self.document.replace(old, new)] * 2)
        self.names.append("山田太郎")
        with self.assertRaises(ValueError):
            self.collect()
        self.assertFalse(self.archive["sessions"])

    def test_replacement_or_reused_url_preserves_existing_data(self):
        self.collect()
        saved = deepcopy(self.archive)
        with self.assertRaises(ValueError):
            self.collect([self.html.encode(), b"%PDF-new"])
        html = self.html.replace("令和8年", "令和9年").replace("火曜日", "水曜日")
        texts = [self.document.replace("Ｒ８", "Ｒ９")] * 2
        with self.assertRaises(ValueError):
            self.collect([html.encode(), b"%PDF-new"] * 2, texts)
        self.assertEqual(self.archive, saved)
        self.collect([html.replace("r8.pdf", "r9.pdf").encode(), b"%PDF-new"] * 2, texts)
        self.assertEqual(self.archive["sessions"][1:], saved["sessions"])

    def test_verified_first_publication(self):
        primary, public = notices.FILES
        self.assertEqual(primary.read_bytes(), public.read_bytes())
        sessions = notices.checked_sessions(json.loads(primary.read_text(encoding="utf-8")))
        session = next(s for s in sessions if s["meeting"] == "令和8年第4回定例会")
        self.assertEqual(sha256(json.dumps(session, sort_keys=True, ensure_ascii=False).encode()).hexdigest(),
                         "e11c70c0fbf8e2ca2f7c65948c59ea82610aaf8c484286bec04b18f732f38fb0")
        rows = session["rows"]
        items = [item for row in rows for item in row["items"]]
        self.assertEqual((len(rows), len(items), sum(len(item["details"]) for item in items)), (15, 35, 62))
