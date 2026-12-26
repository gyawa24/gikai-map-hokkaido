// 固定した対象ファイルだけを比較する。複数ファイルを一度に rename はできないため、
// 全件の書込前に復元情報を残し、途中中断のまま正常扱いにしない。
import {linkSync,lstatSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

const pending=root=>join(root,'.council-decisions.pending');
function readLocal(root,name) {
  const file=join(root,name);
  const meta=lstatSync(file);
  if (!meta.isFile() || realpathSync(file)!==join(realpathSync(root),name)) throw Error('通常ファイル以外は処理しません '+name);
  return readFileSync(file,'utf8');
}
function save(root,name,from,to) {
  const file=join(root,name), tmp=file+'.tmp-'+randomUUID();
  writeFileSync(tmp,to,{flag:'wx',flush:true,mode:lstatSync(file).mode & 0o777});
  try {
    if (readLocal(root,name)!==from) throw Error('書込前に変更されています '+name);
    renameSync(tmp,file);
  } catch(e) {
    unlinkSync(tmp);
    throw e;
  }
}
function restore(root,items) {
  // 途中に手編集があれば一部だけを戻すこともしない。
  const undo=items.filter(({name,before,after})=>{
    const current=readLocal(root,name);
    if (current===before) return false;
    if (current!==after) throw Error('第三の内容を検出、手編集を保護 '+name);
    return true;
  });
  for (const {name,after,before} of undo.reverse()) save(root,name,after,before);
  for (const {name,before} of items) {
    if (readLocal(root,name)!==before) throw Error('復元後の不一致 '+name);
  }
  unlinkSync(pending(root));
  return undo.length;
}
export function hasPending(root) {
  const stat=lstatSync(pending(root),{throwIfNoEntry:false});
  if (stat && !stat.isFile()) throw Error('復元記録が通常ファイルではありません');
  return !!stat;
}
export function snapshot(root,paths) {
  if (hasPending(root)) throw Error('議決同期が中断しています。実行中の処理がないことを確認して --recover');
  return new Map(paths.map(name=>[name,readLocal(root,name)]));
}
export function commit(root,base,changes,afterWrite=()=>{}) {
  if (!changes.size) return;
  for (const name of changes.keys()) if (!base.has(name)) throw Error('対象外の書き込み');
  const items=Array.from(base,([name,before])=>({name,before,
    after:changes.has(name)?JSON.stringify(changes.get(name),null,2)+'\n':before}));
  const journal={version:1,host:hostname(),pid:process.pid,items};
  const tmp=pending(root)+'-'+randomUUID();
  writeFileSync(tmp,JSON.stringify(journal),{flag:'wx',mode:0o600,flush:true});
  try {
    linkSync(tmp,pending(root));
  } finally {
    unlinkSync(tmp);
  }
  try {
    for (const {name,before} of items) if (readLocal(root,name)!==before) throw Error('同期中の変更 '+name);
  } catch(e) {
    unlinkSync(pending(root)); // まだ1件も更新していない。
    throw e;
  }
  try {
    for (const {name,before,after} of items) if (before!==after) {
      save(root,name,before,after);
      afterWrite(name);
    }
    for (const {name,after} of items) if (readLocal(root,name)!==after) throw Error('書込後の不一致 '+name);
    unlinkSync(pending(root));
  } catch(e) {
    try {
      restore(root,items);
    } catch (failure) {
      throw Error('自動復元保留。復元記録を保持 '+failure.message+' / '+e.message);
    }
    throw Error('同期中止、変更前に自動復元 '+e.message);
  }
}
export function recover(root,paths,verify) {
  if (!hasPending(root)) return 0;
  const j=JSON.parse(readFileSync(pending(root),'utf8'));
  if (j.version!==1 || j.host!==hostname() || !Number.isSafeInteger(j.pid) || j.pid<=0 ||
    !Array.isArray(j.items) || j.items.length!==paths.length ||
    !j.items.every((r,i)=>r?.name===paths[i] && typeof r.before==='string' && typeof r.after==='string')) {
    throw Error('復元記録の形式・ホスト・対象が異なります');
  }
  try {
    process.kill(j.pid,0); // 生存確認のみ。プロセスを終了しない。
    throw Error('議決同期が実行中です');
  } catch(e) {
    if (e.code!=='ESRCH') throw e;
  }
  for (const side of ['before','after']) {
    const records=new Map(j.items.map(r=>[r.name,JSON.parse(r[side])]));
    verify(name=>records.get(name),side);
  }
  return restore(root,j.items);
}
