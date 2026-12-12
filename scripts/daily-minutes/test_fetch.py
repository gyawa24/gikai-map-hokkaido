"""DNP公式サイトとの通信はすべてモックに差し替える。"""
import hashlib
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
        self.http = self.enterContext(patch.object(requests, "request", side_effect=self.serve))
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
        self.http.side_effect = [requests.Timeout(), response(catalog(self.index))]
        failed, ok = self.scan()
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(ok["status"], "checked")
        self.assertEqual(ok["ids"], [])
        self.assertEqual(self.http.call_count, 2)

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


if __name__ == "__main__":
    unittest.main()
