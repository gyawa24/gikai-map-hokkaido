// The public feeds list result sheets. Individual decisions are verified separately.
import {readOfficial} from './retry.mjs';

export const indexes = {
  chitose: 'https://www.city.chitose.lg.jp/c70/1002791/1002819/1002826/index.html',
  eniwa: 'https://www.city.eniwa.hokkaido.jp/kurashi/shiseijoho/shigikai/kaiginokekka/13/index.html',
  kitahiroshima: 'https://www.city.kitahiroshima.hokkaido.jp/hotnews/category/1189.html',
  hakodate: 'https://www.city.hakodate.hokkaido.jp/docs/2014011000230/',
  tomakomai: 'https://www.city.tomakomai.hokkaido.jp/gikai/katsudo/shinginokekka.html',
};
const START = 2026;
const key = r => [r.city, r.year, r.kind, r.number].join('/');
const title = r => '令和' + (r.year - 2018) + '年第' + r.number + '回' + r.kind;
const sort = (a,b) => a.city.localeCompare(b.city) || b.year-a.year || b.month-a.month ||
  b.number-a.number || a.kind.localeCompare(b.kind);
const todayJST = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10);

// 当年の会議がまだない1〜3月も、前年分は掲載済みの会議とPDFを全件照合する。
// 年だけの見出しは許容するが、当年の会議名を検出して取得できない場合は保留する。
function openingQuarter(year,asOf) {
  return year>START && asOf>=year+'-01-01' && asOf<=year+'-03-31';
}
function checkFirstListing(city,year,asOf,entries,html) {
  if (entries.some(r=>r.year===year)) return;
  if (!openingQuarter(year,asOf)) {
    if (['chitose','eniwa'].includes(city)) return; // この2市は従来から前年のみの掲載も許容
    throw Error('当年の議決結果を確認できません');
  }
  const label='(?:令和'+(year-2018)+'年|'+year+'年)';
  const name='(?:定例会|臨時会)';
  const meetingTitle=new RegExp(label+'(?:[(]'+year+'年[)])?(?:(?:千歳|恵庭|北広島|函館|苫小牧)市議会)?(?:第[0-9]+回?)?'+name+
    '|第[0-9]+回'+name+label+'[0-9]+月');
  ensure(!meetingTitle.test(pageText(html)), '当年の会議名に対応する資料が未取得');
}

