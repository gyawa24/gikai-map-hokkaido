// Local, read-only audit of public build inputs. No networking or status changes.
import {appendFileSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {resolve} from 'node:path';
import {topicTerms} from '../../site/src/lib/topicTerms.mjs';

const root = resolve(import.meta.dirname,'../../site/data');
const DAY = 86400000;
const validDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
const todayJST = () => new Date(Date.now()+9*3600000).toISOString().slice(0,10);
const terms = new Map(topicTerms.map(t=>[t.key,t.forms]));
const read = path => JSON.parse(readFileSync(resolve(root,path),'utf8'));
const files = path => new Set(readdirSync(resolve(root,path),{withFileTypes:true})
  .filter(d=>d.isFile()).map(d=>d.name));
const flat = value => String(value).replace(/[^\p{L}\p{N}・_.-]/gu,' ').slice(0,64);

// Month-only dates are not exact. Use the last possible day to avoid early alerts.
function dated(entry) {
  const stamp = entry.end_date || entry.sort_date || entry.start_date;
  if (!stamp) return null;
  if (/^\d{4}-(0[1-9]|1[012])$/.test(stamp)) {
    const [year,month] = stamp.split('-').map(Number);
    return {label:stamp, through:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)};
  }
  if (!validDay(stamp)) throw Error('開催日不正');
  return {label:stamp,through:stamp};
}

export function inspect(city, today, load=read, list=files) {
  const base={slug:city.slug, name:flat(city.name)};
  if (city.minutes_access==='restricted') return {...base,state:'restricted'};
  if (city.minutes_status==='unavailable') return {...base,state:'unavailable'};
  if (!/^[a-z0-9_-]+$/.test(city.slug)) return {...base,state:'missing',reason:'識別子不正'};
  const dir=city.slug+'/minutes';
  try {
    const entries=load(dir+'/index.json');
    if (!Array.isArray(entries) || !entries.length) return {...base,state:'missing',reason:'空の一覧'};
    const present=list(dir);
    const seen=new Set();
    const ordered=[];
    let undated=0, missing=0;
    for (const item of entries) {
      if (!/^\d+$/.test(String(item.council_id)) || item.file!==item.council_id+'.json' || seen.has(item.file))
        return {...base,state:'missing',reason:'一覧の識別子・重複を確認'};
      seen.add(item.file);
      if (!present.has(item.file)) missing++;
      const date=dated(item);
      if (!date) { undated++; continue; }
      if (date.label>today) return {...base,state:'unknown',reason:'未来の開催日'};
      ordered.push({...date,item});
    }
    if (missing) return {...base,state:'missing',reason:'本文ファイル欠落 '+missing+'件'};
    if (!ordered.length) return {...base,state:'unknown',reason:'開催日不明'};
    ordered.sort((a,b)=>b.through.localeCompare(a.through));
    const age=Math.max(0,(Date.parse(today)-Date.parse(ordered[0].through))/DAY);
    return {...base,state:age>=180?'old':'recent',ordered,latest:ordered[0].label,age,undated};
  } catch(e) {
    return {...base,state:'missing',reason:e.code==='ENOENT'?'一覧・フォルダなし':'一覧の読取・日付エラー'};
  }
}

function agendaDay(s, row) {
  if (validDay(s.date)) return s.date;
  const parts=String(s.name||'').normalize('NFKC').match(/^(\d{1,2})月(\d{1,2})日/);
  if (!parts) return row.item.start_date===row.item.end_date ? row.item.start_date : null;
  const day=row.through.slice(0,4)+'-'+parts[1].padStart(2,'0')+'-'+parts[2].padStart(2,'0');
  return validDay(day) && (!row.item.start_date || day>=row.item.start_date) && day<=row.through ? day : null;
}

