"""清水町議会の本会議の新着を照合する。公開用ファイルと会議録本文は書き込まない。"""
import json
import os
from datetime import date, datetime, timedelta, timezone
from html import unescape
from pathlib import Path
import re
import time
import unicodedata
from urllib.parse import urldefrag, urljoin

import requests

ROOT = Path(__file__).resolve().parents[2]
BASE = "https://www.town.shimizu.hokkaido.jp/gikai/proceeding/"
DETAIL = re.compile(re.escape(BASE) + r"details/[\d_]+\.html")
LINK = re.compile(r"""<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>(.{0,500}?)</a>""", re.I | re.S)
TITLE = re.compile(r"令和(\d{1,2})年第(\d{1,2})回清水町議会(定例会|臨時会)"
                   r"\((\d+)月(\d+)日(?:[~〜](?:(\d+)月)?(\d+)日)?\)議事日程表")
DAY = re.compile(r"令和(\d+)年(\d+)月(\d+)日")
JST = timezone(timedelta(hours=9))


def require(ok):
    if not ok:
        raise ValueError("日程か掲載台帳が想定する形式と異なります")


def plain(fragment):
    raw = unescape(re.sub(r"<[^>]*>", "", fragment))
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", raw))


def detail(parent, ref):
    url = urldefrag(urljoin(parent, unescape(ref).strip())).url
    require(DETAIL.fullmatch(url))
    return url


def headings(page, year):
    found = {}
    for href, label in LINK.findall(page):
        title = plain(label)
        if not ("清水町議会" in title and "議事日程表" in title):
            continue
        match = TITLE.fullmatch(title)
        require(match and int(match[1]) + 2018 == year)
        kind, seq = match[3], int(match[2])
        require(seq > 0)
        cid = year * 10000 + (1000 if kind == "定例会" else 2000) + seq
        item = (title, detail(BASE + f"{year-2018}/", href))
        require(cid not in found or found[cid] == item)
        found[cid] = item
    require(0 < len(found) <= 40 and len({v[1] for v in found.values()}) == len(found))
    return found


def meeting(cid, title, url, page, today):
    """会議名は回次と種別から組み立てる。原文の自由記述とURLは出力しない。"""
    heading = re.search(r"""<div\b[^>]*class=["']page-title["'][^>]*>(.*?)</div>""", page, re.I | re.S)
    require(heading and plain(heading[1]) == title)
    match = TITLE.fullmatch(title)
    era, seq, kind, month, day, month2, day2 = match.groups()
    year = 2018 + int(era)
    start = date(year, int(month), int(day))
    end = date(year, int(month2 or month), int(day2 or day))
    require(start <= end <= today)
    records = {}
    for p in re.findall(r"<p\b[^>]*>(.*?)</p>", page, re.I | re.S):
        for href, label in LINK.findall(p):
            if "当日の全会議録" not in plain(label):
                continue
            stamp = DAY.match(plain(p))
            require(stamp and int(stamp[1]) == int(era))
            when = date(year, int(stamp[2]), int(stamp[3]))
            target = detail(url, href)
            require(target != url and start <= when <= end)
            require(target not in records or records[target] == when)
            records[target] = when
    if not records:
        # 単日会議では議事日程表に会議録が続く。日程表だけなら候補を作らない。
        require(not day2)
        fragment = re.split(r"""<div\b[^>]*class=["']inquiry-box""", page[heading.end():], maxsplit=1)[0]
        text = plain(fragment)
        stamp = DAY.match(text)
        require(stamp and tuple(map(int, stamp.groups())) == (int(era), start.month, start.day))
        chair = r"[〇○◯](?:副)?議長\([^()]{1,30}\)"
        speakers = list(re.finditer(chair, text))
        require(len(speakers) >= 2)
        first = text[speakers[0].start():][:650]
        require(re.search(r"出席議員|会議録署名議員|会期決定", first))
        tail = text[speakers[-1].start():].replace("、", "").replace(",", "")
        closing = f"令和{era}年第{seq}回清水町議会{kind}を閉会"
        omitted = start == date(2025, 1, 22) and cid == 20252001 and re.match(
            chair + "令和7年第1回清水町臨時会を閉会します。", tail)
        require(closing in tail or omitted)
        records[url] = start
    days = sorted(set(records.values()))
    require(days[0] == start and days[-1] == end and len(records) <= 60)
    return {"council_id": cid, "name": f"令和{era}年第{seq}回{kind}",
            "dates": [d.isoformat() for d in days], "schedule_count": len(records)}


