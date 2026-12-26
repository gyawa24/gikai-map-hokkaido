"""千歳市一般会計の補正議案説明を事業に対応付ける。議決原本との照合は呼び出し側で行う。

金額の原典は本会議での総務部長による歳出の説明。議案説明だけで成立とは判断しない。
当初額に対する差分を掲載し、流用・繰越を含む「予算現額」や決算額としては扱わない。
"""
from collections import Counter
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
OFFICIAL = "https://ssp.kaigiroku.net/tenant/chitose/MinuteView.html"
RECORD = "https://chihougikai.com/chitose/minutes/"
NEWSLETTER = "https://www.city.chitose.lg.jp/_res/projects/default_project/_page_/001/004/249/213.pdf"

# (年度, 一般会計補正回) → 議案番号、本会議ID、日程ID、発言ID、議案説明日、発言ページ、正規化本文のSHA256。
# 令和7年度第5・6回は専決処分。掲載事業の金額には結び付けない。
REVIEWED = {
    (2025, 1): (1, 567, 3, 55, "2025-06-30", 3, "bb3bcca8901e0632d2316edc84cb01ab874c62a6e118fb2de0a432a6fa7cd512"),
    (2025, 2): (1, 572, 2, 47, "2025-09-18", 1, "c1cc5e6bf8ce72e21e3d24446d906f965fe47928a5cd2c8c3bea34ee681b6bb6"),
    (2025, 3): (1, 575, 2, 50, "2025-12-01", 1, "ae4803eb13466afc4ccfcaf6a4fb4170146b6f42f6aa42ded9e69ee210f86998"),
    (2025, 4): (19, 575, 7, 38, "2025-12-12", 11, "e601ddc5b9f4e999e12e157474d6866684bb35b8c77c02e2f0dced3d14ee7a00"),
    (2025, 7): (1, 578, 2, 83, "2026-03-02", 2, "fbaf1e08f1bcd707f3e495439b9203fc8bf6680572efa4f9a84a184feaa6d62f"),
    (2025, 8): (34, 578, 8, 50, "2026-03-26", 17, "e5a495d567a385b87ea666d4cc1a3074cff7c01364055ae562f335bf2c3d709d"),
    (2026, 1): (35, 578, 8, 59, "2026-03-26", 17, "8a183530631b10c38da39c0049df246038a2aa1217778ca9de9a9eab52153075"),
    (2026, 2): (1, 583, 2, 73, "2026-06-01", 1, "900d32b37508a16e925553b450536d4526031a4fc3064212df69c6dd08268ff2"),
    (2026, 3): (23, 583, 7, 38, "2026-06-16", 12, "7dec25fc3427fd54f8459dde7785ff71b97718ac9b512b77db10d9610ab4a9a7"),
}

