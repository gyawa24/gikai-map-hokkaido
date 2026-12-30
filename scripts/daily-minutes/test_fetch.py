"""DNP公式サイトとの通信はすべてモックに差し替える。"""
import hashlib
import io
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import requests

import fetch

TODAY = datetime(2026, 12, 12, tzinfo=fetch.JST)


def response(value, encoding="utf-8"):
    result = requests.Response()
    result.status_code = 200
    result.encoding = encoding
    result._content = value.encode(encoding) if isinstance(value, str) else fetch.json_bytes(value)
    result._content_consumed = True
    return result


def catalog(meetings):
    views = []
    for m in meetings:
        category = {f"council_type_name{i}": name for i, name in enumerate(m["type_label"].split(" > "), 1)}
        category["councils"] = [{"council_id": m["council_id"], "name": m["name"]}]
        views.append({"view_year": m["year"], "japanese_year": m["japanese_year"], "council_type": [category]})
    return {"councils": [{"view_years": views}]}


class FetchTests(unittest.TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent)))
        self.output = tmp / "official"
        self.root = tmp / "repo"
        self.http = self.enterContext(patch.object(requests.Session, "request", side_effect=self.serve))
        self.delay = self.enterContext(patch.object(fetch.time, "sleep"))
        sample = json.loads((fetch.ROOT / "site/data/chitose/minutes/581.json").read_bytes())
        self.index = [{k: v for k, v in sample.items() if k != "schedules"}]
        self.meeting = dict(sample, council_id=99991)
        self.city = dict(slug="chitose", tenant_id=452, active=True, system="dnp")
        self.setup_repo(self.city)

    def setup_repo(self, *cities):
        caps = {}
        for prefix in ["data", "site/data"]:
            for city in cities:
                path = self.root / prefix / city["slug"] / "minutes"
                path.mkdir(parents=True, exist_ok=True)
                (path / "index.json").write_bytes(fetch.json_bytes(self.index))
                caps[city["slug"]] = dict(capabilities=dict(minutes=True), paths=dict(minutes="minutes/index.json"))
            (self.root / prefix / "municipalities.json").write_bytes(fetch.json_bytes(cities))
        (self.root / "site/data/_city-capabilities.json").write_bytes(fetch.json_bytes(dict(cities=caps)))

    def serve(self, method, url, **kwargs):
        self.assertEqual(method, "POST")
        self.assertFalse(kwargs["allow_redirects"])
        self.assertTrue(kwargs["stream"])
        self.assertIn("no-cache", kwargs["headers"]["Cache-Control"])
        args = kwargs["json"]
        self.assertEqual(args["tenant_id"], 452)
        if url.endswith("/councils/index"):
            return response(catalog([*self.index, self.meeting]))
        self.assertEqual(args["council_id"], 99991)
        schedule = self.meeting["schedules"][0]
        if url.endswith("/minutes/get_schedule"):
            return response({"council_schedules": [schedule]})
        self.assertTrue(url.endswith("/minutes/get_minute"))
        self.assertEqual(args["schedule_id"], schedule["schedule_id"])
        return response({"tenant_minutes": [dict(item, body=item["text"]) for item in schedule["minutes"]]})

    def scan(self, now=TODAY):
        result = fetch.run(self.root, self.output, now=now)
        self.assertEqual(result, json.loads((self.output / "report.json").read_bytes()))
        return result["rows"]

    def test_independent_fetches_and_interval(self):
        row, = self.scan()
        self.assertEqual(row["stored"], [99991])
        self.assertEqual(row["status"], "checked")
        self.assertEqual(self.http.call_count, 6)
        waits = [c.args[0] for c in self.delay.call_args_list if c.args[0] > 0]
        self.assertEqual(len(waits), 5)
        self.assertTrue(all(0 < s <= 1.5 for s in waits))
        body = (self.output / "chitose/99991.json").read_bytes()
        self.assertEqual(json.loads(body), self.meeting)
        digest = hashlib.sha256(b"452:" + body).hexdigest()
        self.assertEqual(row["hashes"], {"99991": digest})
        self.assertEqual((self.output / "chitose/.99991.sha256").read_text(), digest)
        self.assertFalse((self.output / "chitose/581.json").exists())
        with self.assertRaises(fetch.CheckError):
            self.scan()
        self.assertEqual(self.http.call_count, 6)

    def test_mismatched_second_read_discards_all(self):
        def change_second(*args, **kwargs):
            if self.http.call_count == 6:
                self.meeting["schedules"][0]["minutes"][0]["text"] = "変更"
            return self.serve(*args, **kwargs)

        self.http.side_effect = change_second
        self.failed()

    def failed(self):
        row, = self.scan()
        self.assertEqual(row["status"], "failed")
        self.assertEqual(row["stored"], [])
        self.assertEqual(list(self.output.iterdir()), [self.output / "report.json"])

    def test_incomplete_body(self):
        self.meeting["schedules"][0]["minutes"] = []
        self.failed()

    def test_one_missing_minute_among_present(self):
        self.meeting["schedules"][0]["minutes"][0]["text"] = ""
        self.failed()

    def test_incomplete_index(self):
        self.index.clear()
        self.failed()
        self.assertEqual(self.http.call_count, 1)

    def test_failed_city_does_not_stop_next_and_no_local_fallback(self):
        self.setup_repo(dict(self.city, slug="other", tenant_id=11), self.city)
        (self.root / "data/chitose/minutes/99991.json").write_bytes(fetch.json_bytes(self.meeting))
        self.http.side_effect = [requests.Timeout(), requests.Timeout(), response(catalog(self.index))]
        failed, ok = self.scan()
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(ok["status"], "checked")
        self.assertEqual(ok["ids"], [])
        self.assertEqual(self.http.call_count, 3)

    def test_check_all_lists_first_and_rotate_before_body_deadline(self):
        self.setup_repo(self.city, dict(self.city, slug="other", tenant_id=22),
                        dict(self.city, slug="none", tenant_id=23))
        first = []
        for day in [12, 13]:
            self.output = self.output.parent / str(day)
            self.http.reset_mock()
            self.http.side_effect = [
                response(catalog([*self.index, self.meeting])),
                response(catalog([*self.index, self.meeting])),
                response(catalog(self.index)),
                response({"council_schedules": []}),
            ]
            # 一覧3件の後、1議会の日程を取得した時点で上限が来る。
            with patch.object(fetch.time, "monotonic",
                              side_effect=lambda: 3000 if self.http.call_count >= 4 else 30):
                rows = self.scan(TODAY.replace(day=day))
            calls = self.http.call_args_list
            self.assertEqual(len(calls), 4)
            self.assertTrue(all(c.args[1].endswith("/councils/index") for c in calls[:3]))
            self.assertTrue(calls[3].args[1].endswith("/minutes/get_schedule"))
            first.append(calls[3].kwargs["json"]["tenant_id"])
            self.assertEqual([r["status"] for r in rows], ["failed", "failed", "checked"])
            self.assertIn("取得時間の上限に到達", [r["detail"] for r in rows])
            self.assertEqual(list(self.output.iterdir()), [self.output / "report.json"])
        self.assertEqual(sorted(first), [22, 452])

    def test_transient_timeout_is_retried_once_with_delay(self):
        self.http.side_effect = [requests.Timeout(), response(catalog(self.index))]
        row, = self.scan()
        self.assertEqual(row["status"], "checked")
        self.assertEqual(self.http.call_count, 2)
        self.assertTrue(any(c.args[0] >= 3.5 for c in self.delay.call_args_list))

    def test_unavailable_retry_once(self):
        unavailable = response({})
        unavailable.status_code = 503
        self.http.side_effect = [unavailable, response(catalog(self.index))]
        row, = self.scan()
        self.assertEqual(row["status"], "checked")
        self.assertEqual(self.http.call_count, 2)
        self.assertTrue(any(c.args[0] >= 3.5 for c in self.delay.call_args_list))

    def test_unavailable_respects_retry_after(self):
        unavailable = response({})
        unavailable.status_code = 503
        unavailable.headers["Retry-After"] = "600"
        self.http.side_effect = [unavailable]
        row, = self.scan()
        self.assertEqual(row["status"], "failed")
        self.assertEqual(self.http.call_count, 1)

    def test_prevent_retry_after_budget_and_clear_cookies(self):
        with requests.Session() as session:
            network = fetch.Network(session)
            session.cookies.set("tenant", "sensitive")
            network.calls = 799
            self.http.side_effect = [requests.Timeout()]
            with self.assertRaisesRegex(fetch.CheckError, "取得回数の上限"):
                network.post("councils/index", {})
            self.assertFalse(session.cookies)
            self.assertEqual(self.http.call_count, 1)

    def test_public_log_contains_only_diagnostic_category(self):
        self.http.side_effect = requests.exceptions.SSLError("private-value")
        with patch("sys.stdout", new_callable=io.StringIO) as stream:
            row, = self.scan()
            fetch.print_summary({"rows": [row]})
        self.assertEqual(self.http.call_count, 1)
        self.assertEqual(row["status"], "failed")
        self.assertIn("chitose（一覧）", stream.getvalue())
        self.assertIn("SSLError", stream.getvalue())
        self.assertNotIn("private-value", stream.getvalue() + str(row))

    def test_do_not_retry_rate_limit(self):
        limited = response("private-value")
        limited.status_code = 429
        self.http.side_effect = [limited]
        row, = self.scan()
        self.assertEqual(row["detail"], "公式サイト応答 429")
        self.assertEqual(self.http.call_count, 1)

    def test_access_rules(self):
        self.setup_repo(self.city, dict(self.city, slug="other", tenant_id=11, minutes_access="restricted"),
                        dict(self.city, slug="inactive", tenant_id=12, active=False),
                        dict(self.city, slug="unknown", tenant_id=13, system="other"))
        row, = self.scan(datetime(2027, 1, 1, tzinfo=fetch.JST))
        self.assertEqual(row["slug"], "chitose")
        self.assertEqual(row["stored"], [99991])

    def test_output_inside_repo_or_symlink_never_used(self):
        with self.assertRaises(fetch.CheckError):
            fetch.run(self.root, self.root / "temp")
        self.output.symlink_to(self.output.parent / "other")
        with self.assertRaises(fetch.CheckError):
            self.scan()
        self.http.assert_not_called()

    def test_reject_oversized_response(self):
        self.http.side_effect = [response("x" * (12 * fetch.MIB + 1))]
        self.failed()


