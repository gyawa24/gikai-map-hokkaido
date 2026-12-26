"""一般会計の当初・補正・決算を本会議の議決欄から確認する。"""
from datetime import date
from hashlib import sha256
import re
import subprocess
import unicodedata

from watch import PDF, fetch, require

YEARS = (2026, 2025)
TITLE = re.compile(r'令和([0-9]+)年第([0-9]+)回定例会')
DOCUMENT = re.compile(re.escape(PDF) + r'\d{3}/\d{3}/[a-zA-Z0-9_.-]+\.pdf')


def iso(era, month, day):
    return date(2018 + int(era), int(month), int(day)).isoformat()


def parse(text, session):
    """議案番号が件名の2行目左端、議決結果が右端にある表だけを扱う。"""
    text = unicodedata.normalize('NFKC', text)
    head = ''.join(text[:450].split())
    era, nth = TITLE.fullmatch(session).groups()
    require(head.startswith(f'第{nth}回千歳市議会定例会付議事件及び結果表')
            and '委員会本会議' in head and '審査結果議決結果' in head, '議決表の見出しが不一致')
    dates = re.findall(r'令和(\d+)年(\d+)月(\d+)日[開閉]会', head)
    require(len(dates) == 2 and all(d[0] == era for d in dates), '議決表の年度が不一致')
    start, end = [iso(*d) for d in dates]
    votes = []
    # 定例会の報告欄だけでは補正回が判別できない。回次は別途、会議録の同じ報告番号と照合する。
    if session == '令和8年第1回定例会':
        first = ''.join(text.split('\f')[0].split())
        for report in (1, 2):
            require(f'8.3.2報告専決処分の報告について市長第{report}号――承認' in first,
                    '専決処分の承認を確認できません')
    for page, sheet in enumerate(text.split('\f'), 1):
        lines = [''.join(line.split()) for line in sheet.splitlines() if line.strip()]
        for i, line in enumerate(lines):
            title = re.fullmatch(r'(議案|認定)令和(\d+)年度千歳市一般会計(.*)', line)
            if not title or int(title[2]) + 2018 not in YEARS:
                continue
            require(0 < i < len(lines)-2 and lines[i+1] == '市長', '議案の表構造が不一致')
            stamp = re.search(r'R?(\d{1,2})\.(\d+)\.(\d+)$', sheet_date(sheet, i))
            bill = re.fullmatch(r'第(\d+)号(.*)', lines[i+2])
            require(stamp and bill, '日付と議案番号の検査に失敗')
            ballot = iso(*stamp.groups())
            require(start <= ballot <= end, '本会議の議決日が会期外')
            subject = title[3]+bill[2]
            number = 0
            if title[1] == '認定':
                require(subject == '歳入歳出決算の認定について決算特認定認定', '決算の認定を確認できません')
                kind = 'settlement'
            else:
                result = re.fullmatch(r'(補正)?予算について(?:\(第(\d+)回\))?((?:補正)?予算特原案可決|[―\-]{2})原案可決', subject)
                require(result and bool(result[1]) == bool(result[2]), '本会議の原案可決を確認できません')
                kind = 'supplement' if result[1] else 'initial'
                number = int(result[2] or 0)
                require((not result[1] or number > 0) and int(bill[1]) > 0, '補正番号・議案番号を確認できません')
            votes.append(dict(year=int(title[2])+2018, kind=kind, number=number,
                              bill=int(bill[1]), date=ballot, page=page))
    return dict(start=start, end=end, entries=votes)


def sheet_date(sheet, i):
    # 日付は空白を詰めると委員会欄とつながる。最後の列しか読まない。
    last = [line for line in sheet.splitlines() if line.strip()][i-1].split()[-1]
    require(re.fullmatch(r'R?\d{1,2}\.\d+\.\d+', last), '本会議の議決日が未掲載')
    return last


def read_pdf(raw, session):
    text = subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', '-', '-'], input=raw,
                          check=True, capture_output=True, timeout=20).stdout.decode('utf8')
    return dict(sha256=sha256(raw).hexdigest(), **parse(text, session))


def listings(decisions):
    result = {}
    for row in decisions:
        session = row['session']
        title = TITLE.fullmatch(session)
        if not title or not (7 <= int(title[1]) <= 9):
            continue
        require(session not in result and len(row['pdf_links']) == 1, '同一会議に複数の議決表')
        url = row['pdf_links'][0]['url']
        require(DOCUMENT.fullmatch(url) and url not in result.values(), '公式議決表のURLが不正')
        result[session] = url
    return result


def verify_online(archive, decisions):
    """既存資料の差替えは保留。新着は2回の取得結果と会議・年度・可決を照合。"""
    links = listings(decisions)
    require(archive.keys() <= links.keys(), '収録済みの会議が消失')
    current = {}
    for session, url in links.items():
        data = fetch(url, maximum=2_000_000)
        old = archive.get(session)
        if old:
            require(old['url'] == url and old['sha256'] == sha256(data).hexdigest(),
                    '既存の議決表が変更されました')
        else:
            require(fetch(url, maximum=2_000_000) == data, '議決表の再取得結果が不一致')
        record = dict(url=url, **read_pdf(data, session))
        if not old and not record['entries']:
            continue
        require(not old or old == record, '既存の議決表の再抽出に差異')
        current[session] = record
    return current


def index_by_vote(archive, decisions):
    links = listings(decisions)
    index = {}
    for session, item in archive.items():
        require(links.get(session) == item['url'] and re.fullmatch('[0-9a-f]{64}', item['sha256']),
                '市の議決結果一覧と出典が不一致')
        for row in item['entries']:
            year, kind, n = row['year'], row['kind'], row['number']
            key = (year, kind, n)
            require(key not in index and year in YEARS and kind in ('settlement', 'supplement', 'initial')
                    and (n > 0 if kind == 'supplement' else n == 0), '議決の重複または対象外')
            when = date.fromisoformat(row['date'])
            if kind == 'settlement':
                require(when >= date(year+1, 4, 1), '決算認定日と会計年度が不一致')
            else:
                require(date(year, 3, 1) <= when <= date(year+1, 3, 31), '議決日と会計年度が不一致')
            require(item['start'] <= row['date'] <= item['end'] and row['page'] >= 1 and row['bill'] >= 1,
                    '会期または掲載ページが不正')
            verdict = ('認定', '認定') if kind == 'settlement' else ('議案', '原案可決')
            label = (f'{when.year}年{when.month}月{when.day}日 {verdict[0]}第{row["bill"]}号 {verdict[1]}'
                     f'（PDF {row["page"]}頁）')
            source = dict(label=label, url=f'{item["url"]}#page={row["page"]}')
            index[key] = dict(source=source, session=session, start=item['start'], end=item['end'], **row)
    for year in YEARS:
        require((year, 'initial', 0) in index, '当初予算の議決がありません')
    require((2025, 'settlement', 0) in index, '令和7年度の決算認定がありません')
    return index
