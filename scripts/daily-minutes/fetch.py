#!/usr/bin/env python3
"""DNP公式一覧で未掲載の会議だけを二度取得し、作業ツリー外に照合結果を置く。"""
import argparse
import hashlib
import json
import re
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from scraper import scrape_minutes as dnp  # noqa: E402
sys.path.pop(0)
JST = timezone(timedelta(hours=9))
MIB = 1024 * 1024


class CheckError(ValueError):
    pass


def number(value):
    if type(value) is not int or not 0 < value < 2**53:
        raise CheckError("会議、日程、発言または議会の番号が不正")
    return value


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(root, relative):
    file = root / relative
    if file.resolve(strict=True) != file or not file.is_file():
        raise CheckError("入力ファイルの場所が不正")
    return file.read_bytes()


def catalog(root, prefix):
    entries = json.loads(read(root, prefix + "data/municipalities.json"))
    catalog = {}
    for item in entries:
        slug = item["slug"]
        if not re.fullmatch("[a-z][a-z0-9_-]*", slug) or slug in catalog:
            raise CheckError("自治体台帳に不正または重複したコードがあります")
        catalog[slug] = item
    return catalog


def published(root):
    source = catalog(root, "")
    site = catalog(root, "site/")
    caps = json.loads(read(root, "site/data/_city-capabilities.json"))["cities"]
    for slug, m in site.items():
        cap = caps.get(slug, {})
        if not (cap.get("capabilities", {}).get("minutes") is True and
                cap.get("paths", {}).get("minutes") == "minutes/index.json"):
            continue
        if not all(entry.get("active") is True and entry.get("system") == "dnp"
                   and entry.get("minutes_access") is None
                   for entry in (m, source.get(slug, {}))):
            continue
        tenant = number(m.get("tenant_id"))
        if number(source[slug].get("tenant_id")) != tenant:
            raise CheckError("収集元と公開台帳の議会番号が不一致")
        yield slug, tenant


class Network:
    def __init__(self):
        self.deadline = time.monotonic() + 28 * 60
        self.last = 0
        self.remaining = 512 * MIB
        self.calls = 0

    def post(self, endpoint, payload):
        if endpoint not in {"councils/index", "minutes/get_schedule", "minutes/get_minute"}:
            raise CheckError("対象外のAPI")
        if self.remaining <= 0 or self.calls >= 800 or time.monotonic() >= self.deadline:
            raise CheckError("今回の取得上限に到達")
        time.sleep(max(0, self.last + 1.5 - time.monotonic()))
        self.calls += 1
        try:
            # 独立した照合にキャッシュ済みの取得結果を流用しない。
            with requests.request(
                "POST", f"{dnp.API_BASE}/{endpoint}", json=payload,
                headers={**dnp.HEADERS, "Cache-Control": "no-cache, no-store"},
                timeout=(4, 10), stream=True, allow_redirects=False,
            ) as response:
                if response.status_code != 200:
                    raise CheckError(f"公式サイト応答 {response.status_code}")
                data = bytearray()
                for chunk in response.iter_content(65536):
                    self.remaining -= len(chunk)
                    if len(data) + len(chunk) > 12 * MIB or self.remaining < 0 or time.monotonic() >= self.deadline:
                        raise CheckError("応答の容量・時間上限に到達")
                    data.extend(chunk)
                return json.loads(data)
        finally:
            self.last = time.monotonic()


def listing(tenant, years):
    records = dnp.fetch_councils(tenant, years)
    if not 1 <= len(records) <= 500:
        raise CheckError("公式会議一覧が空または件数上限を超過")
    result = {}
    for item in records:
        cid = number(item["council_id"])
        if not item["name"] or item["year"] not in years or (cid in result and result[cid] != item):
            raise CheckError("公式会議一覧に不整合")
        result[cid] = item
    return result