class ReviewedMeetings(unittest.TestCase):
    years = {"2025", "2026"}

    def old(self, slug):
        return json.loads((fetch.ROOT / "data" / slug / "minutes/index.json").read_bytes())

    def current(self, slug, tenant):
        result = {}
        for m in self.old(slug):
            if m["year"] not in self.years:
                continue
            key = fetch.REVIEWED_IDS[slug, tenant].get(m["council_id"], m["council_id"])
            if key:
                result[key] = dict(m, council_id=key, name=fetch.meeting_name(m))
        return result

    def test_reissued_meetings_keep_existing_ids(self):
        for slug, tenant in fetch.REVIEWED_IDS:
            official = self.current(slug, tenant)
            old = self.old(slug)
            self.assertEqual(fetch.new_ids(slug, tenant, old, official, self.years), [])
            official[99999] = {"name": "令和8年 新しい臨時会", "year": "2026"}
            self.assertEqual(fetch.new_ids(slug, tenant, old, official, self.years), [99999])

    def test_reject_unreviewed_changes(self):
        old = self.old("ashibetsu")
        official = self.current("ashibetsu", 530)
        for changed in [
            {**official, 461: official[505]}, {**official, 999: official[505]},
            {**official, 505: dict(official[505], name="別の会議")},
            {**official, 505: dict(official[505], year="2026")},
            {k: v for k, v in official.items() if k != 505},
        ]:
            with self.assertRaises(fetch.CheckError):
                fetch.new_ids("ashibetsu", 530, old, changed, self.years)
        with self.assertRaises(fetch.CheckError):
            fetch.new_ids("ashibetsu", 529, old, official, self.years)
        with self.assertRaises(fetch.CheckError):
            fetch.new_ids("ashibetsu", 530, [r for r in old if r["council_id"] != 461], official, self.years)

    def test_restored_id_cannot_be_added_again_under_another_number(self):
        for slug, tenant, cid in [("asahikawa", 529, 312), ("ashibetsu", 530, 461)]:
            with self.subTest(slug=slug):
                old = self.old(slug)
                official = self.current(slug, tenant)
                official.pop(fetch.REVIEWED_IDS[slug, tenant][cid], None)
                official[cid] = next(m for m in old if m["council_id"] == cid)
                self.assertEqual(fetch.new_ids(slug, tenant, old, official, self.years), [])
                official[99999] = dict(official[cid], council_id=99999)
                with self.assertRaises(fetch.CheckError):
                    fetch.new_ids(slug, tenant, old, official, self.years)

    def test_retained_archive_cannot_be_duplicated(self):
        old = self.old("asahikawa")
        official = self.current("asahikawa", 529)
        official[99999] = next(m for m in old if m["council_id"] == 312)
        with self.assertRaises(fetch.CheckError):
            fetch.new_ids("asahikawa", 529, old, official, self.years)


if __name__ == "__main__":
    unittest.main()
