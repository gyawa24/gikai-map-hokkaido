"""令和7年度千歳市一般会計。市の公開版「各会計決算説明書」の照合済みの行。

PDFのページ指定は市の公開版の先頭を1とする。印刷頁や別の配布版とは異なる。
画像化された原表のため、名称・位置・金額を目視照合した行を採用。差替えは
tracking.inspect_settlements で検知し、再照合前の資料から自動転記しない。
"""
BOOK = 'https://www.city.chitose.lg.jp/_res/projects/default_project/_page_/001/007/019/r7_____.pdf'
SHA256 = '4a0d8e88937551f61c107945cadbd495cbc89d0ce0b71b25873d5b0bc62bcf04'

PREVIOUS_BOOK = 'https://www.city.chitose.lg.jp/_res/projects/default_project/_page_/001/005/738/__6______.pdf'
PREVIOUS_SHA256 = 'e1372a54ab75dfa59d22e64541a38d612026a794168515f54f59cc473c4b469e'


# ID、掲載名、区分、照合用の当初額（千円）、事項別明細のPDF頁・支出済額（円）、
# 同じ範囲で事業費が一致した場合のみ、事業概要のPDF頁・予算現額（円）。
# 同額でも他の事業や上位科目では採用しない。例えば街路灯維持整備は495頁で確認。
# 補助金や委託料には、それらを含む事業全体の予算現額を当てない。
ROWS = """\
school-food 賄材料費（給食提供業務経費） 内訳 539553 356 564591011
school-facilities 給食センター施設管理業務経費 事業 11197 356 11770095 475 12057000
school-fee 給食費取扱業務経費 事業 7134 356 5384972 475 7134000
school-lunch 給食提供業務経費 事業 954624 356 971376103 475 983974000
school-kitchen 新学校給食センター整備事業費 事業 23468 356 22801156 509 23468000
disability 自立支援給付事業費 事業 3321967 236 3301364658 409 3321967000
welfare-center 総合福祉センター環境改善事業費 事業 7392 242 7260000 489 7392000
disability-child 障害児給付事業費 事業 868856 244 853601962 413 868522000
child-health 子ども医療費助成事業費 事業 369563 244 310040352 413 321206000
nursery-staff 保育士等確保支援事業費 事業 31761 248 9185134 415 31731000
nursery 特定教育・保育施設給付事業費 事業 3302460 250 3300000451 417 3382432000
after-school 学童クラブ事業費 事業 252612 252 246672566 421 252896000
local-care 地域型保育施設給付事業費 事業 454007 254 470784720 421 475823000
open-care こども誰でも通園制度実施支援事業費 事業 15207 254 580450 425 1520000
nursery-security 保育所等防犯対策強化整備事業費 事業 4528 254 981000 423 4528000
assistance 生活保護事業費 事業 2692875 258 2595535754 429 2872816000
vaccine 予防接種推進事業費 事業 479742 262 300615940 431 386555000
checkup 市民健康診査事業費 事業 111504 264 99427511 431 111504000
perinatal 産前・産後ケア事業費 事業 13440 266 15138110 433 15174000
bibi-survey 千歳美々ワールド周辺環境影響調査事業費 事業 32168 208 31340860 395 32168000
reception 共同受信施設設置事業費 事業 171595 210 162780202 485 171595000
recycling 資源回収事業費 事業 52982 270 47383318 435 52982000
waste-union 道央廃棄物処理組合経費 事業 343348 270 310982000 435 310983000
landfill 道央廃棄物処理組合最終処分場建設事業費 事業 4937 270 4936000 491 4937000
collection 塵芥収集運搬業務経費 事業 404640 270 404639364 435 404640000
chimney 焼却処理場煙突撤去事業費 事業 106400 274 105600000 437 106400000
community-safety 自主防災組織育成事業費 事業 77 328 17456 461 77000
water-safety 重要給水施設耐震化事業費 事業 20350 330 20339000 501 20350000
school-cooling 中学校冷房設備整備事業費 事業 120572 344 289347699 509 291488000
tennis 青葉公園庭球場改修事業費 事業 36950 360 30428000 511 36950000
pool 温水プール改修事業費 事業 24816 360 23947000 509 24816000
bibi 千歳美々ワールド整備事業費 事業 161797 188 2507581187 483 3346046000
semiconductor 次世代半導体拠点推進事業費 事業 18125 194 12004846 387 12908000
exchange 国際交流事業費 事業 23560 204 16707486 393 23560000
employment 地元就職・人材確保支援事業費 事業 17403 278 17396611 439 17403000
business 経営安定化対策事業費 事業 16005 282 10497217 441 11351000
bears クマ防除経費 事業 3864 288 9742039 445 11019000
industry 立地企業振興事業費 事業 408511 292 389698412 445 389941000
sme 中小企業対策支援事業費 事業 577401 294 584850641 447 585601000
commerce 商業等活性化事業費 事業 13973 294 7374659 447 13449000
event イベント支援事業費 事業 12984 300 12917391 451 12984000
bus バス路線確保対策補助事業費 事業 173856 190 117099439 383 118637000
autonomous-bus 自動運転社会実装推進事業費 事業 114631 190 111840217 383 114631000
airport 2026ちとせ・空港開港100年記念事業費 事業 53930 202 45365737 391 48311000
roads 市道整備事業費 事業 782200 308 924333553 493 1070543000
land 新土地利用調整業務経費 事業 5664 312 5209710 455 5664000
parks 市内公園整備事業費 事業 107350 314 112618989 499 113114000
zero-carbon ちとせ住まいのゼロカーボン化推進事業費 事業 3579 316 3352740 457 3579000
shinonome 東雲団地用途廃止事業費 事業 23041 318 21625788 501 23041000
tomigaoka 公営住宅建替事業費(富丘団地) 事業 102747 318 97576060 501 102747000
donation ふるさと千歳応援事業費 事業 3726515 194 3610567356 387 3846498000
yamato (仮称)大和地区コミュニティセンター整備事業費 事業 79419 210 63514380 485 64503000
neighborhood 町内会育成事業費 事業 27488 226 24729342 401 27488000
council 議場設備更新事業費 事業 1487 174 1486896 483 1487000
tax-ocr 収納OCRシステム更新事業費 事業 6706 186 6540648 483 6706000
it 情報化推進事業費 事業 216544 212 213768868 487 216544000
register 戸籍総合システム更新事業費 事業 3808 218 3797943 487 3808000
children-cooling 児童館冷房設備整備事業費 事業 5255 258 3866500 489 5240000
funeral 葬斎場改修事業費 事業 10461 270 10461000 491 10461000
farm 牧場(機械等)整備事業費 事業 8703 286 6930000 491 8703000
road-land 道路用地確定・用地取得事業費 事業 3655 308 1313764 491 3655000
security-light 防犯灯整備事業費 事業 2766 308 2678095 491 2766000
plow 除雪車両等購入事業費 事業 99772 308 89100000 493 147306000
snow-fence 防雪柵整備事業費 事業 80900 308 76945000 493 80900000
road-maintenance 道路維持整備事業費 事業 49600 310 49060000 495 49600000
street-light 街路灯維持整備事業費 事業 1500 310 1254000 495 1500000
bridge 橋梁長寿命化対策事業費 事業 106623 310 110160000 495 1002993000
street-29 29号通整備事業費 事業 132960 310 103278650 497 144989000
street-led 街路灯LED化整備事業費 事業 129700 310 129694918 497 129700000
route-c C経路舗装補修事業費 事業 59151 310 47687794 497 59151000
river 河川維持浚渫事業費 事業 11700 312 11627000 499 11700000
aoba 青葉公園整備事業費 事業 101200 314 99485100 499 101200000
river-park 千歳川河川緑地整備事業費 事業 8000 314 7040000 499 8000000
park-light 公園照明灯LED化整備事業費 事業 40400 314 39953571 499 40400000
inclusive インクルーシブ遊具整備事業費 事業 54900 314 55308000 499 55308000
evacuation 避難用車両等整備事業費 事業 73415 330 65729582 501 67010000
hydrant 消火栓更新事業費 事業 43584 330 43396275 503 43584000
firetruck 消防車両等更新事業費 事業 209716 330 207274649 503 207307000
defibrillator 半自動式除細動器更新事業費 事業 4398 330 3850000 503 4398000
fire-tools 消防備品等整備事業費 事業 11775 330 16656200 503 16995000
fire-tel 電話設備更新整備事業費 事業 1017 330 823194 503 1019000
primary-ict 小学校ICT機器等整備事業費 内訳 212477 340 189737456 505 212477000
primary-repair 小学校営繕事業費 事業 19495 340 17785900 505 19495000
primary-sound 小学校防音機能復旧事業費 事業 55417 340 48361047 505 52417000
primary-work 小学校改修事業費 事業 138300 340 370009200 505 539551000
middle-ict 中学校ICT機器等整備事業費 内訳 84554 344 74308715 507 84554000
middle-repair 中学校営繕事業費 事業 10295 344 8426000 507 10295000
middle-work 中学校改修事業費 事業 75661 344 71566000 507 75661000
university-equipment 公立大学法人施設整備事業費 事業 218136 362 194705030 511 194846000
ibusuki 姉妹都市(指宿市)職員交流派遣経費 事業 1260 184 952533 379 1260000
transit-plan 地域公共交通利用促進事業費 事業 14618 190 11092517 383 14618000
chip-survey 半導体サプライチェーン動向調査業務委託料 内訳 6420 194 3509191
exchange-grant 千歳国際・友好都市交流協会補助金 内訳 13076 204 8636639
water-survey 水質環境調査業務委託料 内訳 32076 208 31284000
neighborhood-grant 町内会連合会運営事業補助金 内訳 24883 226 22282094
care-plan 高齢者福祉計画・介護保険事業計画策定経費 事業 1411 228 1408670 403 1411000
sign-language 意思疎通支援事業委託料 内訳 11156 236 10973781
child-subsidy 子ども医療扶助費(子ども医療分) 内訳 340979 246 283879998
nursery-aid 保育補助者雇上強化事業補助金 内訳 29292 248 6873000
assistance-aid 生活保護扶助費 内訳 2687575 258 2591003925
postpartum 産後ケア業務委託料 内訳 13375 266 15108388
compost 生ごみ処理機等購入補助金 内訳 450 270 441000
jobs 地元就職・人材確保支援業務委託料 内訳 14792 278 17086462
farm-grant 農業振興条例補助金 内訳 15643 282 10137765
deer 有害鳥獣駆除事業補助金 内訳 925 282 925000
new-farm-equipment 経営発展支援事業補助金 内訳 3750 282 3750000
new-farm-capital 経営開始資金支援金 内訳 1500 282 1687500
smart-farm スマート農業普及推進助成事業補助金 内訳 4800 284 7000000
industry-grant 工業等振興条例補助金 内訳 408189 292 389618500
sme-grant 中小企業対策補助金 内訳 20000 294 30267297
water-use 新土地利用可能性検討業務委託料 内訳 4928 312 4620000
english 英語活動推進事業費 事業 621 336 434119 465 621000
university 公立千歳科学技術大学運営費交付金 内訳 1091782 360 1081232000
university-aid 公立大学法人修学支援事業費交付金 内訳 75811 362 138901500
hospital 病院事業繰出金 事業 1201507 366 1646252000 479 1646252000
water 水道事業繰出金 事業 65271 366 56136000 479 65271000
sewer 下水道事業繰出金 事業 1064111 366 983445000 479 1064111000
ainu-training アイヌ文化担い手育成 内訳 4157 194 4156990 387 4157000
ainu-heritage アイヌ出土遺物保存処理 内訳 4963 350 4049100
day-care 障害児通所給付費 内訳 867122 244 851856482
festivals 各種まつり事業補助金 内訳 12800 300 12800000
school-center 給食センター費 目 996423 356 1011332326 355 1026633000
"""

