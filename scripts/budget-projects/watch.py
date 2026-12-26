"""市の当初予算資料の差し替えと、翌年度の公開を確認。公開用ファイルには書き込まない。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unicodedata
from html.parser import HTMLParser
from urllib.parse import urljoin

import requests

from extract import GUIDES, BOOKS as BOOK_PATHS

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
DATA = ROOT / 'data/chitose/budget-projects'
CITY = 'https://www.city.chitose.lg.jp'
PAGES = CITY + '/c70/1002791/1002816/1002817/'
PDF = CITY + '/_res/projects/default_project/_page_/001/'
NEXT = PAGES + '1007043.html'
# スキャンの大きい2冊は、日次はETagとサイズ、手動の全点検では全体を照合する。
BOOKS = {
    '005/846/reiwa8nendoyosansyo2-3.pdf': (96331226, '"1b44bedd1147496eead00a78421032dc-12"', 'b281d7051c91a4600218129a1aa419599f909838b6027b354f3d6f18e97df8de'),
    '004/182/____.pdf': (92393646, '"0b3012fce5c83c64d6ecb49652511263-12"', 'b03de4dac574e59c4f04fe95d9f7eaa104c7e1b854a82bec75b103cf735347f0'),
}
FILES = {
    **dict(GUIDES.values()),
    '006/644/gakkoukyuusyokuhi.pdf': '463838715e255064399770add1c5bf4749453d509084f44261a41e93e14e7290',
}


def require(ok, note):
    if not ok:
        raise ValueError(note)


class Links(HTMLParser):
    def __init__(self, base=NEXT):
        super().__init__()
        self.base = base
        self.rows = []
        self.href = None

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.href = dict(attrs).get('href')
            self.label = ''

    def handle_data(self, text):
        if self.href:
            self.label += text

    def handle_endtag(self, tag):
        if tag == 'a' and self.href:
            label = ''.join(unicodedata.normalize('NFKC', self.label).split())
            self.rows.append((label, urljoin(self.base, self.href)))
            self.href = None


def annual_links(html):
    parser = Links()
    parser.feed(html)
    titles = ('予算編成説明資料', '予算書', '重点事業の概要', '予算大綱')
    require('令和9年度各会計予算' in ''.join(unicodedata.normalize('NFKC', html).split()), '翌年度の見出しを確認できません')
    found = set()
    for label, url in parser.rows:
        if not any(t in label for t in titles):
            continue
        require(not re.search(r'令和(?!9年度)\d+年度', label), '別年度の予算が混在')
        require(re.fullmatch(re.escape(PDF) + r'\d{3}/\d{3}/[A-Za-z0-9_.-]+\.pdf', url), '翌年度の資料URLを要確認')
        found.add((next(t for t in titles if t in label), url))
    require(found or any('令和9年度' in s and '予算編成方針' in s for s, _ in parser.rows), '翌年度の掲載形式を要確認')
    return sorted(found)


def candidate_pairs(text, projects, year):
    # 同名かつ前年度額まで一致したものだけを、確認用に数える。表の位置だけで結合しない。
    era = year - 2018
    number = r'(\d{1,3}(?:,\d{3})*|\d+)'
    pattern = re.compile(r'【(増額|減額)】\(R' + str(era-1) + ':' + number + '→R' + str(era) + ':' + number + r'\)')
    hits = {}
    for page, data in enumerate(text.split('\f'), 1):
        normalized = unicodedata.normalize('NFKC', data)
        if set(re.findall(r'\(単位:([^)]+)\)', ''.join(normalized.split()))) != {'千円'}:
            continue
        for line in normalized.splitlines():
            value = ''.join(line.split())
            match = pattern.search(value)
            if not match:
                continue
            direction, before, after = match.groups()
            before, after = [int(x.replace(',', '')) for x in (before, after)]
            title = line.split('【', 1)[0].rstrip()
            names = [p for p in projects if re.search(r'(?:^|[☆◇\s])' +
                     re.escape(unicodedata.normalize('NFKC', p['name'])) + r'$', title)]
            if len(names) != 1 or before != names[0]['amount'] or before == after or (after > before) != (direction == '増額'):
                continue
            hits.setdefault(names[0]['id'], []).append((page, before, after))
    return {key: rows[0] for key, rows in hits.items() if len(rows) == 1}


def fetch(url, headers_only=False, maximum=10_000_000):
    for attempt in range(2):
        try:
            with requests.request('HEAD' if headers_only else 'GET', url, stream=True,
                                  timeout=(15, 28), allow_redirects=False,
                                  headers={'User-Agent': 'gikai-map-hokkaido/1.0', 'Cache-Control': 'no-cache'}) as r:
                r.raise_for_status()
                require(r.status_code == 200, '転送・部分応答を保留')
                if headers_only:
                    return r.headers
                data = bytearray()
                for chunk in r.iter_content(65536):
                    data.extend(chunk)
                    require(len(data) <= maximum, '資料の容量が上限を超過')
                if url.endswith('.pdf'):
                    require(data.startswith(b'%PDF-') and b'%%EOF' in data[-2048:], 'PDFの形式を確認できません')
                return bytes(data)
        except requests.RequestException:
            if attempt:
                raise
            time.sleep(3)


def check_current(work, full):
    for key, (size, etag, sha) in BOOKS.items():
        h = fetch(PDF + key, headers_only=True)
        if full or h.get('Content-Length') != str(size) or h.get('ETag') != etag:
            require(hashlib.sha256(fetch(PDF + key, maximum=size)).hexdigest() == sha, '当初予算書の差し替えを検知')
    for year, index in [(2026, '1005846.html'), (2025, '1004182.html')]:
        url = PAGES + index
        parser = Links(url)
        parser.feed(fetch(url).decode('utf8'))
        guide = [href for name, href in parser.rows if '予算編成説明資料' in name]
        require(guide == [PDF + GUIDES[year][0]], '予算編成説明資料の掲載先が変更されました')
        book = BOOK_PATHS[year]
        require(any(href == PDF + book for name, href in parser.rows), '当初予算書の掲載先が変更されました')
    paths = {}
    for key, sha in FILES.items():
        data = fetch(PDF + key)
        require(hashlib.sha256(data).hexdigest() == sha, '説明資料または給食費資料の差し替えを検知')
        file = work / Path(key).name
        file.write_bytes(data)
        paths[key] = file
    subprocess.run([sys.executable, '-B', str(BASE/'extract.py'), '--current', paths[GUIDES[2026][0]],
                    '--previous', paths[GUIDES[2025][0]], '--output', DATA/'2026.json', '--check'], check=True, timeout=65)
    return '令和7・8年度の予算書、編成説明資料、給食費資料を点検。説明資料から再生成した項目は掲載版と一致。'


def check_next():
    links = annual_links(fetch(NEXT).decode('utf8'))
    if not links:
        return '令和9年度は予算編成方針のみ。'
    require(links == annual_links(fetch(NEXT).decode('utf8')), '翌年度の一覧が再取得時に不一致')
    message = [f'令和9年度の予算資料を検出。議決と比較範囲の確認まで公開保留。{NEXT}']
    for kind, url in links:
        if kind != '予算編成説明資料':
            continue
        raw = fetch(url)
        require(fetch(url) == raw, '翌年度の予算編成説明資料が再取得時に不一致')
        text = subprocess.run(['pdftotext', '-layout', '-', '-'], input=raw,
                              stdout=subprocess.PIPE, timeout=35, check=True).stdout.decode('utf-8')
        require('令和9年度' in ''.join(unicodedata.normalize('NFKC', text[:1500]).split()), '翌年度の資料タイトルが不一致')
        projects = json.loads((DATA/'2026.json').read_text())['projects']
        rows = candidate_pairs(text, projects, 2027)
        message.append(f'前年度名・金額が一致した比較候補は{len(rows)}件。単位は千円。')
        for code, (page, before, after) in rows.items():
            message.append(f'- {code}　{before:,} → {after:,}　[PDF {page}ページ]({url}#page={page})')
    return '\n'.join(message)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--strict', action='store_true')
    args = parser.parse_args()
    summary = ['## 千歳市の当初予算']
    failed = False
    with TemporaryDirectory() as tmp:
        for label, job in [('新年度資料', lambda _: check_next()), ('掲載資料', lambda work: check_current(work, args.full))]:
            try:
                message = job(Path(tmp))
                if '公開保留' in message:
                    print('::warning::千歳市の新年度予算資料が公開されました。実行結果の集計を確認してください。')
            except (OSError, ValueError, requests.RequestException, subprocess.SubprocessError) as exc:
                failed = True
                detail = str(exc) if type(exc) is ValueError else type(exc).__name__
                message = f'千歳市の{label}の確認を保留。{detail}。公開中の予算を維持します。'
                print('::warning::' + message)
            summary.append(message)
    print('\n'.join(summary))
    if path := os.getenv('GITHUB_STEP_SUMMARY'):
        with open(path, 'a', encoding='utf8') as out:
            out.write('\n\n'.join(summary)+'\n')
    if args.strict and failed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
