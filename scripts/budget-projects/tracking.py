"""千歳市の当初予算・補正予算・決算を同じ年度と掲載項目で照合。金額は円。"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import unicodedata

import settled
import supplements
from track_votes import YEARS, index_by_vote, verify_online
from watch import CITY, PAGES, Links, fetch, require

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
VOTES = BASE / 'tracking-votes.json'
DATA = ROOT / 'data/chitose'
SITE = ROOT / 'site/data/chitose'
OUTPUT = '2026-tracking.json'
BUDGETS = {2026: PAGES + '1005846.html', 2025: PAGES + '1004182.html'}
CLOSINGS = CITY + '/c70/1002791/1002816/1002818/'
CLOSING = CLOSINGS + '1007019.html'
BOOK = settled.BOOK


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def encode(data, pretty=False):
    if pretty:
        return json.dumps(data, indent=2, ensure_ascii=False) + '\n'
    return json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n'


def report(message):
    print(message)
    if name := os.getenv('GITHUB_STEP_SUMMARY'):
        with open(name, 'a', encoding='utf8') as fd:
            print(message, file=fd)


def inspect_settlements():
    listing = Links(CLOSINGS + 'index.html')
    listing.feed(fetch(listing.base).decode('utf8'))
    require(('令和7年度各会計決算説明書', CLOSING) in listing.rows, '決算資料一覧が変更されました')
    if any('令和8年度' in title and '決算' in title for title, _ in listing.rows):
        print('::warning::令和8年度の決算資料を検出。議決、単位、事業範囲の確認まで掲載保留。')
        report('令和8年度決算の確認が必要です。' + listing.base)
    detail = Links(CLOSING)
    detail.feed(fetch(CLOSING).decode('utf8'))
    require(any(url == BOOK and '令和7年度' in title for title, url in detail.rows), '決算書の掲載先が変更されました')
    # 大容量のスキャンは配布データを特定するETagとサイズを照合。差異があれば全体を検査。
    meta = fetch(BOOK, headers_only=True)
    if meta.get('ETag') != '"e7898c23d32c6f1bb1142da6fd0f193d-13"' or meta.get('Content-Length') != '102221814':
        require(sha256(fetch(BOOK, maximum=102221814)).hexdigest() ==
                settled.SHA256, '決算書の差し替えを検知')
    require(sha256(fetch(settled.PREVIOUS_BOOK)).hexdigest() == settled.PREVIOUS_SHA256,
            '前年度の繰越額の原典が変更されています')
    require(sha256(fetch(supplements.NEWSLETTER)).hexdigest() ==
            'b0da3f1589aef4021b4c634cfc07b4e265431c7a0b6ad44adab23d38ffcdbe3d', '議会だよりの差し替えを検知')


def verify_meeting(vote, meeting, day, bill):
    name = ''.join(unicodedata.normalize('NFKC', meeting['name']).split())
    require(name == vote['session'] and '本会議' in meeting['type_label']
            and (meeting['start_date'], meeting['end_date']) == (vote['start'], vote['end'])
            and vote['start'] <= day <= vote['date'] <= vote['end'] and bill == vote['bill'],
            '本会議と議決結果の会期・日付・議案番号が不一致')


def add_automatic(rows, row):
    # 議会だよりの掲載額を増減額に読み替えず、説明が後日公表された時だけ対応づける。
    for i, previous in enumerate(rows):
        if (row['year'], row['number']) != (previous['year'], previous['number']):
            continue
        require(previous['kind'] == 'listed' and previous['bill'] == row['bill']
                and abs(row['deltaYen']) == previous['listedYen'], '補正額が既存資料と不一致')
        rows[i] = dict(row, sources=row['sources'] + previous['sources'])
        return
    rows.append(row)


def verified_supplements(projects, minutes, votes, automatic, refresh):
    meetings = {m['council_id']: m for m in read(minutes/'index.json')}
    result = supplements.build(projects, minutes)
    for (year, n), proof in supplements.REVIEWED.items():
        bill, council, _, _, day, *_ = proof
        verify_meeting(votes[year, 'supplement', n], meetings[council], day, bill)
    # 既存の自動追加分は再抽出で完全に一致すること。未承認・未照合の議案を後から再確認できる。
    expected = {(a['year'], a['number']): a for a in automatic}
    require(len(expected) == len(automatic), '自動掲載番号の重複')
    confirmed = []
    for group in supplements.candidates(projects, minutes):
        year, n = key = group['year'], group['number']
        if key not in expected and not refresh:
            continue
        vote = votes.get((year, 'supplement', n))
        if not vote or not group['events']:
            if refresh:
                report(f'{year}年度 第{n}回補正は議決または事業別金額の確認待ちです。')
            continue
        require(year == 2026 and n >= 4 and key not in supplements.REVIEWED, '手動確認済みの補正と重複')
        verify_meeting(vote, meetings[group['council']], group['date'], group['bill'])
        entry = dict(year=year, number=n, council=group['council'],
                     digest=sha256(encode(group).encode()).hexdigest())
        if key in expected:
            require(expected.pop(key) == entry, '既存の自動掲載額または出典が変化')
        confirmed.append(entry)
        for code, row in group['events'].items():
            require((row['year'], row['number'], row['bill']) == (year, n, group['bill'])
                    and row['kind'] == 'amount', '別の補正説明が混在')
            add_automatic(result.setdefault(code, []), row)
    require(not expected, '収録済みの補正が再抽出できません')
    return result, confirmed


def valid_yen(value, signed=False):
    return type(value) is int and abs(value) < 10**12 and (signed or value >= 0)


def check_settlement(row):
    require(row['year'] == 2025 and row['sourceType'] == 'settlement'
            and valid_yen(row['spentYen']), '決算額の年度・単位が不正')
    for key in ('finalBudgetYen', 'carryoverYen', 'incomingYen', 'amendmentTotalYen'):
        if key in row:
            require(valid_yen(row[key], key == 'amendmentTotalYen'), '決算書の金額欄を要確認')
    if 'finalBudgetYen' in row:
        require(row['finalBudgetYen'] >= row['spentYen'] + row.get('carryoverYen', 0), '予算現額を超過')
    sources = [s['url'] for s in row['sources']]
    books = {BOOK, settled.PREVIOUS_BOOK} if 'incomingYen' in row else {BOOK}
    require({url.split('#')[0] for url in sources} == books and
            all(re.fullmatch(r'#page=[1-9]\d*', url[len(url.split('#')[0]):]) for url in sources),
            '決算の原典ページが不正')


def acknowledged_reports(minutes, archive):
    """令和7年度第5・6回のみ。総務部長の説明と議長の採決を結果表に照合。"""
    meeting = read(minutes/'578.json')
    require(meeting['council_id'] == 578 and meeting['year'] == '2026' and
            supplements.normalize(meeting['name']) == '令和8年第1回定例会', '報告の会議が不一致')
    day, = [s for s in meeting['schedules'] if s['schedule_id'] == 2]
    require(supplements.normalize(day['name']).startswith('03月02日'), '報告日が不一致')
    expected = {39: '83ed41fa65b73cebb9dc25bc4323518dd2068378d8480f1c1465ff928cde2b51',
                44: 'f449723ceac140ba8d8bb696664c58641dd839bcd77bda32bc8a3a7fbb234f15',
                45: '4fe9213b0bd39281d4ef8c956e9f8d1d160834bba93d4729fd9c8bc12f169d09'}
    for mid, digest in expected.items():
        entry, = [m for m in day['minutes'] if m['minute_id'] == mid]
        require(sha256(supplements.normalize(entry['text']).encode()).hexdigest() == digest, '報告・採決本文が変更')
    pdf = archive['votes']['令和8年第1回定例会']
    require(pdf['sha256'] == '2f9ea038ba2a98e4aa1f9d6114dc2e4fd19fbb0a97eddc8b190a6e5643b895b7',
            '承認の議決表の差し替えを検知')
    return [dict(number=i+4,
                 vote=dict(label=f'2026年3月2日 報告第{i}号 承認（PDF 1頁）', url=pdf['url']+'#page=1'),
                 explanation=dict(label=f'{day}の専決処分の説明', url=supplements.RECORD+'578/records/2#minute-2-39'))
            for i, day in [(1, '1月19日'), (2, '2月2日')]]


def assemble(projects, votes, events, spending, reports=()):
    codes = {p['id'] for p in projects}
    require(len(codes) == len(projects) and events.keys() <= codes and spending.keys() <= codes,
            '事業IDに重複または不一致')
    years = []
    for year in YEARS:
        supplements_list = [dict(number=n, vote=v['source']) for (fy, kind, n), v in sorted(votes.items())
                            if fy == year and kind == 'supplement']
        if year == 2025:
            supplements_list.extend(reports)
            supplements_list.sort(key=lambda row: row['number'])
        require(len({r['number'] for r in supplements_list}) == len(supplements_list), '補正議案と専決処分が重複')
        info = dict(year=year, budgetUrl=BUDGETS[year], vote=votes[year, 'initial', 0]['source'],
                    supplements=supplements_list)
        if year == 2025:
            info.update(settlementUrl=CLOSING, settlementVote=votes[year, 'settlement', 0]['source'])
        years.append(info)
    history = {}
    for project in projects:
        code = project['id']
        history[code] = rows = []
        for year, field in [(2026, 'amount'), (2025, 'previous')]:
            amount = project[field]
            require((field == 'previous' and amount is None) or valid_yen(amount), '当初予算額が不正')
            rows.append(dict(year=year, initialYen=amount * 1000 if amount is not None else None, amendments=[]))
        for event in sorted(events.get(code, []), key=lambda e: e['number']):
            fy, n = event['year'], event['number']
            vote = votes[fy, 'supplement', n]
            year_row = next(r for r in rows if r['year'] == fy)
            require(event['bill'] == vote['bill'] and not any(a['number'] == n for a in year_row['amendments']),
                    '補正の重複または議案番号が不一致')
            delta = event['deltaYen']
            links = [s['url'] for s in event['sources']]
            bulletin = supplements.NEWSLETTER + '#page=2'
            if event['kind'] == 'listed':
                require((code, fy, n, event['listedYen']) == ('osatsu', 2026, 4, 49799000)
                        and delta is None and links == [bulletin], '議会だよりの掲載額を要確認')
            else:
                require((event['kind'] == 'funding' and delta is None) or
                        (event['kind'] == 'amount' and valid_yen(delta, True) and delta % 1000 == 0 and delta != 0),
                        '補正額または財源の扱いを要確認')
                require(len(links) >= 2 and links[0].startswith(supplements.OFFICIAL+'?')
                        and links[1].startswith(supplements.RECORD) and links[2:] in ([], [bulletin]),
                        '補正説明の出典が不正')
            year_row['amendments'].append(dict(event, vote=vote['source']))
        if code in spending:
            value = spending[code]
            check_settlement(value)
            rows[1]['settlement'] = value
    return dict(city='chitose', year=2026, years=years, projects=history)


def build(path, archive, refresh=False):
    budget = read(path/'budget-projects/2026.json')
    require((budget['city'], budget['year']) == ('chitose', 2026), '対象年度・自治体が不一致')
    projects = budget['projects']
    votes = index_by_vote(archive['votes'], read(path/'decisions.json'))
    amendments, auto = verified_supplements(projects, path/'minutes', votes, archive['automatic'], refresh)
    reports = acknowledged_reports(path/'minutes', archive)
    return assemble(projects, votes, amendments, settled.build(projects), reports), auto


def stats(data):
    rows = data['projects'].values()
    amended = lambda r: (any(a['kind'] == 'amount' for a in r['amendments']) or
                         'amendmentTotalYen' in r.get('settlement', {}))
    return (f'千歳市の事業別追跡 {len(rows)}項目、'
            f'補正額 {sum(any(amended(r) for r in pair) for pair in rows)}項目、'
            f'決算額 {sum(any("settlement" in r for r in pair) for pair in rows)}項目、'
            f'同年度の3段階 {sum(any(r["initialYen"] is not None and amended(r) and "settlement" in r for r in pair) for pair in rows)}項目')


def run():
    parser = argparse.ArgumentParser()
    targets = parser.add_mutually_exclusive_group(required=True)
    targets.add_argument('--check', action='store_true')
    targets.add_argument('--refresh', metavar='TEMP', type=Path)
    args = parser.parse_args()
    archive = read(VOTES)
    if args.refresh:
        inspect_settlements()
        archive['votes'] = verify_online(archive['votes'], read(DATA/'decisions.json'))
    payload, accepted = build(DATA, archive, bool(args.refresh))
    archive['automatic'] = accepted
    mirror, verified = build(SITE, archive)
    require((payload, accepted) == (mirror, verified), '収集台帳と公開台帳が不一致')
    if args.refresh:
        args.refresh.mkdir(exist_ok=True, parents=True)
        (args.refresh / OUTPUT).write_text(encode(payload), encoding='utf8')
        (args.refresh / VOTES.name).write_text(encode(archive, True), encoding='utf8')
    else:
        require(encode(archive, True) == VOTES.read_text(encoding='utf8'), '議決台帳が不一致')
        for parent in (DATA, SITE):
            require(encode(payload) == (parent/'budget-projects'/OUTPUT).read_text(encoding='utf8'),
                    '予算の追跡データが再生成結果と不一致')
    report(stats(payload))


if __name__ == '__main__':
    run()