# 本文を人手で確認した増減額（千円）。None は財源内訳の変更のみ。
# 同じ歳出の科目・事業や合計・内訳は別の閲覧単位。項目間で合算しない。
DETAILS = {
    (2025, 1): [
        ("after-school", None, "企業版ふるさと納税の寄附に伴う財源の変更。"),
        ("commerce", None, "企業版ふるさと納税の寄附に伴う財源の変更。"),
    ],
    (2025, 2): [
        ("bears", 6546, "ヒグマの出没増加と緊急銃猟制度の開始に伴う対策費。"),
        ("school-center", 30210, "食材費の高騰に対応。内訳の給食提供業務経費と同じ補正。"),
        ("school-lunch", 30210, "学校給食の食材費の高騰に対応。給食センター費に含む。"),
    ],
    (2025, 3): [
        ("sme", 8200, "中小企業振興融資の利用増加に伴う追加。"),
        ("fire-tools", 5220, "陽圧式化学防護服5着の更新を前倒し。"),
    ],
    (2025, 7): [
        ("bibi", 812249, "不用額を整理し、美々南通跨線橋の整備などを前倒し。"),
        ("bus", -55219, "事業費の確定に伴う減額。"),
        ("semiconductor", -5217, "事業費の確定に伴う減額。"),
        ("donation", 119983, "寄附見込みの上方修正に伴う歳出の増額。"),
        ("airport", -5619, "事業の一部見直しに伴う減額。"),
        ("yamato", -14916, "不用額を整理。補助金の増額に伴い財源内訳も変更。"),
        ("child-health", -48357, "給付実績が想定を下回ったため減額。"),
        ("nursery", 79972, "公定価格の改定に伴う給付費の追加。"),
        ("local-care", 21816, "公定価格の改定に伴う給付費の追加。"),
        ("open-care", -13687, "補助金の支給実績が想定を下回ったため減額。"),
        ("assistance", 179941, "生活保護基準の改定の影響を受けた人への追加給付に対応。"),
        ("vaccine", -93187, "予防接種経費の実績が想定を下回ったため減額。"),
        ("waste-union", -32365, "焼却施設の売電収入増加に伴う市の負担金の減額。"),
        ("business", -4654, "農業振興費の事業費の確定に伴う減額。"),
        ("industry", -18570, "補助実績の見込みに合わせて減額。企業版ふるさと納税で財源内訳も変更。"),
        ("plow", 47534, "事業費の確定と除雪トラック1台の購入の前倒し。"),
        ("roads", 128893, "市道の舗装工事を前倒し。起債の変更に伴い財源内訳も変更。"),
        ("bridge", 872027, "第4長都橋など4橋の修繕工事を前倒し。"),
        ("street-29", 12029, "工期延長による資材・労務費の上昇分や除雪費などを追加。"),
        ("evacuation", -6405, "事業費の確定に伴う減額。"),
        ("primary-sound", -3000, "事業費の確定に伴う減額。"),
        ("primary-work", 157676, "緑小学校と桜木小学校のトイレ改修を前倒し。"),
        ("school-cooling", -20000, "事業費の確定に伴う減額。"),
        ("university-equipment", -23290, "事業費の確定に伴う減額。"),
        ("hospital", 444745, "救急・小児・周産期医療の収支不足や起債元金などに対応。"),
    ],
    (2026, 1): [
        ("primary-ict", 29727, "部品価格の高騰に伴い、教員用端末480台の更新費を追加。"),
        ("middle-ict", 13625, "部品価格の高騰に伴い、教員用端末220台の更新費を追加。"),
        ("school-ict", 43352, "小学校と中学校の教員用端末の更新費を合算。各校種の補正と重複。"),
    ],
    (2026, 2): [
        ("autonomous-bus", -183480, "量産車両の開発の遅れなどから、年度内の実証実験を見送り。"),
        ("housing", None, "企業版ふるさと納税の寄附に伴う財源の変更。"),
        ("osatsu", None, "企業版ふるさと納税の寄附に伴う財源の変更。"),
        ("employment", None, "企業版ふるさと納税の寄附に伴う財源の変更。"),
        ("parks", 8300, "訓練交付金を活用し、市内5公園のスプリング遊具の更新を前倒し。"),
    ],
}


def normalize(text):
    return "".join(unicodedata.normalize("NFKC", text).split())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sources(record):
    _, council, schedule, minute, day, part, _ = record
    return [
        {"label": f"公式会議録 {day} 本会議", "url": OFFICIAL +
         f"?council_id={council}&schedule_id={schedule}&is_search=false&view_years={day[:4]}"},
        {"label": "総務部長の補正予算説明", "url": RECORD +
         f"{council}/records/{part}#minute-{schedule}-{minute}"},
    ]


def event(key, record, yen, note):
    return dict(year=key[0], number=key[1], bill=record[0],
                kind="funding" if yen is None else "amount", deltaYen=yen, note=note,
                sources=sources(record))


# 口頭説明の「1億2,345万6,000円」を円で扱う。千円未満、桁区切りの不整合は採らない。
PART = r"(?:[1-9],[0-9]{3}|[1-9][0-9]{0,3})"
AMOUNT = rf"(?:{PART}億)?(?:{PART}万)?(?:{PART})?円"
TITLE = re.compile(r"議案第([1-9]\d?)号は、令和([1-9]\d?)年度千歳市一般会計補正予算\(第([1-9]\d?)回\)であります。")
CHANGE = rf"(に|から)、?それぞれ({AMOUNT})を(追加|減額)し、歳入歳出予算の総額を、?それぞれ({AMOUNT})と"
OPEN = re.compile("歳入歳出予算の総額" + CHANGE)
CLOSE = re.compile(rf"以上、歳出(に|から)({AMOUNT})を(追加|減額)し、歳出合計を({AMOUNT})と")


