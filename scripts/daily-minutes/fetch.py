#!/usr/bin/env python3
"""DNP公式一覧で未掲載の会議だけを二度取得し、作業ツリー外に照合結果を置く。"""
import argparse
import hashlib
import json
import re
import sys
import tempfile
import time
import unicodedata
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


class TemporaryResponse(CheckError):
    """一度だけ再試行する上流サーバーの一時エラー。"""


class Network:
    def __init__(self, session):
        self.session = session
        self.deadline = time.monotonic() + 45 * 60
        self.last = 0
        self.remaining = 512 * MIB
        self.calls = 0

    def post(self, endpoint, payload):
        if endpoint not in {"councils/index", "minutes/get_schedule", "minutes/get_minute"}:
            raise CheckError("対象外のAPI")
        for attempt in range(2):
            # 再試行も同じ回数・容量制限に含め、前の通信完了からの待機を守る。
            if self.calls >= 800:
                raise CheckError("取得回数の上限に到達")
            if self.remaining <= 0:
                raise CheckError("取得容量の上限に到達")
            delay = max(0, self.last + (4 if attempt else 1.5) - time.monotonic())
            if time.monotonic() + delay >= self.deadline:
                raise CheckError("取得時間の上限に到達")
            time.sleep(delay)
            self.calls += 1
            try:
                return self.request(endpoint, payload)
            except requests.exceptions.SSLError:
                raise
            except (requests.Timeout, requests.ConnectionError, TemporaryResponse):
                if attempt:
                    raise
            finally:
                self.last = time.monotonic()

    def request(self, endpoint, payload):
        # TLS 接続のみ再利用する。議会間・照合間で Cookie や取得した本文を使い回さない。
        self.session.cookies.clear()
        with self.session.request(
            "POST", f"{dnp.API_BASE}/{endpoint}", json=payload,
            headers={**dnp.HEADERS, "Cache-Control": "no-cache, no-store"},
            timeout=(6, 20), stream=True, allow_redirects=False,
        ) as response:
            if response.status_code in {502, 503, 504} and "Retry-After" not in response.headers:
                raise TemporaryResponse(f"公式サイト応答 {response.status_code}")
            if response.status_code != 200:
                raise CheckError(f"公式サイト応答 {response.status_code}")
            data = bytearray()
            for chunk in response.iter_content(65536):
                self.remaining -= len(chunk)
                if len(data) + len(chunk) > 12 * MIB or self.remaining < 0:
                    raise CheckError("応答の容量上限に到達")
                if time.monotonic() >= self.deadline:
                    raise CheckError("取得時間の上限に到達")
                data.extend(chunk)
            return json.loads(data)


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


# 2026-12-14 の公式一覧と既存資料の照合結果。公開済み ID と恒久リンクは維持する。
# None は現行一覧に後継のない保存資料。新旧両方の登場、別の改番、年・名称の変更は再確認する。
REVIEWED_IDS = {
    ("asahikawa", 529): {312: None, 314: None},
    ("ashibetsu", 530): {461: 505, 483: 506, 489: 507, 490: 508},
    ("hidaka", 71): {
        236: 106, 237: 107, 238: 108, 239: 109, 240: 110, 241: 111, 242: 112,
        243: 113, 244: 114, 245: 115, 246: 116, 247: 117, 248: 118, 249: 119, 250: 120,
    },
}


def meeting_name(entry):
    return "".join(unicodedata.normalize("NFKC", entry["name"]).split())


