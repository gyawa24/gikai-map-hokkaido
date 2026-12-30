#!/usr/bin/env python3
"""江別・岩見沢の本会議だけを照合する。HTML や未検証の本文は保存しない。"""
import argparse
import json
import re
import sys
import time
import unicodedata
from datetime import date, datetime
from pathlib import Path
from urllib.parse import parse_qs, urlencode

import requests

from fetch import ROOT, JST, MIB, CheckError, catalog, json_bytes, number, read, sha

sys.path.insert(0, str(ROOT))
from scraper import scrape_minutes_gijiroku as iw
from scripts import scrape_ebetsu_minutes as eb
sys.path.pop(0)

EB = "https://www.city.ebetsu.hokkaido.jp/site/gijiroku1/"
IW = "https://iwamizawa-gikai.gijiroku.com/voices/cgi/voiweb.exe?"
CITIES = {"ebetsu": ("江別市議会", "html_inhouse"), "iwamizawa": ("岩見沢市議会", "gijiroku_com")}


def check(ok, reason):
    if not ok:
        raise CheckError(reason)


class Offline(CheckError):
    pass


class Network:
    """両市共通の上限。新着がなければ一覧だけを照合する。"""
    def __init__(self, session):
        self.session = session
        self.last = 0
        self.deadline = time.monotonic() + 11 * 60
        self.remaining = 80 * MIB
        self.calls = 0

    def __call__(self, url):
        check(url.startswith((EB, IW)), "対象外の取得先")
        delay = max(0, self.last + 1.5 - time.monotonic())
        check(self.calls < 120 and self.remaining > 0 and time.monotonic() + delay < self.deadline,
              "取得回数・容量・時間の上限に到達")
        time.sleep(delay)
        self.calls += 1
        self.session.cookies.clear()
        try:
            with self.session.get(url, stream=True, allow_redirects=False, timeout=(6, 20),
                                  headers={"User-Agent": "Mozilla/5.0 (compatible; gikai-map-hokkaido/1.0)",
                                           "Cache-Control": "no-cache, no-store"}) as response:
                if response.status_code != 200:
                    raise Offline(f"掲載元の応答 {response.status_code}")
                raw = bytearray()
                for chunk in response.iter_content(65536):
                    self.remaining -= len(chunk)
                    check(self.remaining >= 0 and len(raw) + len(chunk) <= 6 * MIB
                          and time.monotonic() < self.deadline, "応答容量・時間の上限に到達")
                    raw.extend(chunk)
                return bytes(raw)
        finally:
            self.last = time.monotonic()