// Read only the tracked cities' later meetings. Older, undated and remote-only
// bodies cannot establish a policy change; no excerpt is sent to Actions.
export function follow(track, info, today, load=read) {
  const out={city:flat(track.city),key:flat(track.key),matches:[],warnings:[],reviewDue:false};
  if (!validDay(track.checked) || !validDay(track.reviewAfter) ||
      !validDay(track.minutesThrough ?? track.checked)) {
    out.warnings.push('確認日または再確認日の形式不正');
    return out;
  }
  out.reviewDue=today>=track.reviewAfter;
  const since=track.minutesThrough ?? track.checked;
  const forms=terms.get(track.key);
  if (!forms || !info?.ordered || info.slug!==track.city) {
    out.warnings.push('話題または議事録の照合保留');
    return out;
  }
  if (info.undated) out.warnings.push('開催日不明の会議あり');
  let bytes=0;
  for (const row of info.ordered) {
    if (row.through<=since) break;
    const {file,council_id:id}=row.item;
    const path=info.slug+'/minutes/'+file;
    try {
      if (load===read) bytes+=statSync(resolve(root,path)).size;
      if (bytes>48*1024*1024) { out.warnings.push('確認対象が48MiB超のため残りは保留'); break; }
      const body=load(path);
      if (String(body.council_id)!==String(id) || !Array.isArray(body.schedules) || !body.schedules.length)
        throw Error('body');
      let match=false;
      for (const schedule of body.schedules) {
        const day=agendaDay(schedule,row);
        if (day && (day<=since || day>today)) continue;
        if (!Array.isArray(schedule.minutes)) throw Error('minutes');
        const hit=schedule.minutes.some(m=>typeof m.text==='string' &&
          !['名簿','目次','○議長'].includes(m.minute_type) && forms.some(f=>m.text.includes(f)));
        if (hit && (day || row.item.start_date>since)) match=true;
        else if (hit) out.warnings.push('該当語句の開催日要確認 #'+id);
      }
      if (match) out.matches.push({id,latest:row.label});
    } catch { out.warnings.push('本文照合保留 #'+id); }
  }
  return out;
}

export function audit({today=todayJST(),load=read,list=files}={}) {
  if (!validDay(today)) throw Error('基準日が不正です');
  const cities=load('municipalities.json').filter(c=>c.active!==false);
  if (!cities.length || new Set(cities.map(c=>c.slug)).size!==cities.length) throw Error('議会一覧が空または重複しています');
  const reports=cities.map(c=>inspect(c,today,load,list));
  const byCity=new Map(reports.map(r=>[r.slug,r]));
  const tracks=load('policy-tracks.json').map(t=>follow(t,byCity.get(t.city),today,load));
  const counts={recent:0,old:0,missing:0,unknown:0,unavailable:0,restricted:0};
  for (const r of reports) counts[r.state]++;
  return {today,counts,tracks,cities:reports.map(({ordered,...r})=>r)};
}

export function summary({today,counts:c,tracks,cities}) {
  const lines=['','## 会議録の収録状況（'+today+'・日本時間）','',
    cities.length+'議会の公開用データを点検。自治体サイトの新着確認とは別の集計です。','',
    '| 直近の開催から180日未満 | 180日以上 | 欠落・不整合 | 日付要確認 | 本文の公開未確認 | 掲載制限 |',
    '|---:|---:|---:|---:|---:|---:|',
    '| '+[c.recent,c.old,c.missing,c.unknown,c.unavailable,c.restricted].join(' | ')+' |','',
    '開催日が判明した範囲で判定（月のみは月末基準）。経過日数だけでは収録漏れと判断できません。'];
  const warnings=[];
  for (const cat of ['missing','unknown','old']) {
    const rows=cities.filter(r=>r.state===cat).sort((a,b)=>(b.age||0)-(a.age||0));
    if (!rows.length) continue;
    const label={old:'開催から180日以上',missing:'一覧・本文ファイル要確認',unknown:'日付要確認'}[cat];
    if (cat!=='old') warnings.push(label+' '+rows.length+'議会。実行サマリーを確認してください');
    lines.push('','<details><summary>'+label+'（'+rows.length+'議会）</summary>','',
      ...rows.map(r=>'- '+r.name+'　'+(r.reason??r.latest)),'','</details>');
  }
  lines.push('','### 政策の再確認','',
    '確認基準日より後の会議録にある関連語を照合。後日収録された基準日以前の発言や表記揺れは見落とす場合があります。語句の一致は政策決定を示しません。','');
  for (const t of tracks) {
    const msg=[...t.warnings];
    if (t.reviewDue) msg.push('再確認日到来');
    if (t.matches.length) msg.push('関連語を含む会議 '+t.matches.length+'件');
    const title=t.city+' / '+t.key;
    if (msg.length) warnings.push(title+' '+msg.slice(0,4).join('、'));
    lines.push('- '+title+'　'+(msg.join('、')||'新たな確認候補なし'));
    for (const m of t.matches.slice(0,10)) lines.push('  - [会議 #'+m.id+'（'+m.latest+'）](https://chihougikai.com/'+t.city+'/minutes/'+m.id+')');
    if (t.matches.length>10) lines.push('  - ほか'+(t.matches.length-10)+'会議');
  }
  return {body:lines.join('\n')+'\n',warnings};
}
if (import.meta.main) {
  const result=audit();
  const {body,warnings}=summary(result);
  if (process.argv.includes('--json')) console.log(JSON.stringify(result,null,2));
  else {
    for (const message of warnings) console.warn('::warning title=会議録の確認::'+message);
    console.log(body);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,body);
  }
}