# 明細の目と事業の範囲が一致。左頁に当初・補正、右頁に支出済・翌年度繰越・不用額。
# この5件は繰越事業費・予備費支出・流用等の欄が空欄で、両頁で金額を検算できる。
# PDF左頁、当初予算額、年間補正予算額、予算現額、翌年度繰越額、不用額（全て円）。
CLOSED = {
    'school-center': (355, 996423000, 30210000, 1026633000, 0, 15300674),
    'hospital': (365, 1201507000, 444745000, 1646252000, 0, 0),
    'water': (365, 65271000, 0, 65271000, 0, 9135000),
    'sewer': (365, 1064111000, 0, 1064111000, 0, 80666000),
    'reception': (209, 171595000, 0, 171595000, 0, 8814798),
}

# 投資的経費の「（参考）繰越明許費分（R8予定事業）」。支出済額には加算しない。
# 複数の区分がある場合は補助・単独を合計。財源の内訳は足さない。
CARRY = {
    'primary-work': (506, 157676000),
    'bibi': (484, 826620000),
    'plow': (494, 58206000),
    'roads': (494, 105893000 + 23000000),
    'bridge': (496, 646665000 + 239315000),
    'street-29': (498, 27070000 + 11339000),
}

# 令和6年度決算説明書「事業概要（投資的経費）」左頁に事業名、右頁に
# 「繰越明許費分（Ｒ7予定事業）」の補助事業費・単独事業費を確認。単位は円。
# 令和7年度の支出済額や翌年度繰越額、当初と現額との差額とは別に保持する。
INCOMING = {
    'bibi': (477, 2372000000),
    'roads': (487, 143250000 + 16200000),
    'bridge': (489, 17968000 + 1647000),
    'primary-work': (501, 246853000),
    'school-cooling': (505, 190916000),
}

