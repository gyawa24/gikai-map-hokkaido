// Read-only comparison. A missing name is NOT proof of resignation or of an empty seat.
import { readFile, appendFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const sources = {
  abashiri: ['網走市', 'https://www.city.abashiri.hokkaido.jp/site/gikai/1559.html'],
  naie: ['奈井江町', 'https://www.town.naie.hokkaido.jp/gikai/g_meibo/'],
  kyogoku: ['京極町', 'https://www.town-kyogoku.jp/page/1079.html'],
  chitose: ['千歳市', 'https://www.city.chitose.lg.jp/c70/1002791/1002819/1002820/1003887.html'],
  eniwa: ['恵庭市', 'https://www.city.eniwa.hokkaido.jp/kurashi/shiseijoho/shigikai/giinnsyoukai/12049.html'],
};
const clean = s => s.replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;|&#xA0;/gi,' ')
  .replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(parseInt(n[0].toLowerCase()==='x'?'0'+n:n)))
  .replace(/[\s\u200b\uFEFF]/gu,'');
const compact = s => s.replace(/[\s\u200b\uFEFF]/gu,'');
function requireData(ok, why='名簿の形式を確認してください') { if (!ok) throw new Error(why); }
const variants = {髙:'高',﨑:'崎',邊:'辺',邉:'辺',澤:'沢',濵:'浜',濱:'浜',齋:'斎',齊:'斉',廣:'広',國:'国',櫻:'桜',澁:'渋',愼:'慎'};
const fold = s => s.normalize('NFKC').replace(/[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu,'')
  .replace(/./gu, c => variants[c] || c);
function names(raw) {
  const result = raw.map(compact);
  requireData(result.length && result.every(n=>/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{M}々ー・]{2,20}$/u.test(n)),
    '氏名を確認できません。抽出方法を点検してください');
  requireData(new Set(result).size===result.length,'同姓同名または重複を検出。本人の確認が必要です');
  return result;
}
function rows(html,heading) {
  const table = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].find(m=>clean(m[1]).includes(heading));
  requireData(table);
  return [...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>
    [...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>c[1]));
}

// Eniwa publishes names only in a PDF. Support the verified three-column
// municipal layout; reject changes in font, mapping or count rather than infer.
export function eniwaNames(pdf) {
  requireData(pdf?.subarray(0,5).toString()==='%PDF-');
  const glyphs = new Map(), blocks = [];
  for (const m of pdf.toString('latin1').matchAll(/\bstream\r?\n([\s\S]*?)\r?\n?endstream/g)) {
    let text;
    try { text = inflateSync(Buffer.from(m[1],'latin1'),{maxOutputLength:2000000}).toString('latin1'); }
    catch { continue; }
    if (text.includes('begincmap') && text.includes('+F0+')) {
      for (const pair of text.matchAll(/<([a-f\d]{4})>\s*<([a-f\d]{4})>/gi)) {
        glyphs.set(pair[1],String.fromCodePoint(parseInt(pair[2],16)));
      }
    }
    if (text.includes('/F0 10.2 Tf')) blocks.push(text);
  }
  requireData(glyphs.size && blocks.length===1,'恵庭市の名簿PDFの形式変更を確認してください');
  const result = [];
  for (const [,row] of blocks[0].matchAll(/\/F0 10\.2 Tf([\s\S]*?)(?=\/F\d+ [\d.]+ Tf)/g)) {
    for (const col of row.split(/\s\d{3,}(?:\.\d+)? 0 TD/)) {
      const seq = [...col.matchAll(/<([\dA-F]+)> Tj/g)].map(m=>m[1]).join('');
      if (seq) result.push(seq.match(/.{4}/g)?.map(c=>glyphs.get(c) ?? '�').join('') || '');
    }
  }
  return names(result);
}

export function extract(city, html, pdf) {
  const text = clean(html).normalize('NFKC');
  let result;
  if (city==='abashiri') {
    result = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map(m=>clean(m[1]).match(/^(.+?)[（(][０-９\d]+歳[）)][０-９\d]+期/)?.[1]).filter(Boolean);
    requireData(result.length===Number(text.match(/現員:(\d+)人/)?.[1]),'網走市の現員数と抽出件数が不一致');
  } else if (city==='naie') {
    const [head,...body] = rows(html,'当選回数所属党派');
    requireData(clean(head[1])==='氏名' && body.every(r=>r.length===head.length));
    result = body.map(r=>clean(r[1])).filter(n=>n!=='欠員');
  } else if (city==='kyogoku') {
    // The same person can serve on multiple committees. These are not seat numbers.
    const table = rows(html,'町議会議員及び所属');
    requireData(table.some(r=>clean(r[0])==='議長') && table.some(r=>clean(r[0]).includes('常任委員会')));
    result = [...new Set(table.slice(1).flatMap(r=>r.at(-1).split(/<br\b[^>]*>/i).map(clean)).filter(n=>n&&n!=='欠員'))];
  } else if (city==='chitose') {
    result = [...html.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi)].map(m=>clean(m[1]).split(/[（(]/)[0]);
    requireData(result.length===[...text.matchAll(/議席番号\d+/g)].length,'千歳市の議席番号と氏名の件数が不一致');
  } else if (city==='eniwa') {
    result = eniwaNames(pdf);
    requireData(result.length===Number(text.match(/現員数(\d+)人/)?.[1]),'恵庭市の現員数とPDF抽出件数が不一致');
  } else throw Error('未対応の名簿');
  return names(result);
}