def amount(text):
    m = re.fullmatch(rf"(?:({PART})億)?(?:({PART})万)?({PART})?円", text)
    if not m:
        return None
    value = sum(int((v or "0").replace(",", "")) * unit
                for v, unit in zip(m.groups(), [100_000_000, 10_000, 1]))
    return value if value and value % 1000 == 0 else None


def signed(particle, text, direction):
    value = amount(text)
    if value and particle == "に" and direction == "追加":
        return value
    if value and particle == "から" and direction == "減額":
        return -value
    return None


def expenditure(text):
    """一般会計の提案説明に限り、冒頭・末尾にある歳出増減額と補正後総額の双方を照合。"""
    titles = list(TITLE.finditer(text))
    if len(titles) != 1 or titles[0].start() > 160:
        return None
    title = titles[0]
    block = re.split(r"議案第\d+号は、", text[title.end():], maxsplit=1)[0]
    start, end = OPEN.search(block), CLOSE.search(block)
    if not start or not end or start.end() >= end.start():
        return None
    if len(OPEN.findall(block)) != 1 or len(CLOSE.findall(block)) != 1:
        return None
    a, b = start.groups(), end.groups()
    if not signed(*a[:3]) or signed(*a[:3]) != signed(*b[:3]) or not amount(a[3]) or amount(a[3]) != amount(b[3]):
        return None
    detail = block[start.end():end.start()]
    if "歳入歳出補正予算事項別明細書の歳出" not in detail or "特別会計補正予算" in detail:
        return None
    bill, era, number = map(int, title.groups())
    return (era + 2018, number), bill, detail


def single_delta(name, detail):
    """一つの事業が一度だけ示される単純な補正。複数の事業が並ぶ説明は人手で確認する。"""
    if detail.count(name) != 1:
        return None
    line = next(s for s in detail.split("。") if name in s)
    if re.search("財源|振替|流用|繰越|内訳|内数|債務負担|限度額|訂正|のうち|うち、", line):
        return None
    if len(re.findall(r"円の(?:追加|減額)", line)) != 1:
        return None
    title = re.escape(name)
    delta = rf"(に|から)({AMOUNT})の(追加|減額)は、"
    # 語尾だけの一致（下水道事業繰出金→水道事業繰出金）を排除。
    if re.search("及び|並びに|又は|または|など|ほか", line.split("円の", 1)[0]):
        return None
    match = re.search(rf"(?:^|、){title}{delta}", line)
    if match and re.match(r"[^、。]+(?:費|金|料)であり", line[match.end():]):
        return None
    if not match:
        match = re.search(rf"(?:^|、)[0-9]+目[^、。]+?{delta}{title}であり、", line)
    return signed(*match.groups()) if match else None


def reports(minutes_dir):
    """既存のページ割りをそのまま利用し、本文・発言者・日程・参照先を同時に検査。"""
    folder = Path(minutes_dir)
    entries = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    files = []
    for row in entries:
        if row["year"] not in ("2025", "2026", "2027") or "本会議" not in row["type_label"]:
            continue
        council = row["council_id"]
        require(type(council) is int and council > 0 and row["file"] == f"{council}.json", "会議ファイルが不正")
        files.append(row)
    # 2025年の掲載済みの会議台帳に日程件数の欄がないため、この年だけ欠落を認める。
    script = """
import {recordPages} from './site/src/lib/recordPages.mjs';
import fs from 'node:fs';
import path from 'node:path';
const records = [];
for (const row of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  const session = JSON.parse(fs.readFileSync(path.join(process.argv[1], row.file), 'utf8'));
  if (['year','council_id','name','type_label'].some(key => row[key] !== session[key]) ||
      ((row.year !== '2025' || 'schedule_count' in row) && row.schedule_count !== session.schedules.length)) {
    throw Error('会議台帳が一致しません');
  }
  for (const [part, {schedule,items}] of recordPages(session).entries()) {
    for (const m of items) {
      if (m.minute_type === '◎答弁' && m.title.endsWith('総務部長') &&
          m.text.replace(/\\s/gu,'').includes('一般会計補正予算')) {
        records.push([row.council_id, schedule.schedule_id, m.minute_id, row.year,
                      schedule.name, part + 1, m.text, row.start_date, row.end_date]);
      }
    }
  }
}
process.stdout.write(JSON.stringify(records));
"""
    out = subprocess.run(["node", "--input-type=module", "-e", script, str(folder.resolve())],
                         cwd=ROOT, input=json.dumps(files), text=True, check=True, timeout=60, capture_output=True)
    for council, schedule, minute, year, label, part, text, first, last in json.loads(out.stdout):
        require(all(type(n) is int and n > 0 for n in (schedule, minute)), "発言番号が不正")
        match = re.match(r"^(\d{1,2})月(\d{1,2})日", normalize(label))
        require(match, "議案説明の日付不明")
        day = date(int(year), *map(int, match.groups())).isoformat()
        require(first <= day <= last, "議案説明の日程が不一致")
        body = normalize(text)
        parsed = expenditure(body)
        if parsed:
            key, bill, detail = parsed
            record = (bill, council, schedule, minute, day, part, sha256(body.encode()).hexdigest())
            yield key, record, detail