function ensure(ok, msg) {
  if (!ok) throw new Error(msg);
}
function official(city, href, base = indexes[city]) {
  const url = new URL(href, base);
  ensure(!url.username && !url.password && url.origin === new URL(indexes[city]).origin,
    '公式ドメイン外のリンク');
  url.hash = '';
  return url.href;
}
function decode(text) {
  return text.replace(/&(?:nbsp|amp|#x[\da-f]+|#\d+);/gi, s => {
    if (s === '&amp;') return '&';
    if (s === '&nbsp;') return ' ';
    const n = s[2].toLowerCase() === 'x' ? parseInt(s.slice(3),16) : parseInt(s.slice(2),10);
    return Number.isInteger(n) && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}
function anchors(html) {
  const raw = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const re = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi;
  return [...raw.matchAll(re)].map(([,a,b,c,t]) => ({
    href: decode(a ?? b ?? c).trim(),
    label: decode(t.replace(/<[^>]*>/g,' ')).normalize('NFKC').replace(/\s/g,'')
  }));
}
function meeting(label) {
  // The official Eniwa December 2026 label omits 回.
  const match = label.match(/令和(\d{1,2})年(?:恵庭市議会|千歳市議会)?第(\d{1,2})回?(定例会|臨時会)/);
  if (!match) return null;
  return {year: Number(match[1])+2018, kind: match[3], number: Number(match[2]),
    month: Number(label.match(/(?:定例会|臨時会)\(?(\d{1,2})月/)?.[1] || 0)};
}
function unique(map,k,v) {
  ensure(!map.has(k) || JSON.stringify(map.get(k)) === JSON.stringify(v), '同一キーに異なるリンク ' + k);
  map.set(k,v);
}

// 北広島市は年と会議番号ごとの詳細ページに、議案書等と議決結果を併載する。
// PDF名は一定でない。詳細ページと同じ記事IDのフォルダ、議決結果のリンク文言を照合する。
function kitaArticle(source) {
  const m = new URL(source).pathname.match(/^\/hotnews\/detail\/(\d{8})\.html$/);
  ensure(m && !new URL(source).search, '北広島市の会議ページを確認できません '+source);
  return m[1];
}
function kitaResult(source,url) {
  const article = kitaArticle(source);
  const prefix = '/hotnews/files/'+article.slice(0,6)+'00/'+article+'/';
  const pdf = new URL(url);
  ensure(!pdf.search && pdf.pathname.startsWith(prefix) &&
    /^[a-zA-Z0-9_-]+\.pdf$/i.test(pdf.pathname.slice(prefix.length)),
    '北広島市の詳細ページとPDFの記事番号を確認してください '+source);
  // 同一記事内の議案書（giansho...）を結果表として取り込まない。
  ensure(/gikets?u/i.test(pdf.pathname.slice(prefix.length)),
    '北広島市の議決結果PDF名を確認してください '+source);
}

// 函館市は会議ごとに記事を置き、結果表の PDF と CSV を併載。
function hakodatePage(s) {
  const article = new URL(s.source);
  ensure(!article.search && /^\/docs\/\d{13}\/$/.test(article.pathname) &&
    article.pathname.startsWith('/docs/'+s.year), '函館市の会議ページ不明');
  if (!s.url) return;
  const pdf = new URL(s.url);
  ensure(!pdf.search && pdf.pathname.startsWith(article.pathname+'file_contents/') &&
    /^file_\d+_\d+\.pdf$/.test(pdf.pathname.slice((article.pathname+'file_contents/').length)),
    '函館市のPDFと記事番号が不一致');
}
function publicDay(year,month,day,asOf) {
  const dt = new Date(Date.UTC(year,month-1,day));
  ensure(dt.getUTCFullYear()===year && dt.getUTCMonth()+1===month &&
    dt.getUTCDate()===day && dt.toISOString().slice(0,10)<=asOf,'会期の日付が不正または未来');
  return dt;
}
async function scanHakodate(year,read,asOf) {
  const city='hakodate', since=Math.max(START,year-1);
  const html=await read(indexes[city]), pages=new Map();
  for (const {label,href} of anchors(html)) {
    if (!/^令和\d+年.*(?:定例会|臨時会)/.test(label) || +label.match(/^令和(\d+)/)[1]+2018<since) continue;
    const s=meeting(label);
    ensure(s && s.year<=year && title(s)===label, '函館市の会議名不一致');
    const item={city,...s,source:official(city,href)};
    hakodatePage(item);
    unique(pages,label,item);
  }
  for (const m of pageText(html).matchAll(/令和(\d+)年第\d+回(?:定例会|臨時会)/g)) {
    if (+m[1]+2018>=since) ensure(pages.has(m[0]),'函館市の結果ページ未取得');
  }
  ensure(pages.size>0 && pages.size<=48,'函館市の公式一覧の件数異常');
  checkFirstListing(city,year,asOf,[...pages.values()],html);
  const result=[];
  for (const [name,s] of pages) {
    const doc=await read(s.source);
    const headings=[...doc.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map(m=>pageText(m[1]));
    ensure(headings.filter(h=>h===name+'議決結果一覧').length===1, '函館市の詳細見出しが不一致 '+name);
    const dates=[...pageText(doc).matchAll(/会期の決定について(\d+)月(\d+)日決定/g)];
    ensure(dates.length===1, '函館市の会期の決定日が不明 '+name);
    const month=+dates[0][1];
    publicDay(s.year,month,+dates[0][2],asOf);
    const links=anchors(doc).filter(a=>/\.pdf(?:[?#]|$)/i.test(a.href) && /会議結果/.test(a.label));
    ensure(links.length===1 && links[0].label.replace(/\[PDF:[\d.,]+(?:K[Bb]|M[Bb]|Bytes)\]$/i,'')===name+'会議結果',
      '函館市の結果PDFが欠落・重複または会議名不一致 '+name);
    const row={...s,month,title:name,url:official(city,links[0].href,s.source)};
    hakodatePage(row);
    result.push(row);
  }
  return result;
}

// 苫小牧市の会議番号は任期中通算。和暦は年度でなく会議の見出しから読む。
// 2026年9月・12月の開会日には資料間に相違があるため、掲載するのは月まで。
function tomakomaiPage(s) {
  const pdf=new URL(s.url);
  ensure(s.source===indexes.tomakomai && !pdf.search &&
    /^\/files\/00049100\/00049149\/\d{14}\.pdf$/.test(pdf.pathname) &&
    pdf.pathname.split('/').at(-1).startsWith(String(s.year)), '苫小牧市の資料の参照先が不正');
}
async function scanTomakomai(year,read,asOf) {
  const city='tomakomai', source=indexes[city], since=Math.max(START,year-1);
  const html=(await read(source)).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const result=[], numbers=new Set();
  const blocks=html.split(/(?=<h[23]\b)/i);
  for (const block of blocks) {
    const match=block.match(/^<h3\b[^>]*>([\s\S]*?)<\/h3\s*>/i);
    if (!match) continue;
    const label=pageText(match[1]);
    if (!/^第\d+回(?:定例会|臨時会)/.test(label)) continue;
    const y=label.match(/令和(\d+)年/);
    if ((y && +y[1]+2018<since) || /^第\d+回(?:定例会|臨時会)(?:令和元年|平成)/.test(label)) continue;
    const m=label.match(/^第(\d+)回(定例会|臨時会)令和(\d+)年(\d+)月(\d+)日\([日月火水木金土]\)(?:[~〜](\d+)月(\d+)日\([日月火水木金土]\))?$/);
    ensure(m && +m[3]+2018<=year, '苫小牧市の会期が不明');
    const s={city,year:+m[3]+2018,kind:m[2],number:+m[1],month:+m[4]};
    const start=publicDay(s.year,s.month,+m[5],asOf);
    if (m[6]) ensure(publicDay(s.year,+m[6],+m[7],asOf)>=start, '苫小牧市の閉会日が不正');
    const links=anchors(block).filter(a=>a.label.includes('議決結果'));
    ensure(links.length===1 && links[0].label==='第'+s.number+'回'+s.kind+'議決結果表',
      '苫小牧市の結果PDFが欠落・重複または会議名不一致 '+title(s));
    const row={...s,title:title(s),source,url:official(city,links[0].href)};
    tomakomaiPage(row);
    result.push(row);
    numbers.add(s.number);
  }
  // リンクだけ、もしくは見出しだけが先に追加された場合にも保留する。
  const text=pageText(html);
  for (const m of text.matchAll(/第(\d+)回(?:定例会|臨時会)令和(\d+)年/g)) {
    if (+m[2]+2018>=since) ensure(numbers.has(+m[1]),'苫小牧市の会議見出しが未取得');
  }
  for (const {label,href} of anchors(html)) {
    const file=href.match(/\/(\d{4})\d{10}\.pdf$/i);
    if (file && +file[1]>=since && label.includes('議決結果'))
      ensure(result.some(r=>r.url===official(city,href)), '苫小牧市の結果表に対応する会期が不明');
  }
  ensure(result.length>0 && result.length<=48,'苫小牧市の公式一覧の件数異常');
  checkFirstListing(city,year,asOf,result,html);
  return result;
}

export function validate(rows, cities = Object.keys(indexes)) {
  ensure(Array.isArray(rows) && rows.length > 0, '議決結果が空です');
  const seen = new Set(), urls = new Set(), sequences = new Map();
  for (const r of rows) {
    ensure(r && cities.includes(r.city) && Number.isInteger(r.year) && r.year >= START &&
      ['定例会','臨時会'].includes(r.kind) && Number.isInteger(r.number) && r.number > 0 &&
      r.number <= 99 && Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 &&
      r.title === title(r), '不正な議決結果データ');
    ensure(official(r.city, r.source) === r.source && (r.city==='hakodate' || /\.html$/i.test(new URL(r.source).pathname)) &&
      official(r.city, r.url) === r.url && /\.pdf$/i.test(new URL(r.url).pathname), 'リンク異常 ' + key(r));
    if (r.city === 'kitahiroshima') kitaResult(r.source,r.url);
    if (r.city === 'hakodate') hakodatePage(r);
    if (r.city === 'tomakomai') tomakomaiPage(r);
    ensure(!seen.has(key(r)) && !urls.has(r.url), '重複 ' + key(r));
    seen.add(key(r));
    urls.add(r.url);
    if (r.city==='tomakomai') continue;
    const group = [r.city, r.year, r.kind].join('/');
    sequences.set(group, Math.max(sequences.get(group) || 0, r.number));
  }
  for (const city of cities) {
    // Verified 2026 baseline. Detect deletion even of the last session.
    if (city==='tomakomai') {
      const series=rows.filter(r=>r.city===city).sort((a,b)=>a.number-b.number);
      ensure(seen.has('tomakomai/2026/臨時会/17') &&
        [18,19,20,21].every(n=>seen.has('tomakomai/2026/定例会/'+n)), '苫小牧市の初期収録分の欠落');
      for (const [i,r] of series.entries()) {
        ensure(r.number===17+i,'苫小牧市の通算番号に欠番・重複または改選後の再採番');
        if (i) ensure(r.year*12+r.month>=series[i-1].year*12+series[i-1].month,'苫小牧市の年月が逆転');
      }
      continue;
    }
    ensure(seen.has(city+'/2026/定例会/4') &&
      (city !== 'hakodate' || seen.has('hakodate/2026/臨時会/1')) &&
      (city !== 'eniwa' || seen.has('eniwa/2026/臨時会/3')), city+' 初期収録分の欠落');
  }
  for (const [group, max] of sequences) {
    for (let n=1;n<=max;n++) ensure(seen.has(group+'/'+n), '欠番 '+group+'/'+n);
  }
  return rows;
}

function pageText(html) {
  return decode(html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
    .replace(/<[^>]*>/g,' ')).normalize('NFKC').replace(/[\s\u200b\uFEFF]/gu,'');
}

function kitaDates(html,session,asOf) {
  const text = pageText(html);
  const pattern = /令和(\d+)年第(\d+)回(定例会|臨時会)が(令和\d+年\(\d{4}年\)\d+月\d+日\([日月火水木金土]\))に開会し、(同日|令和\d+年\(\d{4}年\)\d+月\d+日\([日月火水木金土]\))に閉会/g;
  const matches = [...text.matchAll(pattern)];
  ensure(matches.length===1 && matches[0][0].startsWith(title(session)+'が'), '北広島市の会期・会議名が不明 '+key(session));
  const day = label => {
    const [,era,year,month,d,weekday] = label.match(/^令和(\d+)年\((\d{4})年\)(\d+)月(\d+)日\(([日月火水木金土])\)$/);
    const dt = new Date(Date.UTC(+year,+month-1,+d));
    ensure(+year === session.year && +era+2018 === +year && dt.getUTCFullYear()===+year &&
      dt.getUTCMonth()+1===+month && dt.getUTCDate()===+d && '日月火水木金土'[dt.getUTCDay()]===weekday,
      '北広島市の日付または曜日に不一致 '+key(session));
    return dt;
  };
  const start = day(matches[0][4]);
  const end = matches[0][5] === '同日' ? start : day(matches[0][5]);
  ensure(start<=end && end.toISOString().slice(0,10)<=asOf,'北広島市の閉会日を確認してください '+key(session));
  return start.getUTCMonth()+1;
}

async function scanKitahiroshima(year,read,asOf) {
  const city = 'kitahiroshima', since = Math.max(START,year-1);
  const html = await read(indexes[city]);
  const pages = new Map();
  for(const anchor of anchors(html)) {
    const label = anchor.label.replace(/[\u200b\uFEFF]/gu,'');
    if (!/^令和\d+年/.test(label) || !/(定例会|臨時会)/.test(label)) continue;
    const y = +label.match(/^令和(\d+)年/)[1]+2018;
    if (y<since) continue;
    const session=meeting(label);
    ensure(y<=year && session && session.number>0 && label===title(session)+'の結果',
      '北広島市の一覧の会議名を確認してください');
    const source=official(city,anchor.href);
    kitaArticle(source);
    unique(pages,title(session),{city,...session,source});
  }
  // 見出しはあるがリンクがまだない場合も「新着なし」とみなさない。
  for (const m of pageText(html).matchAll(/令和(\d+)年第\d+回(?:定例会|臨時会)の結果/g)) {
    if (+m[1]+2018>=since) ensure(pages.has(m[0].slice(0,-3)),'北広島市の結果ページに未取得の会議があります');
  }
  ensure(pages.size>0 && pages.size<=48,'北広島市の公式一覧の件数異常');
  checkFirstListing(city,year,asOf,[...pages.values()],html);
  const rows=[];
  for (const session of pages.values()) {
    const {source} = session;
    const body=await read(source);
    const month=kitaDates(body,session,asOf);
    const links=anchors(body).filter(a=>a.label.includes('議決結果'));
    ensure(links.length===1 && links[0].label===title(session)+'議決結果',
      '北広島市の議決結果PDFが欠落・重複または会議名不一致 '+source);
    const url=official(city,links[0].href,source);
    kitaResult(source,url);
    rows.push({city,year:session.year,kind:session.kind,number:session.number,month,
      title:title(session),source,url});
  }
  return rows;
}

export async function get(url,pdf=false,options={}) {
  const data=await readOfficial(url,{...options,limit:(pdf?16:3)*1024*1024});
  if (pdf) {
    ensure(data.subarray(0,5).toString()==='%PDF-' && data.subarray(-2048).includes('%%EOF'),
      'PDF形式異常 '+url);
    return;
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
}

async function scan(city, year, read, asOf) {
  if (city === 'hakodate') return scanHakodate(year,read,asOf);
  if (city === 'tomakomai') return scanTomakomai(year,read,asOf);
  if (city === 'kitahiroshima') return scanKitahiroshima(year,read,asOf);
  const root = indexes[city];
  const pages = new Map(), found = new Map();
  // Retain past years in the JSON even when an official site archives them.
  const since = Math.max(year-1,START);
  const html=await read(root);
  for (const {href,label} of anchors(html)) {
    const session = city === 'chitose' ? meeting(label) : null;
    const en = city === 'eniwa' && label.match(/令和(\d{1,2})年.*(?:会議結果|定例会.*結果)/);
    if (!session && !en) continue;
    const y = session?.year || Number(en[1])+2018;
    if (y < since || y > year) continue;
    const source = official(city,href);
    unique(pages,session ? key({...session,city}) : y, {source,session,y});
  }
  ensure(pages.size > 0 && pages.size <= 48, '公式一覧の件数異常');
  for (const {source,session,y} of pages.values()) {
    let count = 0;
    for (const {href,label} of anchors(await read(source))) {
      if (!/\.pdf(?:[?#]|$)/i.test(href)) continue;
      if (city === 'chitose' && !label.includes('議決結果')) continue;
      const parsed = meeting(label);
      if (!parsed && city === 'eniwa' && !/(?:定例会|臨時会)/.test(label)) continue;
      ensure(parsed && parsed.year === y && (!session || key({...parsed,city}) === key({...session,city})),
        '会議番号または年を確認できません '+source);
      const r = {city,...(session || parsed)};
      if (r.year===Number(asOf.slice(0,4))) {
        ensure(r.month<=Number(asOf.slice(5,7)), '未来の会議の結果は保留 '+key(r));
      }
      const item = {...r,title:title(r),source,url:official(city,href,source)};
      unique(found,key(r),item);
      count++;
    }
    ensure(count, '議決結果PDFなし '+source);
  }
  const rows=[...found.values()];
  checkFirstListing(city,year,asOf,rows,html);
  return rows;
}

export async function refresh(previous, {asOf=todayJST(), year=Number(asOf.slice(0,4)), read, transport={}} = {}) {
  validate(previous);
  const issues = [], status = {}, retries = [];
  read ??= (url,pdf)=>get(url,pdf,{...transport,onRetry:r=>retries.push(r)});
  let rows = [...previous];
  for (const city of Object.keys(indexes)) {
    try {
      const online = await scan(city, year, read, asOf);
      const current = new Map(online.map(r=>[key(r),r]));
      const old = previous.filter(r=>r.city===city);
      const missing = old.filter(r => r.year >= year-1 && !current.has(key(r)));
      ensure(!missing.length, '公表済みの会議が一覧から消えました '+missing.map(key).join(', '));
      const waiting=openingQuarter(year,asOf) && !online.some(r=>r.year===year);
      if (waiting) ensure(old.some(r=>r.year===year-1), '前年の台帳がないため照合できません');
      if (waiting || ['kitahiroshima','hakodate','tomakomai'].includes(city)) {
        for (const r of old) {
          const candidate = current.get(key(r));
          if (candidate) ensure(candidate.month===r.month && candidate.source===r.source && candidate.url===r.url,
            '公表済みの開会月または参照先が変更されました '+key(r));
        }
      }
      const merged = old.filter(r=>!current.has(key(r))).concat(online);
      validate(merged,[city]);
      for (const r of online) await read(r.url,true);
      rows = rows.filter(r=>r.city!==city).concat(merged);
      status[city] = {checked:online.length, count:merged.length, latest:merged.slice().sort(sort)[0].title};
      if (waiting) status[city].awaiting=year;
    } catch (e) {
      issues.push(city+' 更新保留・既存分を維持 '+e.message);
    }
  }
  validate(rows);
  return {rows:rows.sort(sort),issues,status,retries};
}