export function compare(local,remote) {
  const a=names(local), b=names(remote);
  const onlyLocal=a.filter(n=>!b.includes(n)), onlyOfficial=b.filter(n=>!a.includes(n));
  const possible = onlyLocal.flatMap(n=>onlyOfficial.filter(m=>fold(n)===fold(m)).map(m=>n+' ↔ '+m));
  // Never silently match or overwrite a variant. A seat may be reused after elections.
  return {onlyLocal,onlyOfficial,possible};
}
async function read(url,pdf=false) {
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{'User-Agent':'Chihougikai/1.0 (+https://chihougikai.com/about)'}});
  requireData(res.ok && res.body,'公式資料を取得できません HTTP '+res.status);
  const chunks=[];
  let n=0;
  for await(const chunk of res.body) {
    n+=chunk.length;
    requireData(n<=5*1024*1024,'公式資料の容量上限を超えました');
    chunks.push(chunk);
  }
  return pdf ? Buffer.concat(chunks) : new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}
export async function audit(city,local,load=read,previous=[]) {
  const [,url] = sources[city];
  const html = await load(url);
  let pdf;
  if(city==='eniwa') {
    const href=[...html.matchAll(/<a\b[^>]*?\shref=["']([^"']+\.pdf)["'][^>]*>([\s\S]*?)<\/a>/gi)]
      .find(m=>clean(m[2]).includes('議員名簿'))?.[1];
    requireData(href);
    const src = new URL(href,url);
    requireData(src.origin===new URL(url).origin && !src.username && !src.password);
    pdf=await load(src.href,true);
  }
  const remote=extract(city,html,pdf);
  requireData(remote.length>=local.length*0.6 && remote.length<=local.length*1.5,
    '名簿人数の変動が大きいため、公式資料の形式と人数を手動で確認してください');
  const {onlyLocal,onlyOfficial,possible} = compare(local,remote);
  const notices=[];
  if(onlyLocal.length) notices.push('掲載データのみ '+onlyLocal.join('、'));
  if(onlyOfficial.length) notices.push('公式資料のみ '+onlyOfficial.join('、'));
  if(possible.length) notices.push('異体字の可能性 '+possible.join('、'));
  const changed=onlyOfficial.length>0 || onlyLocal.length!==previous.length ||
    onlyLocal.some(n=>!previous.includes(n));
  if(!notices.length && changed) notices.push('前回差分が解消。過去の記録の表示を確認');
  return {count:remote.length,notices,changed};
}
async function main() {
  const reference=JSON.parse(await readFile(new URL('../../site/data/member-evidence.json',import.meta.url),'utf8')).notices;
  const report=['## 議員名簿の照合','',
    '公式資料と掲載データの氏名を照合。差分は要確認であり、辞職・就任を意味しません。自動変更は行いません。','',
    '| 公式資料 | 掲載人数 | 公式資料から抽出 | 結果 |','| --- | ---: | ---: | --- |'];
  await Promise.all(Object.entries(sources).map(async ([city,[label,url]])=>{
    let local='—', count='—', notices=[], changed=true;
    try {
      const data=JSON.parse(await readFile('site/data/'+city+'/members.json','utf8'));
      local=data.length;
      const previous=reference.rows.find(r=>r.city===city)?.names ?? [];
      ({count,notices,changed}=await audit(city,data.map(r=>r.name),read,previous));
    } catch(e) {
      const why = String(e.message).replace(/[^\p{L}\p{N}、。・ .-]/gu,' ').slice(0,140);
      notices=['照合保留 '+why];
    }
    const result=process.env.GITHUB_ACTIONS === 'true' && notices.length && count!=='—'
      ? (changed ? '新たな変化あり・要確認' : reference.checked+' の差分を継続確認') : notices.join(' ／ ')||'氏名一致';
    if(changed) console.warn('::warning title=名簿照合・'+label+'::'+result+' '+url);
    report.push('| ['+label+']('+url+') | '+local+' | '+count+' | '+result+' |');
  }));
  const body=report.join('\n')+'\n';
  console.log(body);
  if(process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,body);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