NOTES = {
    'bridge': '予算現額は、当初予算・第7回補正・前年度からの繰越額の合計を472万8千円上回ります。差額の理由は未確認です。',
    'primary-work': '予算現額は、当初予算・第7回補正・前年度からの繰越額の合計を327万8千円下回ります。差額の理由は未確認です。',
    'school-center': '給食提供、施設管理、給食費取扱、新センター整備の4事業の合計。食材費は給食提供に含まれます。',
    'school-food': '給食提供業務経費のうち、賄材料費に限った支出額です。',
    'school-lunch': '予算現額は当初額と第2回補正額の合計を86万円下回ります。差額の理由は未確認です。',
    'school-facilities': '予算現額は当初額を86万円上回ります。差額の理由は未確認です。',
    'day-care': '令和7年度は「障害児給付費」の名称で計上。児童発達支援、放課後等デイサービスなどの合計です。',
    'exchange-grant': '両年度とも国際交流分。国内交流分は含みません。',
    'festivals': 'インディアン水車まつり、スカイ・ビア＆YOSAKOI祭、千歳市民花火大会の補助金の合計です。',
    'ainu-heritage': '文化財保護保存業務経費に含まれるアイヌ出土遺物保存処理業務委託料です。',
}

FOUR = ('school-facilities', 'school-fee', 'school-lunch', 'school-kitchen')
ICT = ('primary-ict', 'middle-ict')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def source(page):
    require(174 <= page <= 512, '一般会計の出典ページが範囲外')
    return dict(label=f'令和7年度決算説明書 PDF {page}頁', url=f'{BOOK}#page={page}')