def compact(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def one(pattern, text):
    hits = re.findall(pattern, text, re.S)
    check(len(hits) == 1, "見出しまたは出典リンクの欠落・重複")
    return hits[0]


def eb_links(text):
    links = re.findall(r'<a href="/site/gijiroku1/([0-9]{1,9}\.html)">([^<]+)</a>', text)
    check(links and len(links) == text.count("<li") == text.count("<a "), "江別の一覧に未解釈のリンク")
    return links


def eb_catalog(get, years):
    html = get(EB + "list257.html").decode()
    check(compact(one("<h1>(.*?)</h1>", html)) == "本会議会議録の閲覧", "江別の本会議一覧ではない")
    anchors = eb_links(one(r"section_information_head\]\] -->(.*?)<!-- \[\[section_information_tail", html))
    available = {}
    for page, label in anchors:
        if label.startswith("平成"):
            continue
        era = one(r"^令和(元|[0-9]{1,2})年分の目次$", compact(label))
        year = 2018 + (1 if era == "元" else int(era))
        check(year not in available and page not in available.values(), "江別の年別一覧が重複")
        available[year] = page
    meetings = []
    for year in years:
        if year > max(available):
            continue
        check(year in available, "江別の年別一覧が欠落")
        era = eb.era_str(year)
        html = get(EB + available[year]).decode()
        check(compact(one("<h1>(.*?)</h1>", html)) == "会議録" + era, "江別の年別一覧の年が不一致")
        body = one('<div id="main_body">(.*?)<div id="section_footer">', html)
        sections = re.split(r"<h2>(.*?)</h2>", body, flags=re.S)
        check(len(sections) > 1 and "<a " not in sections[0] and body.count("<h2") == len(sections)//2,
              "江別の会議見出しが不明")
        for label, section in zip(sections[1::2], sections[2::2]):
            title = compact(eb.extract_body(label))
            seq, kind = one(r"^第([1-9][0-9]?)回(定例会|臨時会)$", title)
            cid = year * 10000 + eb.TYPE_FLAGS[kind] * 100 + int(seq)
            days = []
            for page, name in eb_links(section):
                month, day = one(r"^" + era + r"([0-9]{1,2})月([0-9]{1,2})日(?:（[^（）]{1,20}）)?$", name)
                days.append(dict(name=name, date=date(year, int(month), int(day)).isoformat(), url=EB + page))
            if kind == "定例会":
                check(days[0]["name"].endswith("（初日）") and days[-1]["name"].endswith("（最終日）"),
                      "江別の定例会の初日または最終日が欠落")
            meetings.append(dict(id=cid, name=era + title, days=days))
    return available, meetings


def eb_body(get, meeting, index):
    day = meeting["days"][index]
    html = get(day["url"]).decode()
    title = one("<h1>(.*?)</h1>", html)
    label = day["name"].split("（")[0]
    expected = meeting["name"][:-3] + "江別市議会" + meeting["name"][-3:] + f"会議録（第{index+1}号）" + label
    check(compact(title) == compact(expected), "江別の会議名・号数・日付が不一致")
    body = eb.extract_body(one('<div id="main_body">(.*?)<div id="section_footer">', html)).rstrip("\u200b").strip()
    normal = compact(body)
    end = "閉会" if index + 1 == len(meeting["days"]) else "散会"
    check(normal.startswith("1出席議員") and "議事次第" in normal and re.search("◎開[議会]宣告", normal)
          and re.search(r"午[前後]\d+時\d+分" + end + "$", normal), "江別の本文に欠落")
    return title + "\n\n" + body


def iw_list_url(year):
    return IW + urlencode(dict(ACT=100, KTYP="0,1,2,3", SORT=0, FYY=year, FMM="", FDD="",
                               TYY=year, TMM="", TDD="", KGTP=1))


def iw_catalog(get, years):
    meetings, listings = [], []
    for year in years:
        html = get(iw_list_url(year)).decode("shift_jis")
        check("<TITLE>会議日程一覧</TITLE>" in html, "岩見沢の会議一覧ではない")
        rows = iw.parse_meetings_html(html)
        listings.append(rows)
        if not rows and "<P>該当する発言は存在しませんでした。<P>" in html and "ACT=200" not in html:
            continue
        total = int(one(r"([0-9]+)件の日程がヒットしました", html))
        links = re.findall(r"winopen\('voiweb\.exe\?ACT=200&([^']+)'\)", html)
        check(total == len(rows) == len(links), "岩見沢の日程数が不一致")
        grouped = {}
        for row, link in zip(rows, links):
            params = parse_qs(link, encoding="shift_jis", errors="strict")
            expected = dict(KGTP="1", FYY=str(year), TYY=str(year), KGNO=str(row["kgno"]),
                            FINO=str(row["fino"]), UNID=row["unid"],
                            TITL_SUBT=row["council_title"] + "−" + row["schedule_name"])
            check(all(params.get(k) == [v] for k, v in expected.items()), "岩見沢の掲載元の会議・日程が不一致")
            grouped.setdefault(number(row["kgno"]), []).append(row)
        for cid, group in grouped.items():
            name = group[0]["council_title"]
            check(re.fullmatch(eb.era_str(year) + r"第[1-9][0-9]?回(?:定例会|臨時会)", name)
                  and all(row["council_title"] == name for row in group), "岩見沢の会議名・年が不一致")
            check(len(group) >= 3 and group[0]["schedule_name"].endswith("-目次")
                  and group[-1]["schedule_name"].endswith("-付録"), "岩見沢の目次・付録が欠落")
            days = []
            # 目次・付録は範囲照合にだけ用い、本文のダウンロード・保存はしない。
            for index, row in enumerate(group[1:-1], 1):
                label, fino = row["schedule_name"], number(row["fino"])
                month, day = one(r"^([0-9]{2})月([0-9]{2})日-" + f"{index:02d}号$", label)
                unid = f"K_R{year-2018:02d}{month}{day}00{index:02d}1"
                check(unid == row["unid"], "岩見沢の文書番号と日程が不一致")
                url = IW + f"ACT=200&KTYP=0,1,2,3&KGTP=1&FYY={year}&TYY={year}&KGNO={cid}&FINO={fino}&UNID={unid}"
                days.append(dict(name=label, date=date(year, int(month), int(day)).isoformat(), url=url))
            check(group[0]["schedule_name"][:6] == days[0]["name"][:6]
                  and group[-1]["schedule_name"][:6] == days[-1]["name"][:6], "岩見沢の開閉会日が不一致")
            meetings.append(dict(id=cid, name=name, days=days))
    return listings, meetings


def iw_body(get, meeting, index):
    day = meeting["days"][index]
    dt = date.fromisoformat(day["date"])
    year, fino = dt.year, one(r"&FINO=(\d+)&", day["url"])
    frame = get(day["url"]).decode("shift_jis")
    check(one("<TITLE>(.*?)</TITLE>", frame) == meeting["name"] + "−" + day["name"],
          "岩見沢の会議名・号数・日付が不一致")
    link = one(r'<FRAME SRC="voiweb\.exe\?ACT=203&([^"]+)"', frame)
    huid = one(r"&HUID=([1-9][0-9]{0,9})&", link)
    check(f"&KGTP=1&FYY={year}&TYY={year}&" in link and f"&FINO={fino}&" in link
          and link.endswith("#HUID" + huid), "岩見沢の本文リンクと日程が不一致")
    url = (IW + f"ACT=203&KTYP=0,1,2,3&KGTP=1&FYY={year}&TYY={year}"
           + f"&FINO={fino}&HATSUGENMODE=1&HYOUJIMODE=0&HUID={huid}&STYLE=0")
    text = iw.clean_body_html(iw.decode_gijiroku_html(get(url), url))
    normal = compact(text)
    header = meeting["name"] * 2 + f"岩見沢市議会会議録令和{year-2018}年{dt.month}月{dt.day}日岩見沢市議会議場"
    end = "閉会" if index + 1 == len(meeting["days"]) else "散会"
    check(normal.startswith(header) and "議事日程" in normal and "ここに署名する。" in normal
          and normal.endswith("署名議員署名議員") and re.search(end + r"午[前後]\d+時\d+分", normal),
          "岩見沢の本文の会議名・日付・閉会・署名欄が不一致")
    return text

def published(root, slug):
    council, system = CITIES[slug]
    for prefix in ("", "site/"):
        city = catalog(root, prefix)[slug]
        check(city.get("active") is True and city["system"] == system and city["council_name"] == council
              and city.get("minutes_access") is None and city.get("minutes_status") != "unavailable"
              and (slug != "iwamizawa" or city["gijiroku_subdomain"] == "iwamizawa-gikai"), "台帳・公開対象が不一致")
    cap = json.loads(read(root, "site/data/_city-capabilities.json"))["cities"][slug]
    check(cap["capabilities"]["minutes"] is True and cap["paths"]["minutes"] == "minutes/index.json",
          "会議録の公開対象外")
    return read_both(root, slug, "index.json")


def read_both(root, slug, filename):
    path = f"data/{slug}/minutes/{filename}"
    content = read(root, path)
    check(read(root, "site/" + path) == content, "元データと公開データが不一致")
    return content


def known_days(root, slug, index, years):
    refs = json.loads(read(root, "site/scripts/iwamizawa-sources.json")) if slug == "iwamizawa" else {}
    known = {}
    for row in index:
        if int(row["year"]) not in years:
            continue
        cid = number(row["council_id"])
        source = json.loads(read_both(root, slug, f"{cid}.json"))
        check(cid not in known and source["council_id"] == cid and source["name"] == row["name"]
              and row["schedule_count"] == len(source["schedules"]), "保存済みの会議名・日程が不一致")
        days = []
        for schedule in source["schedules"]:
            label = schedule["name"]
            if slug == "iwamizawa" and label.endswith(("-目次", "-付録")):
                continue
            month, day = one(r"(\d+)月(\d+)日", label)
            dt = date(int(row["year"]), int(month), int(day)).isoformat()
            if slug == "ebetsu":
                url = schedule["minutes"][0]["source_url"]
            else:
                ref = refs[f"{cid}/{schedule['schedule_id']}"]
                check(ref["date"] == dt, "岩見沢の既存出典の日付が不一致")
                url = ref["url"]
            days.append(dict(name=label, date=dt, url=url))
        known[cid] = dict(id=cid, name=row["name"], days=days)
    return known


def snapshot(slug, get, years, known, today):
    listing, extract = (eb_catalog, eb_body) if slug == "ebetsu" else (iw_catalog, iw_body)
    header, meetings = listing(get, years)
    by_id = {m["id"]: m for m in meetings}
    check(meetings and len(by_id) == len(meetings) == len({m["name"] for m in meetings})
          and all(by_id.get(cid) == row for cid, row in known.items()), "既存会議の出典・日程変更または一覧の欠落・重複")
    seen_urls, seen_dates, sequences = set(), set(), {}
    for m in meetings:
        year, seq, kind = one(r"^令和(\d+)年第(\d+)回(定例会|臨時会)$", m["name"])
        sequences.setdefault((year, kind), set()).add(int(seq))
        dates = [d["date"] for d in m["days"]]
        check(dates == sorted(dates) and dates[-1] <= today.isoformat(), "開催順不整合または未来日")
        for day in m["days"]:
            check(day["date"] not in seen_dates and day["url"] not in seen_urls, "開催日・出典の重複")
            seen_dates.add(day["date"])
            seen_urls.add(day["url"])
    check(all(values == set(range(1, max(values) + 1)) for values in sequences.values()), "会議の回次に欠落")
    # まとめて掲載された場合も会議は分割しない。上限を超える分は次回、古い順に再照合する。
    incoming = [m for m in meetings if m["id"] not in known]
    selected, remaining = set(), 15
    for m in sorted(incoming, key=lambda item: item["days"][0]["date"]):
        if len(selected) >= 3 or len(m["days"]) > remaining:
            break
        selected.add(m["id"])
        remaining -= len(m["days"])
    check(not incoming or selected, "単一会議の日数が上限を超過")
    new = [m for m in incoming if m["id"] in selected]
    for m in new:
        for index, day in enumerate(m["days"]):
            text = extract(get, m, index)
            check(1000 <= len(text) <= 600000 and not re.search(r"[\ufffd\x00-\x08\x0b\x0c\x0e-\x1f]|</?[a-zA-Z][^>]*>", text),
                  "本文の長さ・文字化け・タグを要確認")
            day["text"] = text
    return header, meetings, new, len(incoming) - len(new)


def collect(root, get, today):
    rows = []
    for slug in CITIES:
        try:
            baseline = published(root, slug)
            index = json.loads(baseline)
            latest = max(int(row["year"]) for row in index)
            check(today.year - 2 <= latest <= today.year, "最終収録年を要確認")
            # 年初に当年分が未掲載でも、前年と最後の収録年の追記を拾う。
            years = range(today.year, min(today.year - 1, latest) - 1, -1)
            known = known_days(root, slug, index, years)
            first = snapshot(slug, get, years, known, today)
            second = snapshot(slug, get, years, known, today)
            check(first == second, "一覧・出典・本文の二度の照合が不一致")
            new, deferred = first[2:]
            rows.append(dict(slug=slug, status="checked", index_sha256=sha(baseline), meetings=new,
                             deferred=deferred, digest=sha(json_bytes(new))))
            print(f"{slug}: 照合済み 新着{len(new)}会議、次回{deferred}会議")
        except Exception as error:
            reason = str(error) if isinstance(error, CheckError) else type(error).__name__
            print(f"::warning::{slug} 保留 {reason}", file=sys.stderr)
            offline = isinstance(error, (Offline, requests.RequestException))
            rows.append(dict(slug=slug, status="unreachable" if offline else "held"))
    return dict(date=today.isoformat(), checkedAt=datetime.now(JST).isoformat(), rows=rows)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(mode=0o700, exist_ok=False)
    with requests.Session() as session:
        report = collect(ROOT, Network(session), datetime.now(JST).date())
    tmp = args.output / "pending.json"
    tmp.write_bytes(json_bytes(report))
    tmp.replace(args.output / "report.json")


if __name__ == "__main__":
    main()
