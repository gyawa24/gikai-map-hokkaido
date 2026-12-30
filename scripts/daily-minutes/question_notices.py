"""千歳市の一般質問通告を本会議録と分けて照合する。既存の通告は上書きしない。"""
import argparse
from datetime import date
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import time
import unicodedata
from urllib.parse import urljoin

import requests

ROOT = Path(__file__).resolve().parents[2]
OFFICIAL = "https://www.city.chitose.lg.jp"
INDEX = OFFICIAL + "/c70/1002791/1002819/1002821/1003992.html"
PDF = re.compile(re.escape(OFFICIAL + "/_res/projects/default_project/_page_/001/003/992/") +
                 r"[A-Za-z0-9_-][A-Za-z0-9_.-]*\.pdf", re.I)
MEETING = re.compile(r"令和([1-9][0-9]?)年第([1-9])回定例会")
OUTPUT = "chitose/question-notices.json"
FILES = (ROOT / "data" / OUTPUT, ROOT / "site/data" / OUTPUT)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def squash(text):
    return "".join(text.split())


def label(fragment):
    return squash(unicodedata.normalize("NFKC", unescape(re.sub("<[^>]*>", "", fragment))))


def source(page):
    heads = [label(h) for h in re.findall(r"<h2\b[^>]*>(.*?)</h2>", page, re.S | re.I)]
    matches = [m for h in heads if (m := re.fullmatch(MEETING.pattern + "審議日程", h))]
    require(len(matches) == 1 and "千歳市議会定例会審議日程" in label(page), "定例会の日程見出しが不明")
    era, nth = matches[0].groups()
    meeting = f"令和{era}年第{nth}回定例会"
    links = [(urljoin(INDEX, unescape(url)), label(title)) for url, title in re.findall(
        r"""<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>(.*?)</a>""", page, re.I | re.S)
        if "一般質問通告書" in label(title)]
    if not links:
        require("一般質問通告書" not in label(page), "通告書のリンクが不明")
        return None
    require(len(links) == 1, "通告書の候補が複数")
    url, title = links[0]
    require(PDF.fullmatch(url) and re.fullmatch(
        rf"(?:令和{era}年)?第{nth}回定例会一般質問通告書(?:\(PDF[^)]*\))?", title), "通告書のURLまたは会議名が不一致")
    dates = []
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", page, re.S | re.I):
        cols = [label(x) for x in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S | re.I)]
        if "一般質問" not in "".join(cols):
            continue
        require(len(cols) == 3 and cols[1] == "本会議", "一般質問日程の列が不明")
        day = re.fullmatch(r"(\d+)月(\d+)日\(([月火水木金土日])曜日\)", cols[0])
        require(day, "日程の日付が不明")
        held = date(int(era) + 2018, int(day[1]), int(day[2]))
        require("月火水木金土日"[held.weekday()] == day[3], "一般質問の曜日が不一致")
        dates.append(held.isoformat())
    require(dates and dates == sorted(set(dates)), "一般質問の日付に重複または欠落")
    return dict(meeting=meeting, url=url, dates=dates)


def read_url(url):
    require(url == INDEX or PDF.fullmatch(url), "想定外のURL")
    headers = {"User-Agent": "chihougikai.com/1.0 (public council notices)"}
    with requests.get(url, headers=headers, timeout=(8, 25), allow_redirects=False, stream=True) as response:
        require(response.status_code == 200, f"市公式資料を取得できません HTTP {response.status_code}")
        data = bytearray()
        for chunk in response.iter_content(65536):
            data.extend(chunk)
            require(len(data) <= 5_000_000, "資料のサイズが想定外")
    return bytes(data)


def extract(raw, mode):
    require(raw.startswith(b"%PDF-"), "PDFではありません")
    return subprocess.run(["pdftotext", mode, "-enc", "UTF-8", "-", "-"], input=raw, timeout=20,
                          capture_output=True, check=True).stdout.decode("utf-8")


def parse(text, names):
    # PDFの順序記号はNFKCで日付の末尾と合体してしまうため、先に分離する。
    rows = []
    for page, sheet in enumerate(text.strip().split("\f"), 1):
        lines = [squash(line) for line in sheet.splitlines() if line.strip()]
        require(5 <= len(lines) <= 100 and lines[0] == "一般質問通告書" and "\ufffd" not in sheet,
                f"{page}ページの通告書の見出しまたは文字が不明")
        when = re.fullmatch(r"〈質問日[：:][ＲR](\d+)[．.](\d+)[．.](\d+)([①-⑳])〉", lines[1])
        who = re.fullmatch(r"【([^【】]+)】(.+)", lines[2])
        require(when and who, f"{page}ページの日付・順番・氏名が不明")
        matches = [name for name in names if squash(name) == who[1]]
        require(len(matches) == 1, f"{page}ページの氏名を名簿で一意に照合できません")
        day = date(2018 + int(when[1]), int(when[2]), int(when[3]))
        items = []
        for line in lines[3:]:
            main = re.fullmatch(r"([０-９]+)(.+)", line)
            detail = re.fullmatch(r"（(\d+)）(.+)", line)
            if main and int(main[1]) == len(items) + 1:
                items.append(dict(title=main[2], details=[]))
            elif detail and items and int(detail[1]) == len(items[-1]["details"]) + 1:
                items[-1]["details"].append(detail[2])
            else:
                raise ValueError(f"{page}ページの項目番号か改行を確認してください")
        rows.append(dict(date=day.isoformat(), order=int(unicodedata.numeric(when[4])),
                         page=page, name=matches[0], items=items))
    return rows