def new_ids(slug, tenant, index, official, years):
    local = {number(item["council_id"]): item for item in index}
    if not local or len(local) != len(index):
        raise CheckError("掲載済み会議の一覧が空または重複")
    reviewed = REVIEWED_IDS.get((slug, tenant), {})
    if any(k not in local and v in official for k, v in reviewed.items()):
        raise CheckError("改番前の保存資料を確認できません")
    matched = set()
    retained = set()
    for cid, entry in local.items():
        year = str(entry["year"])
        if year not in years and cid not in official:
            continue
        name = meeting_name(entry) if cid in reviewed else None
        if name is not None:
            retained.add((year, name))
        if cid in official:
            if (official[cid]["year"] != year or reviewed.get(cid) in official or
                    (name is not None and name != meeting_name(official[cid]))):
                raise CheckError("既存会議の年または会議番号が不一致")
            continue
        if cid not in reviewed:
            raise CheckError("既存会議の一部が公式一覧と不一致")
        replacement = reviewed[cid]
        if replacement is None:
            continue
        successor = official.get(replacement)
        if (not successor or replacement in local or replacement in matched or
                successor["year"] != year or meeting_name(successor) != name):
            raise CheckError("確認済みの新旧会議番号と今回の公式一覧が不一致")
        matched.add(replacement)
    fresh = sorted(official.keys() - local.keys() - matched)
    if any((official[k]["year"], meeting_name(official[k])) in retained for k in fresh):
        raise CheckError("保存済み会議と同年同名の新規番号は要確認")
    return fresh


def plan(root, row, years):
    slug, tenant = row["slug"], row["tenant_id"]
    rel = f"data/{slug}/minutes/index.json"
    raw = read(root, rel)
    if raw != read(root, "site/" + rel):
        raise CheckError("収集元と公開用の一覧が不一致")
    row["index_sha256"] = sha(raw)
    index = json.loads(raw)
    official = listing(tenant, years)
    ids = new_ids(slug, tenant, index, official, years)
    if len(ids) > 20:
        raise CheckError("新規候補が多いため保留")
    return official, ids


def check_bodies(output, row, years, official, ids):
    slug, tenant = row["slug"], row["tenant_id"]
    hashes = {}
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


def attempt(row, phase, action, *args):
    try:
        return action(*args)
    except CheckError as error:
        row["detail"] = str(error)
    except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError, OSError, RecursionError, OverflowError) as error:
        # 例外本文には URL や API の応答が含まれる場合がある。
        row["detail"] = "取得または検証に失敗 " + type(error).__name__
    row["phase"] = phase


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
    date = (now or datetime.now(JST)).date()
    years = {str(date.year), str(date.year - 1)}
    rows = []
    pending = []
    previous = dnp.post, dnp.REQUEST_INTERVAL
    with requests.Session() as session:
        network = Network(session)
        dnp.post, dnp.REQUEST_INTERVAL = network.post, 0
        try:
            # 全議会の一覧を先に確認し、新着のない議会まで時間切れになるのを避ける。
            for slug, tenant in targets:
                row = dict(slug=slug, tenant_id=tenant, status="failed", kind="dnp", ids=[], stored=[], hashes={})
                rows.append(row)
                result = attempt(row, "一覧", plan, root, row, years)
                if result is None:
                    continue
                official, ids = result
                if ids:
                    pending.append((row, official, ids))
                else:
                    row.update(status="checked", detail="照合済み")
            # 取得上限に達した翌日も特定の議会だけが後回しにならないようにする。
            start = date.toordinal() % len(pending) if pending else 0
            for row, official, ids in pending[start:] + pending[:start]:
                attempt(row, "新着の二重照合", check_bodies, output, row, years, official, ids)
        finally:
            dnp.post, dnp.REQUEST_INTERVAL = previous
    report = {"checkedAt": (now or datetime.now(JST)).isoformat(timespec="seconds"), "rows": rows}
    with (output / "report.json").open("xb") as f:
        f.write(json_bytes(report))
    return report


def print_summary(result):
    for row in result["rows"]:
        if row["status"] == "failed":
            print(f"保留 {row['slug']}（{row['phase']}） {row['detail']}")
    checked = sum(row["status"] == "checked" for row in result["rows"])
    print(f"公式一覧の照合成功 {checked}/{len(result['rows'])}議会、二重取得済み {sum(len(r['stored']) for r in result['rows'])}会議")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    print_summary(run(ROOT, parser.parse_args().output))
