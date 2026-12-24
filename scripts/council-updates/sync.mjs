import {readFileSync,writeFileSync,appendFileSync,renameSync} from "node:fs";
import {resolve,join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {indexes,refresh,validate} from "./decisions.mjs";

const root=resolve(import.meta.dirname,"../..");
const read=p=>JSON.parse(readFileSync(join(root,p),"utf8"));
const key=s=>s.normalize("NFKC").replace(/\s/g,"");
const file="scripts/council-updates/decisions.json";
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
  for(const item of existing){
    const k=key(item.session);
    if(!incoming.has(k)) keep.push(item);
    else if(!isDeepStrictEqual(item,managed.get(k))) throw Error("別の資料と競合 "+k);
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
  if(!["--check","--refresh","--init","--dry-run"].includes(mode))throw Error("sync.mjs --check|--refresh|--init|--dry-run");
  const before=validate(read(file));
  let rows=before;
  const logs=[];
  if(mode==="--refresh" || mode==="--dry-run"){
    const report=await refresh(before);
    rows=report.rows;
    for(const [city,s] of Object.entries(report.status))logs.push(city+" "+s.checked+"会議確認、直近 "+s.latest);
    for(const issue of report.issues){
      const clean=issue.replace(/[\r\n%]/g," ").slice(0,360);
      console.warn("::warning::"+clean);
      logs.push("更新保留 "+clean);
    }
    if(mode==="--dry-run" && report.issues.length)process.exitCode=1;
  }
  const changes=buildChanges(before,rows,mode==="--init");
  if(mode==="--check"&&changes.size)throw Error("議決台帳と掲載分が不一致");
  if(mode==="--refresh"||mode==="--init"){
    for(const [p,data] of changes){
      const temp=join(root,p+".tmp-"+process.pid);
      writeFileSync(temp,JSON.stringify(data,null,2)+"\n",{flag:"wx"});
      renameSync(temp,join(root,p));
    }
  }
  logs.push("議決結果 新着"+(rows.length-before.length)+"件、変更対象"+changes.size+"ファイル");
  console.log(logs.join("\n"));
  if(mode!=="--check" && process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,"\n## 議決結果の照合\n\n- "+logs.join("\n- ")+"\n");
  // A check runs after the refresh in the same Actions step. Preserve its only publication signal.
  if(mode==="--refresh" && process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,"changed="+(changes.size>0?"yes":"no")+"\n");
}
if(import.meta.main)await main(process.argv[2]);