def collect(get, years, known, today):
    catalog = get(BASE)
    available = {}
    for href, label in LINK.findall(catalog):
        era = re.fullmatch(r"令和(\d+)年", plain(label))
        if era and int(era[1]) + 2018 in years:
            url = urljoin(BASE, href)
            require(url == BASE + era[1] + "/")
            available[int(era[1]) + 2018] = url
    require(available and set(years) - set(available) <= {today.year})
    titles = {}
    for year, url in sorted(available.items()):
        titles.update(headings(get(url), year))
    require(all(cid in titles for cid in known if cid // 10000 in years))
    pending = sorted(titles.keys() - known)
    require(len(pending) <= 20)
    additions = [meeting(cid, *titles[cid], get(titles[cid][1]), today) for cid in pending]
    return titles, sorted(additions, key=lambda r: r["dates"][-1], reverse=True)


def double_check(get, years, known, today):
    first = collect(get, years, known, today)
    if first != collect(get, years, known, today):
        raise ValueError("清水町の2回の照合結果が異なります")
    return first[1]


def published(root):
    ids = set()
    for relative in ("minutes/index.json", "meeting-facts.json"):
        path = Path("data/shimizu") / relative
        data = (root / path).read_bytes()
        require(data == (root / "site" / path).read_bytes())
        rows = json.loads(data)
        for row in rows:
            cid = row["council_id"]
            require(type(cid) is int and cid not in ids)
            ids.add(cid)
    return ids


class Reader:
    def __init__(self):
        self.last = 0
        self.remaining = 50
        self.deadline = time.monotonic() + 150

    def __call__(self, url):
        require(url == BASE or re.fullmatch(re.escape(BASE) + r"\d{1,2}/", url) or DETAIL.fullmatch(url))
        time.sleep(max(0, self.last + 2 - time.monotonic()))
        require(self.remaining > 0 and time.monotonic() < self.deadline)
        self.remaining -= 1
        headers = {"User-Agent": "gikai-map-hokkaido/1.0", "Cache-Control": "no-cache"}
        with requests.get(url, headers=headers, stream=True, allow_redirects=False, timeout=(6, 18)) as r:
            require(r.status_code == 200 and "text/html" in r.headers.get("Content-Type", ""))
            raw = bytearray()
            for chunk in r.iter_content(32768):
                raw.extend(chunk)
                require(len(raw) <= 2_400_000 and time.monotonic() < self.deadline)
        self.last = time.monotonic()
        return raw.decode("utf-8")


def main():
    today = datetime.now(JST).date()
    years = {today.year - 1, today.year}
    try:
        rows = double_check(Reader(), years, published(ROOT), today)
    except (ValueError, KeyError, TypeError, OSError, requests.RequestException) as exc:
        summary = f"清水町の照合を保留しました（{type(exc).__name__}）。"
        print("::warning::" + summary)
    else:
        summary = f"清水町の開催情報の新着候補は{len(rows)}会議です。掲載は手動確認後です。"
        if rows:
            print("::notice::" + summary)
        summary += "".join(f"\n- {r['name']}　{'、'.join(r['dates'])}（{r['schedule_count']}ページ）" for r in rows)
    print(summary)
    if file := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(file, "a", encoding="utf-8") as f:
            f.write("\n## 清水町の開催情報（照合のみ）\n\n" + summary + "\n")


if __name__ == "__main__":
    main()
