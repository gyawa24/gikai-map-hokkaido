"""ネットワークを使わず、各掲載元の一覧・本文・新着なし・年替わりを再現する。"""
import io
import tempfile
import unittest
from collections import Counter
from datetime import date
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import document_cities as dc


def encode(s):
    return s.encode("shift_jis")


def put(root, path, obj):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(dc.json_bytes(obj))


class DocumentTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("sys.stdout", new=io.StringIO()))
        self.enterContext(patch("sys.stderr", new=io.StringIO()))
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        caps = {slug: {"capabilities": {"minutes": True}, "paths": {"minutes": "minutes/index.json"}}
                for slug in dc.CITIES}
        put(self.root, "site/data/_city-capabilities.json", {"cities": caps})
        for prefix in ("data/", "site/data/"):
            put(self.root, prefix + "municipalities.json", [
                dict(slug=slug, active=True, council_name=city, system=system, gijiroku_subdomain="iwamizawa-gikai")
                for slug, (city, system) in dc.CITIES.items()])
            for slug in dc.CITIES:
                year = "2025" if slug == "ebetsu" else "2026"
                put(self.root, prefix + slug + "/minutes/index.json", [dict(year=year)])
        put(self.root, "site/scripts/iwamizawa-sources.json", {})
        self.requests = Counter()
        self.pages = {
            dc.EB + "list257.html": (
                '<h1>本 会 議　会議録の閲覧</h1><!-- [[section_information_head]] -->'
                '<li><a href="/site/gijiroku1/11.html">令和7年分の目次</a></li>'
                '<!-- [[section_information_tail]] -->'
                '<li><a href="/site/gijiroku1/99.html">令和8年分の目次</a></li>').encode(),
            dc.EB + "11.html": ('<h1>会議録　令和7年</h1><div id="main_body">'
                                '<h2>第1回臨時会</h2><li><a href="/site/gijiroku1/12.html">令和7年9月2日</a></li>'
                                '<div id="section_footer">').encode(),
            dc.EB + "12.html": ('<h1>令和7年第1回江別市議会臨時会会議録（第1号）令和7年9月2日</h1>'
                                '転載しない案内<div id="main_body">1 出席議員\n6 議事次第\n◎ 開会宣告\n'
                                + "本文" * 600 + '\n午後 １時１５分 閉会<div id="section_footer">案内').encode(),
        }
        self.name = "令和8年第1回定例会"
        links = []
        for i, label in enumerate(["目次", "01号", "付録"]):
            title = quote(self.name + "−06月15日-" + label, encoding="shift_jis")
            links.append(f"""winopen('voiweb.exe?ACT=200&KGTP=1&FYY=2026&TYY=2026&TITL_SUBT={title}"""
                         f"""&KGNO=80&FINO={10+i}&UNID=K_R080615000{i}1');">06月15日-{label}</A>""")
        self.pages[dc.iw_list_url(2026)] = encode("<TITLE>会議日程一覧</TITLE>3件の日程がヒットしました。" + "".join(links))
        self.pages[dc.iw_list_url(2027)] = encode("<TITLE>会議日程一覧</TITLE><P>該当する発言は存在しませんでした。<P>")
        self.frame = dc.IW + "ACT=200&KTYP=0,1,2,3&KGTP=1&FYY=2026&TYY=2026&KGNO=80&FINO=11&UNID=K_R08061500011"
        self.body = dc.IW + "ACT=203&KTYP=0,1,2,3&KGTP=1&FYY=2026&TYY=2026&FINO=11&HATSUGENMODE=1&HYOUJIMODE=0&HUID=12&STYLE=0"
        self.pages[self.frame] = encode(
            f'<TITLE>{self.name}−06月15日-01号</TITLE><FRAME SRC="voiweb.exe?ACT=203&KTYP=0,1,2,3&KGTP=1&FYY=2026'
            '&TYY=2026&FINO=11&HATSUGENMODE=1&HYOUJIMODE=0&HUID=12&STYLE=0#HUID12">')
        self.pages[self.body] = encode(self.name * 2 + "岩見沢市議会会議録　令和８年６月１５日　岩見沢市議会議場\n議事日程\n"
                                       + "本文" * 600 + "\n閉　会　午後１時３５分\nここに署名する。署名議員　署名議員")
        self.today = date(2027, 1, 1)

    def get(self, url):
        self.requests[url] += 1
        return self.pages[url]

    def run_check(self):
        # 江別は2年前が最新、岩見沢は前年が最新、いずれも新年分の掲載前。
        with patch.object(dc, "known_days", return_value={}):
            return dc.collect(self.root, self.get, self.today)["rows"]

    def test_two_pass_and_no_ancillary_material(self):
        eb, iw = self.run_check()
        self.assertEqual([eb["status"], iw["status"]], ["checked", "checked"])
        self.assertEqual(self.requests, Counter({url: 2 for url in self.pages}))
        self.assertNotIn("案内", eb["meetings"][0]["days"][0]["text"])
        self.assertEqual(len(iw["meetings"][0]["days"]), 1)
        self.assertEqual(iw["meetings"][0]["days"][0]["url"], self.frame)

    def test_unchanged_and_year_rollover(self):
        for prefix in ("data/", "site/data/"):
            for slug, year, cid, name, day, sid, url in (
                    ("ebetsu", "2025", 20252001, "令和7年第1回臨時会", "令和7年9月2日", 1, dc.EB + "12.html"),
                    ("iwamizawa", "2026", 80, self.name, "06月15日-01号", 2, self.frame)):
                row = dict(year=year, council_id=cid, name=name, schedule_count=1)
                path = prefix + slug + "/minutes/"
                put(self.root, path + "index.json", [row])
                put(self.root, path + str(cid) + ".json", dict(**row, schedules=[
                    dict(schedule_id=sid, name=day, minutes=[dict(source_url=url)])]))
        put(self.root, "site/scripts/iwamizawa-sources.json", {"80/2": dict(date="2026-06-15", url=self.frame)})
        for today in (self.today, date(2027, 4, 1)):
            self.requests.clear()
            report = dc.collect(self.root, self.get, today)
            self.assertEqual([r["meetings"] for r in report["rows"]], [[], []])
            self.assertEqual(self.requests, Counter({dc.EB + "list257.html": 2, dc.EB + "11.html": 2,
                                                     dc.iw_list_url(2026): 2, dc.iw_list_url(2027): 2}))
        self.pages[dc.EB + "11.html"] = self.pages[dc.EB + "11.html"].replace(b"12.html", b"13.html")
        self.assertEqual(dc.collect(self.root, self.get, self.today)["rows"][0]["status"], "held")

    def test_many_meetings_oldest_complete_first(self):
        def annual(_get, _years):
            return [], [dict(id=i, name=f"令和7年第{i}回定例会", days=[
                dict(date=f"2025-0{i}-{day:02d}", url=f"{i}-{day}") for day in range(1, 7)])
                for i in (4, 3, 2, 1)]
        with patch.object(dc, "eb_catalog", side_effect=annual), patch.object(dc, "eb_body", return_value="文"*1000):
            _, _, new, deferred = dc.snapshot("ebetsu", self.get, [2025], {}, self.today)
            self.assertEqual(sorted(m["id"] for m in new), [1, 2])
            self.assertEqual(deferred, 2)
            known = {m["id"]: m for m in annual(None, None)[1] if m["id"] <= 2}
            _, _, new, deferred = dc.snapshot("ebetsu", self.get, [2025], known, self.today)
            self.assertEqual(sorted(m["id"] for m in new), [3, 4])
            self.assertEqual(deferred, 0)

    def test_offline_is_distinct_from_invalid_records(self):
        for failure in (dc.requests.Timeout(), dc.Offline("掲載元の応答 503")):
            with patch.object(self, "get", side_effect=failure):
                rows = self.run_check()
            self.assertEqual(rows, [dict(slug=slug, status="unreachable") for slug in dc.CITIES])

    def test_second_pass_changed_body_holds_one_city(self):
        get = self.get

        def changed(url):
            data = get(url)
            if url == self.body and self.requests[url] == 2:
                return data.replace(encode("本文"), encode("変更"))
            return data
        self.get = changed
        eb, iw = self.run_check()
        self.assertEqual((eb["status"], iw), ("checked", dict(slug="iwamizawa", status="held")))

    def test_year_source_and_opening_and_closure(self):
        for url, before, after, encoding, slug in [
            (dc.EB + "12.html", "令和7年9月", "令和7年8月", "utf8", "ebetsu"),
            (dc.EB + "12.html", "本文", "\ufffd", "utf8", "ebetsu"),
            (dc.EB + "12.html", "閉会", "散会", "utf8", "ebetsu"),
            (dc.EB + "11.html", "/site/gijiroku1/", "//example.org/", "utf8", "ebetsu"),
            (dc.iw_list_url(2026), "KGTP=1", "KGTP=2", "shift_jis", "iwamizawa"),
            (dc.iw_list_url(2026), "3件", "4件", "shift_jis", "iwamizawa"),
            (dc.iw_list_url(2026), "08061500011", "08061600011", "shift_jis", "iwamizawa"),
            (self.frame, "FINO=11", "FINO=12", "shift_jis", "iwamizawa"),
            (self.body, "岩見沢市議会", "別の市議会", "shift_jis", "iwamizawa"),
            (self.body, "署名議員", "", "shift_jis", "iwamizawa"),
        ]:
            with self.subTest(url=url, before=before):
                original = self.pages[url]
                self.pages[url] = original.replace(before.encode(encoding), after.encode(encoding))
                with self.assertRaises(dc.CheckError):
                    dc.snapshot(slug, self.get, [2027, 2026] if slug == "iwamizawa" else [2025], {}, self.today)
                self.pages[url] = original
