import {readFileSync,appendFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {indexes,refresh,validate} from "./decisions.mjs";

import {snapshot,commit,recover} from "./transaction.mjs";

const root=resolve(import.meta.dirname,"../..");
const read=p=>JSON.parse(readFileSync(join(root,p),"utf8"));
const key=s=>s.normalize("NFKC").replace(/\s/g,"");
const file="scripts/council-updates/decisions.json";
const paths=[file,...Object.keys(indexes).flatMap(city=>["data/","site/data/"].map(d=>d+city+"/decisions.json"))];
const publication=(r)=>({
  session:r.title,source_url:r.source,
  pdf_links:[{title:r.title+"議決結果表",url:r.url}],
  description:r.title+"の議決結果（"+r.month+"月）",
});

// Only replace entries managed by this feed. Keep historic links and manually added material.
export function merge(existing, before, rows) {
  const managed=new Map(before.map(r=>[key(r.title),publication(r)]));
  const incoming=new Map(rows.map(r=>[key(r.title),publication(r)]));
  if (Array.from(managed.keys()).some(k=>!incoming.has(k))) throw Error("既存の議決結果を削除できません");
  const keep=[];
  const byURL=new Set([...incoming.values()].map(r=>r.pdf_links[0].url));
  const matched=new Set();
  for(const item of existing){
    const k=key(item.session);
    if(!incoming.has(k)) {
      if(item.pdf_links?.some(x=>byURL.has(x.url))) throw Error("掲載済み資料とURLが競合 "+k);
      keep.push(item);
    } else if(matched.has(k)) throw Error("掲載済みの会議が重複 "+k);
    else if(!isDeepStrictEqual(item,managed.get(k))) throw Error("別の資料と競合 "+k);
    else matched.add(k);
  }
  return [...incoming.values(),...keep];
}

export function buildChanges(before, rows, initial=false, load=read){
  validate(before);
  validate(rows);
  const changes=new Map();
  if(!isDeepStrictEqual(before,rows)) changes.set(file,rows);
  for(const city of Object.keys(indexes)){
    const paths=["data/","site/data/"].map(d=>d+city+"/decisions.json");
    const [a,b]=paths.map(load);
    if(!Array.isArray(a)||!isDeepStrictEqual(a,b))throw Error(city+" 議決結果の収集用・公開用不一致");
    const old=before.filter(x=>x.city===city);
    const fresh=rows.filter(x=>x.city===city);
    if(!initial && old.some(r=>!a.some(item=>key(item.session)===key(r.title)))) throw Error(city+" 公開用に欠落があります");
    const updated=merge(a,old,fresh);
    if(!isDeepStrictEqual(a,updated))for(const path of paths)changes.set(path,updated);
  }
  return changes;
}
async function main(mode){
  if(!["--check","--refresh","--init","--dry-run","--recover"].includes(mode))throw Error("sync.mjs --check|--refresh|--init|--dry-run|--recover");
  if(mode==="--recover"){
    const n=recover(root,paths,(load,side)=>{
      const records=validate(load(file));
      // --init 前には掲載分が不足している可能性がある。
      const delta=buildChanges(records,records,side==="before",load);
      if(side==="after" && delta.size)throw Error("復元記録の掲載分が不一致");
    });
    console.log("復元 "+n+"ファイル。--check で整合性を確認してください。");
    return;
  }
  const base=snapshot(root,paths), load=p=>JSON.parse(base.get(p));
  const before=validate(load(file));
  let held=0,retried=0;
  let rows=before;
  const logs=[];
  if(mode==="--refresh" || mode==="--dry-run"){
    const report=await refresh(before);
    rows=report.rows;
    held=report.issues.length;
    retried=report.retries.length;
    logs.push("照合成功 "+Object.keys(report.status).length+"/"+Object.keys(indexes).length+"市、保留 "+held+"市、再取得 "+retried+"回");
    for(const {host,attempt,delay} of report.retries)logs.push(host+" 再取得 "+attempt+"回目、待機 "+delay+"ms");
    for(const [city,s] of Object.entries(report.status)) {
      logs.push(city+" "+s.checked+"会議確認、直近 "+s.latest+
        (s.awaiting?"（"+s.awaiting+"年分の初回掲載待ち）":""));
    }
    for(const issue of report.issues){
      const clean=issue.replace(/[\r\n%]/g," ").slice(0,360);
      console.warn("::warning::"+clean);
      logs.push("更新保留 "+clean);
    }
    if(mode==="--dry-run" && held)process.exitCode=1;
    if(held===Object.keys(indexes).length) {
      console.error("::error::議決結果は全市で保留。更新を停止し、現行を維持します。");
      process.exitCode=1;
    }
  }
  const changes=buildChanges(before,rows,mode==="--init",load);
  if(mode==="--check"&&changes.size)throw Error("議決台帳と掲載分が不一致");
  if(mode==="--refresh"||mode==="--init"){
    commit(root,base,changes);
  }
  logs.push("議決結果 新着"+(rows.length-before.length)+"件、変更対象"+changes.size+"ファイル");
  console.log(logs.join("\n"));
  if(mode!=="--check" && process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"\n## 議決結果の照合\n\n- "+logs.join("\n- ")+"\n");
  // A check runs after the refresh in the same Actions step. Preserve its only publication signal.
  if(mode==="--refresh" && process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,"held="+held+"\nretries="+retried+"\nchanged="+(changes.size>0?"yes":"no")+"\n");
}
if(import.meta.main)await main(process.argv[2]);