def validate(session):
    match = MEETING.fullmatch(session["meeting"])
    require(match and PDF.fullmatch(session["url"]) and re.fullmatch("[a-f0-9]{64}", session["sha256"]),
            "通告書の出典に不備")
    days = {}
    names = set()
    for page, row in enumerate(session["rows"], 1):
        day = row["date"]
        name = squash(row["name"])
        require(date.fromisoformat(day).year == 2018 + int(match[1]) and page == row["page"], "年度かページの不一致")
        require(row["order"] == days.get(day, 0) + 1 and name and name not in names, "通告順の欠落または氏名の重複")
        require(not days or max(days) <= day, "質問の日付が前後")
        days[day] = row["order"]
        names.add(name)
        require(row["items"] and all(item["details"] and all(isinstance(value, str) and value.strip()
                for value in [item["title"], *item["details"]]) for item in row["items"]), "質問項目の欠落")
    require(days and list(days) == session["dates"], "議会日程と通告書の日付が不一致")
    return int(match[1]), int(match[2])


def checked_sessions(data):
    require(data["index"] == INDEX and data["city"] == "chitose", "対象の議会が不一致")
    sessions = data["sessions"]
    keys = [validate(x) for x in sessions]
    require(keys == sorted(set(keys), reverse=True) and len(set(x["url"] for x in sessions)) == len(keys),
            "定例会または出典が重複")
    return sessions


def collect(data, names, get=read_url, delay=time.sleep):
    sessions = checked_sessions(data)
    info = source(get(INDEX).decode("utf-8"))
    if info is None:
        return "現在の通告書は未掲載。既存の掲載分を維持"
    delay(1)
    first = get(info["url"])
    digest = sha256(first).hexdigest()
    if sessions and sessions[0]["meeting"] == info["meeting"]:
        known = sessions[0]
        require(all(known[k] == v for k, v in info.items()) and digest == known["sha256"],
                "掲載済み通告の変更を検出。上書きせず保留")
        return "通告書の変更なし"
    delay(1)
    require(info == source(get(INDEX).decode("utf-8")), "再取得で日程・出典が不一致")
    delay(1)
    second = get(info["url"])
    require(first == second, "再取得で通告書が不一致")
    rows = parse(extract(first, "-layout"), names)
    require(rows == parse(extract(second, "-raw"), names), "PDFの読み取り順で内容が不一致")
    session = dict(**info, sha256=digest, rows=rows)
    key = validate(session)
    if sessions:
        require(key > validate(sessions[0]) and info["dates"][0] > sessions[0]["dates"][-1],
                "掲載済みより前の会議")
        require(all(x["url"] != info["url"] for x in sessions), "過去の通告書とURLが重複")
    sessions.insert(0, session)
    return f'{info["meeting"]}の通告 {len(rows)}件を照合'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--write", action="store_true", help="市の公表資料を照合し、検証済みの新着に限り追記")
    modes.add_argument("--check", action="store_true", help="手元の通告書と公開用コピーを点検")
    args = parser.parse_args()
    if not any(p.exists() for p in FILES) and args.write:
        data = dict(city="chitose", index=INDEX, sessions=[])
    else:
        require(all(p.is_file() and not p.is_symlink() for p in FILES)
                and FILES[0].read_bytes() == FILES[1].read_bytes(), "通告書の原本と公開用コピーが不一致")
        data = json.loads(FILES[0].read_text(encoding="utf-8"))
        require(checked_sessions(data), "通告情報の欠落")
    if args.check:
        print("一般質問通告書を検証済み")
        return
    names = [m["name"] for m in json.loads((ROOT / "data/chitose/members.json").read_text(encoding="utf-8"))]
    count = len(data["sessions"])
    print(collect(data, names))
    if len(checked_sessions(data)) > count:
        raw = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
        for p in FILES:
            p.with_suffix(".json.tmp").write_bytes(raw)
        for p in FILES:
            p.with_suffix(".json.tmp").replace(p)


if __name__ == "__main__":
    main()