def get_body(tenant, info):
    cid = info["council_id"]
    schedules = dnp.fetch_schedules(tenant, cid)
    if not 1 <= len(schedules) <= 40 or len({number(s["schedule_id"]) for s in schedules}) != len(schedules):
        raise CheckError("公式の日程数または日程番号が不正")
    remaining = 32 * MIB
    for schedule in schedules:
        number(schedule["page_no"])
        minutes = dnp.fetch_minutes(tenant, cid, schedule["schedule_id"])
        if not minutes or len({number(m["minute_id"]) for m in minutes}) != len(minutes):
            raise CheckError("発言の欠落または重複")
        if any(not isinstance(m[k], str) for m in minutes for k in ("title", "minute_type", "text")):
            raise CheckError("発言本文の形式が不正")
        if any(not m["text"].strip() for m in minutes):
            raise CheckError("空の発言本文があります")
        remaining -= len(json_bytes(minutes))
        if remaining < 0:
            raise CheckError("1会議の容量上限に到達")
        schedule["minutes"] = minutes
    body = dict(info, schedules=schedules)
    dnp.validate_council_content(body)
    data = json_bytes(body)
    if len(data) > 32 * MIB:
        raise CheckError("1会議の容量上限に到達")
    return data


def check(root, output, row, years):
    slug, tenant = row["slug"], row["tenant_id"]
    rel = f"data/{slug}/minutes/index.json"
    raw = read(root, rel)
    if raw != read(root, "site/" + rel):
        raise CheckError("収集元と公開用の一覧が不一致")
    row["index_sha256"] = sha(raw)
    index = json.loads(raw)
    local = {number(item["council_id"]): str(item["year"]) for item in index}
    if not local or len(local) != len(index):
        raise CheckError("掲載済み会議の一覧が空または重複")
    official = listing(tenant, years)
    if any(official.get(cid, {}).get("year") != year for cid, year in local.items()
           if year in years or cid in official):
        raise CheckError("既存会議の一部が公式一覧と不一致")
    ids = sorted(official.keys() - local.keys())
    if len(ids) > 20:
        raise CheckError("新規候補が多いため保留")
    hashes = {}
    if ids:
        # 一つの議会内で検証が終わるまで、候補を報告用の場所に出さない。
        with tempfile.TemporaryDirectory(dir=output) as tmp:
            folder = Path(tmp) / slug
            folder.mkdir()
            for cid in ids:
                (folder / f"{cid}.json").write_bytes(get_body(tenant, official[cid]))
            if listing(tenant, years) != official:
                raise CheckError("再取得した会議一覧が不一致")
            for cid in ids:
                data = get_body(tenant, official[cid])
                if (folder / f"{cid}.json").read_bytes() != data:
                    raise CheckError("再取得した会議録が不一致")
                hashes[str(cid)] = sha(f"{tenant}:".encode() + data)
                (folder / f".{cid}.sha256").write_text(hashes[str(cid)])
            folder.rename(output / slug)
    row.update(status="checked", ids=ids, stored=ids, hashes=hashes, detail="照合済み")


def run(root, output, *, now=None):
    root = root.resolve()
    if output.is_symlink():
        raise CheckError("出力先にリンクは使えません")
    output = output.resolve()
    if output.is_relative_to(root) or root.is_relative_to(output):
        raise CheckError("出力先は作業ツリーから分離してください")
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    if any(output.iterdir()):
        raise CheckError("毎回新しい空の出力先を指定してください")
    targets = list(published(root))
    if not targets or len(set(t for _, t in targets)) != len(targets):
        raise CheckError("対象議会が空または議会番号が重複")
    year = (now or datetime.now(JST)).year
    rows = []
    previous = dnp.post, dnp.REQUEST_INTERVAL
    dnp.post, dnp.REQUEST_INTERVAL = Network().post, 0
    try:
        for slug, tenant in targets:
            row = dict(slug=slug, tenant_id=tenant, status="failed", kind="dnp", ids=[], stored=[], hashes={})
            try:
                check(root, output, row, {str(year), str(year - 1)})
            except CheckError as error:
                row["detail"] = str(error)
            except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError, OSError, RecursionError, OverflowError) as error:
                row["detail"] = "公式一覧・本文の取得または検証に失敗 " + type(error).__name__
            rows.append(row)
    finally:
        dnp.post, dnp.REQUEST_INTERVAL = previous
    report = {"checkedAt": (now or datetime.now(JST)).isoformat(timespec="seconds"), "rows": rows}
    with (output / "report.json").open("xb") as f:
        f.write(json_bytes(report))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    result = run(ROOT, parser.parse_args().output)
    checked = sum(row["status"] == "checked" for row in result["rows"])
    print(f"公式一覧の照合成功 {checked}/{len(result['rows'])}議会、二重取得済み {sum(len(r['stored']) for r in result['rows'])}会議")