def build(projects):
    """令和8年度予算の比較対象と令和7年度の一般会計決算を対応付ける。"""
    lookup = {row['id']: row for row in projects}
    require(len(lookup) == len(projects), '事業IDが重複')
    result = {}
    for line in ROWS.splitlines():
        code, name, scope, initial, page, spent, *detail = line.split()
        item = lookup.get(code)
        require(item and code not in result and (item['name'], item['scope'], item['previous']) ==
                (name, scope, int(initial)), f'{code} の事業名・範囲・前年度当初額を再確認')
        require(174 <= int(page) <= 372 and int(page) % 2 == 0 and int(spent) >= 0, '歳出決算の原表が不正')
        row = dict(year=2025, sourceType='settlement', spentYen=int(spent))
        pages = [int(page)]
        if detail:
            summary, budget = map(int, detail)
            require((375 <= summary <= 511 or code == 'school-center' and summary == 355)
                    and summary % 2 == 1 and budget >= int(spent), f'{code} の事業概要を再確認')
            row['finalBudgetYen'] = budget
            pages.insert(0, summary)
        if code in CLOSED:
            left, before, revised, final, carry, unused = CLOSED[code]
            require(left + 1 == int(page) and before == int(initial)*1000 and
                    before + revised == final == row['finalBudgetYen'] == int(spent) + carry + unused,
                    f'{code} の目別決算が一致しません')
            row.update(amendmentTotalYen=revised, carryoverYen=carry)
            pages.insert(0, left)
        if code in CARRY:
            ref, carry = CARRY[code]
            require(ref == pages[0]+1 and 0 < carry <= row['finalBudgetYen'] - row['spentYen'],
                    f'{code} の繰越明許費を再確認')
            row['carryoverYen'] = carry
            pages.insert(1, ref)
        if code == 'day-care':
            # 事業概要の7内訳の合計が歳出明細の障害児給付費に一致する。
            require(sum([18427410, 270284369, 557527547, 2222922, 314378, 270016, 2809840]) ==
                    row['spentYen'], '障害児給付費の内訳が不一致')
            pages.append(414)
        if code == 'festivals':
            require(1800000 + 6000000 + 5000000 == row['spentYen'], '各種まつり事業補助金の内訳が不一致')
            pages.append(452)
        if code in NOTES:
            row['note'] = NOTES[code]
        row['sources'] = [source(p) for p in dict.fromkeys(pages)]
        if code in INCOMING:
            left, incoming = INCOMING[code]
            require(477 <= left <= 505 and left % 2 == 1 and 0 < incoming <= row['finalBudgetYen'],
                    f'{code} の前年度からの繰越額を再確認')
            row['incomingYen'] = incoming
            for pos, label in [(left, '事業名'), (left + 1, '翌年度繰越')]:
                row['sources'].append(dict(label=f'令和6年度決算説明書（{label}）PDF {pos}頁',
                                           url=f'{PREVIOUS_BOOK}#page={pos}'))
        result[code] = row
    require(len(result) == 122 and (set(CARRY) | set(CLOSED) | set(INCOMING)) <= result.keys(), '決算書の対象行が不一致')
    for key in ('spentYen', 'finalBudgetYen'):
        require(sum(result[k][key] for k in FOUR) == result['school-center'][key], '給食センター費の4事業が不一致')
    require(result['school-food']['spentYen'] <= result['school-lunch']['spentYen'], '食材費が給食提供費を超過')

    total = lookup['school-ict']
    require(total['name'] == '小中学校ICT機器等整備事業費' and total['scope'] == '項目' and
            all(total[key] == sum(lookup[k][key] for k in ICT) for key in ('amount', 'previous')),
            '小中学校ICTの範囲が不一致')
    result['school-ict'] = dict(
        year=2025, sourceType='settlement',
        spentYen=sum(result[k]['spentYen'] for k in ICT),
        finalBudgetYen=sum(result[k]['finalBudgetYen'] for k in ICT),
        sources=[result[k]['sources'][0] for k in ICT],
        note='小学校と中学校のICT機器等整備事業費を合計しています。',
    )
    return result
