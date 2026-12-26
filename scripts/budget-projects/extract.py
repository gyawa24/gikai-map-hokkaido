"""千歳市・令和8年度の事業を2年分の市公表PDFから照合する。Python 3.10+、pdftotext。

python3 -B scripts/budget-projects/extract.py --current 2026-03.pdf --previous 2025-03.pdf \
    --output site/data/chitose/budget-projects/2026.json --check

--check は書き込みなし。再編集された資料は事業の範囲や説明も変わり得るため、
新しい原表を確認して出典・抜粋範囲・説明を見直すまで差し替えを保留する。
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import NamedTemporaryFile
import unicodedata

from reviewed import CAPITAL, CONTEXT, DETAIL, MAIN, PREVIOUS_BOOK

CITY_ROOT = "https://www.city.chitose.lg.jp/_res/projects/default_project/_page_/001/"
GUIDES = {
    2026: ("005/846/2026-03.pdf", "898dbb6933c493b835e5e32b4ddd0ee1934c85e3c6333f8586e4033e315b8652"),
    2025: ("004/182/__7_________________.pdf", "cbb8829bf38536a3b6c71a473f0a90631ec456bed51c13acc5a5ec0dd2609063"),
}
BOOKS = {2026: "005/846/reiwa8nendoyosansyo2-3.pdf", 2025: "004/182/____.pdf"}
MONEY = r"(?:0|[1-9][0-9]{0,2}(?:,[0-9]{3})*)"
# 事業名・説明列の間に入る広い空白と、全角記号だけを正規化。OCRによる字の置換はしない。
TITLES = re.compile(rf"\s*([0-9]{{1,2}})\s+[◇☆\s]*(\S+)\s+({MONEY})\s*")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_pdf(path, year):
    raw = path.read_bytes()
    require(sha256(raw).hexdigest() == GUIDES[year][1], f"{year}年度の原資料に差分。照合を保留")
    text = subprocess.run(
        ["pdftotext", "-layout", "-enc", "UTF-8", "-f", "10", "-l", "35", "-", "-"],
        input=raw, capture_output=True, timeout=30, check=True
    ).stdout.decode("utf-8")
    sheets = text.rstrip("\f").split("\f")
    require(len(sheets) == 26, "ページ数が不正")
    pages = {n: unicodedata.normalize("NFKC", sheet) for n, sheet in enumerate(sheets, 10)}
    require(f"令和{year - 2018}年度予算案の主要な施策" in compact(pages[10]), "年度・見出しが不正")
    require(all("(単位:千円)" in compact(pages[n]) for n in (10, 11, 13, 21, 25, 27, 29, 31, 33, 35)),
            "想定した単位が見つからない")
    require("投資的経費一覧表" in compact(pages[24]), "投資的経費の見出しが不正")
    return pages


def compact(text):
    return "".join(text.split())


def money(text):
    return int(text.replace(",", ""))


def pdf(year, page, book=False):
    target = BOOKS[year] if book else GUIDES[year][0]
    label = ("予算書 2/3" if year == 2026 else "予算書") if book else "予算編成説明資料"
    return {"label": f"令和{year - 2018}年度{label} PDF {page}頁", "url": f"{CITY_ROOT}{target}#page={page}"}


def policy_table(pages):
    result = {}
    for page in (10, 11):
        for line in pages[page].splitlines():
            match = TITLES.fullmatch(line)
            if match:
                name = match[2]
                require(name not in result, "主要な施策の事業名が重複")
                result[name] = (money(match[3]), page)
    return result


def investment(pages, name):
    # 投資的経費は左右見開き。左表の事業費欄のみ使用し、財源の内訳は合算しない。
    pattern = re.compile(rf"(?:^|\s){re.escape(name)}\s+(?:[〇○]\s+)?({MONEY})(?=\s|$)")
    found = [(money(m[1]), i) for i in range(24, 35, 2)
             for line in pages[i].splitlines() if (m := pattern.search(line))]
    require(len(found) <= 1, name + "の投資的経費の該当箇所が複数")
    return found[0] if found else None


def pair(pages, name):
    # 前年度増減額列には複数項目の合計もあるので、同じ説明欄内の年度が明示された金額に限る。
    # 名称の前で列を区切る。水道事業繰出金に下水道事業繰出金が含まれないようにする。
    pattern = re.compile(rf"(?:^|[☆\s]){re.escape(name)}【(増額|減額)】\(R7:({MONEY})→R8:({MONEY})\)")
    found = [(m[1], money(m[2]), money(m[3]), i) for i in range(12, 22)
             for m in pattern.finditer(pages[i])]
    require(len(found) == 1, name + "の当初額比較が一意でない")
    direction, prev, amount, page = found[0]
    require(amount != prev and (direction == "増額") == (amount > prev), name + "の増減方向が不一致")
    return amount, prev, page


def project(key, name, category, scope, amount, previous, description, reason, keywords, sources):
    return dict(id=key, name=name, category=category, description=description,
                amount=amount, previous=previous, reason=reason, scope=scope,
                keywords=keywords.split(","), sources=sources)


def meals(pages):
    # 令和7年度予算書は画像のため、目の合計・事業別金額を両年の市予算書で目視照合。
    # 令和8年度の「給食センター費」には前年度当初総額の記載もある。
    food, prev_food, page = pair(pages, "賄材料費")
    return [
        project("school-center", "給食センター費", "教育", "目", 1060593, 996423,
                "学校給食を提供する費用と、施設管理、給食費の取り扱い、新センター整備の4事業の合計。",
                "食材費が7,239万5千円増、食材以外は差し引き822万5千円減。全体で6,417万円増。",
                "学校給食,給食センター,給食費,保護者負担,給食費無償化,小学生,中学生", [pdf(2026, 151, True), pdf(2026, 152, True), pdf(2026, page)]),
        project("school-food", "賄材料費（給食提供業務経費）", "教育", "内訳", food, prev_food,
                "給食提供業務経費のうち、学校給食に使う食材の購入費。保護者の負担額とは異なる。",
                "市は給食に使う食材の値上がりを見込んで増額した。",
                "学校給食,給食費,給食食材,食材費,給食無償化", [pdf(2026, page), pdf(2026, 152, True)]),
        project("school-facilities", "給食センター施設管理業務経費", "教育", "事業", 6981, 11197,
                "給食センター費のうち、建物・設備の維持管理、修繕、除排雪などに充てる費用。",
                "施設の維持補修費が766万8千円から352万3千円に減少した。",
                "給食センター,学校給食", [pdf(2026, 152, True), pdf(2025, 336, True)]),
        project("school-fee", "給食費取扱業務経費", "教育", "事業", 2894, 7134,
                "給食センター費のうち、給食費の収納に伴う手数料や印刷・通信などに使う費用。",
                "前年度に369万5千円を計上したシステム運用等の委託料は、今年度のこの事業の内訳に見当たらない。",
                "給食費,学校給食", [pdf(2026, 152, True), pdf(2025, 336, True), pdf(2025, 338, True)])
    ]


def generate(current, previous):
    rows = meals(current)
    now, before = policy_table(current), policy_table(previous)
    contexts = CONTEXT.strip().splitlines()
    context = {k: (a, b, c) for k, a, b, c in (line.split() for line in contexts)}
    require(len(contexts) == len(context), "増減の説明が重複")
    for section in (MAIN, CAPITAL):
        for line in section.strip().splitlines():
            key, category, name, keywords, description = line.split()
            scope = "項目" if key in ("ainu", "school-ict") else "事業"
            if key in ("primary-ict", "middle-ict"):
                scope = "内訳"
            if section == MAIN:
                require(name in now, name + "が主要な施策にない")
                amount, page = now.pop(name)
                prev, prev_page = before.get(name, (None, None))
            else:
                a, b = investment(current, name), investment(previous, name)
                require(a and b, name + "の両年度の投資的経費が揃わない")
                amount, page = a
                prev, prev_page = b
            sources = [pdf(2026, page)]
            if prev_page:
                sources.append(pdf(2025, prev_page))
            for year, pages in ((2026, current), (2025, previous)):
                if section == MAIN:
                    amount_page = investment(pages, name)
                    if amount_page:
                        value, sheet = amount_page
                        if year == 2025 and prev is None:
                            prev = value
                            sources.append(pdf(year, sheet))
                        else:
                            require(value == (amount if year == 2026 else prev), name + "の投資的経費が不一致")
            if key in {"bus", "autonomous-bus", "airport", "donation", "nursery-security", "open-care"}:
                value, old, sheet = pair(current, name)
                require(amount == value and prev in (old, None), name + "の前年度比較と主要施策の金額が不一致")
                prev = old
                if pdf(2026, sheet) not in sources:
                    sources.append(pdf(2026, sheet))
            if key in PREVIOUS_BOOK:
                require(prev is None, name + "の前年度予算書の参照が重複")
                prev, sheet = PREVIOUS_BOOK[key]
                sources.append(pdf(2025, sheet, True))
            if key == "school-lunch":
                require(amount == 1031125 and prev in (None, 954624), "給食提供費が原表と異なる")
                prev = 954624
                sources.extend([pdf(2026, 152, True), pdf(2025, 336, True)])
            if key == "school-kitchen":
                sources.extend([pdf(2026, 152, True), pdf(2025, 338, True)])
            a, b, why = context.pop(key, ("-", "-", "-"))
            for year, number in [(2026, a), (2025, b)]:
                if number != "-" and pdf(year, int(number)) not in sources:
                    sources.append(pdf(year, int(number)))
            if section == CAPITAL and a == "-":
                sources.append(pdf(2026, page + 1))
            rows.append(project(key, name, category, scope, amount, prev, description,
                                why if why != "-" else None, keywords, sources))
    require(not now and not context, "主要施策・説明に未照合の記録")
    for line in DETAIL.strip().splitlines():
        key, category, name, keywords, description, reason = line.split()
        amount, prev, page = pair(current, name)
        scope = "事業" if key in {"ibusuki", "transit-plan", "care-plan", "english", "hospital", "water", "sewer"} else "内訳"
        rows.append(project(key, name, category, scope, amount, prev, description,
                            None if reason == "-" else reason, keywords, [pdf(2026, page)]))
    validate(rows)
    return dict(city="chitose", year=2026, projects=rows)


def validate(rows):
    ids = {r["id"]: r for r in rows}
    require(len(ids) == len(rows) == len({r["name"] for r in rows}) == 150, "件数または重複を確認")
    for key, row in ids.items():
        require(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", key), "ID不正")
        require(row["scope"] in {"事業", "内訳", "目", "項目"}, "区分不正")
        require(row["name"] and row["description"] and row["category"] and row["keywords"]
                and all(row["keywords"]), "表示項目が不足")
        for field in ("amount", "previous"):
            number = row[field]
            if field == "previous" and number is None:
                continue
            require(type(number) is int and number > 0, "金額不正")
        require(not row["reason"] or row["previous"] is not None, key + "の比較元が未確認")
        require(row["sources"], "出典なし")
        for source in row["sources"]:
            page = re.search(r"#page=([1-9][0-9]*)$", source["url"])
            require(page and any(source == pdf(y, int(page[1]), book)
                                 for y in GUIDES for book in (True, False)), "出典不正")
    require(PREVIOUS_BOOK.keys() <= ids.keys(), "予算書参照先のIDが不明")
    for k in ("amount", "previous"):
        require(ids["school-food"][k] < ids["school-lunch"][k], "給食の内訳が予算額を超過")
        require(sum(ids["school-" + n][k] for n in ("lunch", "kitchen", "facilities", "fee"))
                == ids["school-center"][k], "給食センター費と4事業の合計が不一致")
        require(ids["primary-ict"][k] + ids["middle-ict"][k] == ids["school-ict"][k],
                "小中学校のICT整備内訳が不一致")
    require((ids["school-food"]["previous"], ids["school-food"]["amount"]) == (539553, 611948),
            "給食食材費の説明を再確認")


def save(data, output, check):
    content = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if check:
        require(output.read_bytes() == content, "生成差分あり。更新前に確認が必要")
        return
    output.parent.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(dir=output.parent, delete=False) as f:
        f.write(content)
    os.chmod(f.name, 0o644)
    os.replace(f.name, output)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--current", type=Path, required=True)
    p.add_argument("--previous", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--check", action="store_true")
    args = p.parse_args()
    data = generate(read_pdf(args.current, 2026), read_pdf(args.previous, 2025))
    save(data, args.output, args.check)
    rows = data["projects"]
    print(f"千歳市 令和8年度 {len(rows)}項目、当初比 {sum(r['previous'] is not None for r in rows)}項目、"
          f"増減の背景等 {sum(bool(r['reason']) for r in rows)}項目")


if __name__ == "__main__":
    main()
