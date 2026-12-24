// The public feeds list result sheets. Individual decisions are verified separately.
import { setTimeout as sleep } from 'node:timers/promises';

export const indexes = {
  chitose: 'https://www.city.chitose.lg.jp/c70/1002791/1002819/1002826/index.html',
  eniwa: 'https://www.city.eniwa.hokkaido.jp/kurashi/shiseijoho/shigikai/kaiginokekka/13/index.html',
};
const START = 2026;
const key = r => [r.city, r.year, r.kind, r.number].join('/');
const title = r => '令和' + (r.year - 2018) + '年第' + r.number + '回' + r.kind;
const sort = (a,b) => a.city.localeCompare(b.city) || b.year-a.year || b.month-a.month ||
  b.number-a.number || a.kind.localeCompare(b.kind);
const yearJST = () => new Date(Date.now() + 9 * 3600000).getUTCFullYear();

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

export function validate(rows, cities = Object.keys(indexes)) {
  ensure(Array.isArray(rows) && rows.length > 0, '議決結果が空です');
  const seen = new Set(), urls = new Set(), sequences = new Map();
  for (const r of rows) {
    ensure(r && cities.includes(r.city) && Number.isInteger(r.year) && r.year >= START &&
      ['定例会','臨時会'].includes(r.kind) && Number.isInteger(r.number) && r.number > 0 &&
      r.number <= 99 && Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 &&
      r.title === title(r), '不正な議決結果データ');
    ensure(official(r.city, r.source) === r.source && /\.html$/i.test(new URL(r.source).pathname) &&
      official(r.city, r.url) === r.url && /\.pdf$/i.test(new URL(r.url).pathname), 'リンク異常 ' + key(r));
    ensure(!seen.has(key(r)) && !urls.has(r.url), '重複 ' + key(r));
    seen.add(key(r));
    urls.add(r.url);
    const group = [r.city, r.year, r.kind].join('/');
    sequences.set(group, Math.max(sequences.get(group) || 0, r.number));
  }
  for (const city of cities) {
    // Verified 2026 baseline. Detect deletion even of the last session.
    ensure(seen.has(city+'/2026/定例会/4') &&
      (city !== 'eniwa' || seen.has('eniwa/2026/臨時会/3')), city+' 初期収録分の欠落');
  }
  for (const [group, max] of sequences) {
    for (let n=1;n<=max;n++) ensure(seen.has(group+'/'+n), '欠番 '+group+'/'+n);
  }
  return rows;
}

// Limit each public request to the official host, two attempts, and a bounded body.
async function get(url, pdf = false) {
  for (let attempt=0;attempt<2;attempt++) {
    await sleep(attempt ? 2500 : 700);
    try {
      const res = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'User-Agent':'Chihougikai/1.0 (+https://chihougikai.com/about)'}});
      if (!res.ok || !res.body) {
        await res.body?.cancel();
        throw new Error('HTTP '+res.status);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of res.body) {
        size += chunk.length;
        ensure(size <= (pdf ? 16 : 3) * 1024 * 1024, 'サイズ超過');
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      if (pdf) {
        ensure(data.subarray(0,5).toString() === '%PDF-' && data.subarray(-2048).includes('%%EOF'),
          'PDF形式異常');
        return;
      }
      return new TextDecoder('utf-8',{fatal:true}).decode(data);
    } catch (e) {
      if (attempt) throw new Error(url+' '+e.message+' '+(e.cause?.code || ''));
    }
  }
}

async function scan(city, year, read) {
  const root = indexes[city];
  const pages = new Map(), found = new Map();
  // Retain past years in the JSON even when an official site archives them.
  const since = Math.max(year-1,START);
  for (const {href,label} of anchors(await read(root))) {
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
      const item = {...r,title:title(r),source,url:official(city,href,source)};
      unique(found,key(r),item);
      count++;
    }
    ensure(count, '議決結果PDFなし '+source);
  }
  return [...found.values()];
}

export async function refresh(previous, {year = yearJST(), read = get} = {}) {
  validate(previous);
  const issues = [], status = {};
  let rows = [...previous];
  for (const city of Object.keys(indexes)) {
    try {
      const online = await scan(city, year, read);
      const current = new Map(online.map(r=>[key(r),r]));
      const old = previous.filter(r=>r.city===city);
      const missing = old.filter(r => r.year >= year-1 && !current.has(key(r)));
      ensure(!missing.length, '公表済みの会議が一覧から消えました '+missing.map(key).join(', '));
      const merged = old.filter(r=>!current.has(key(r))).concat(online);
      validate(merged,[city]);
      for (const r of online) await read(r.url,true);
      rows = rows.filter(r=>r.city!==city).concat(merged);
      status[city] = {checked:online.length, count:merged.length, latest:merged.slice().sort(sort)[0].title};
    } catch (e) {
      issues.push(city+' 更新保留・既存分を維持 '+e.message);
    }
  }
  validate(rows);
  return {rows:rows.sort(sort),issues,status};
}