def candidates(projects, minutes_dir, include_reviewed=False):
    """新着の候補。呼び出し側で議会・年度・補正回・議案番号・可決結果を照合して初めて採用する。"""
    rows = list(reports(minutes_dir))
    counts = Counter(key for key, _, _ in rows)
    names = Counter(normalize(p["name"]) for p in projects)
    output = []
    for key, record, detail in sorted(rows):
        year, number = key
        if counts[key] != 1 or year not in (2025, 2026):
            continue
        if not include_reviewed and (year != 2026 or number < 4):
            continue
        if not f"{year}-03-01" <= record[4] <= f"{year + 1}-03-31":
            continue
        events = {}
        for project in projects:
            name = normalize(project["name"])
            if names[name] > 1 or project["scope"] != "事業":
                continue
            base = project["amount" if year == 2026 else "previous"]
            delta = single_delta(name, detail)
            if delta is not None and base is not None and base * 1000 + delta >= 0:
                events[project["id"]] = event(key, record, delta, "本会議の補正予算説明から金額を抽出。")
        output.append(dict(year=year, number=number, bill=record[0], council=record[1], date=record[4], events=events))
    return output


def build(projects, minutes_dir=None):
    """確認済みの補正。配信前は minutes_dir を指定し、公開台帳と同じ発言を再照合する。"""
    index = {p["id"]: p for p in projects}
    require(len(index) == len(projects), "予算の事業IDが重複")
    verified = {}
    if minutes_dir is not None:
        for key, record, detail in reports(minutes_dir):
            if key in REVIEWED:
                require(key not in verified and REVIEWED[key] == record, f"補正説明の重複・不一致 {key}")
                verified[key] = detail
        require(verified.keys() == REVIEWED.keys(), "確認済みの補正説明が不足")
    data = {}
    for key, entries in DETAILS.items():
        for code, thousands, note in entries:
            require(code in index, f"事業IDが不明 {code}")
            if verified and code != "school-ict":
                title = normalize(index[code]["name"])
                require(title in verified[key], f"事業名が一致しません {code}")
                if thousands is not None:
                    values = {signed(*v) for s in verified[key].split("。") if title in s
                              for v in re.findall(rf"(に|から)({AMOUNT})の(追加|減額)", s)}
                    require(thousands * 1000 in values, f"補正額が一致しません {code}")
                else:
                    require(any(title in s and "財源内訳" in s for s in verified[key].split("。")), "財源内訳が不明")
            yen = None if thousands is None else thousands * 1000
            data.setdefault(code, []).append(event(key, REVIEWED[key], yen, note))
    # 第213号は主な事業の掲載額だけを示す。一般会計合計の増減方向を個別事業に当てはめない。
    require(index["osatsu"]["name"] == "長都駅前遊びと学びの複合施設整備事業費", "議会だよりの事業名が不一致")
    data["osatsu"].append(dict(year=2026, number=4, bill=1, kind="listed", listedYen=49_799_000,
                               deltaYen=None, sources=[dict(label="市議会だより第213号 PDF 2頁",
                                                           url=NEWSLETTER + "#page=2")],
                               note="市議会だより第213号の掲載額。増減の方向は会議録で確認後に反映します。"))
    require(data["school-ict"][0]["deltaYen"] == data["primary-ict"][0]["deltaYen"] +
            data["middle-ict"][0]["deltaYen"], "ICT合計が不一致")
    require(data["school-center"][0]["deltaYen"] == data["school-lunch"][0]["deltaYen"], "給食費合計が不一致")
    return data
