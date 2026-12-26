import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {readOfficial,retryAfter} from './retry.mjs';
import {get,indexes} from './decisions.mjs';
import {snapshot,commit,recover,hasPending} from './transaction.mjs';
import {merge} from './sync.mjs';

const url=indexes.hakodate;
const fixture=(t)=>{
  const dir=mkdtempSync(join(tmpdir(),'council-recovery-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
};
test('GET で最大3回、Retry-After とタイムアウト後の待機を尊重',async()=>{
  let count=0;
  const delays=[];
  const request=async(u,opts)=>{
    assert.equal(u,url);
    assert.equal(opts.method,'GET');
    assert.equal(opts.redirect,'error');
    if (++count===1) return new Response('busy',{status:429,headers:{'Retry-After':'9'}});
    if (count===2) throw new DOMException('timeout','TimeoutError');
    return new Response('読取成功');
  };
  const actual=await get(url,false,{request,pause:async d=>delays.push(d)});
  assert.deepEqual(delays,[700,9000,5000]);
  assert.equal(actual,'読取成功');
  assert.equal(retryAfter('Fri, 25 Dec 2026 01:02:03 GMT',Date.UTC(2026,11,25,1,2)),3000);
  assert.equal(retryAfter('bad'),Infinity);
});
test('永続エラー・待機上限・PDF異常・本文上限は自動で再試行しない',async()=>{
  for (const [status,after,n] of [[403,'0',1],[404,'0',1],[302,'0',1],[206,'0',1],
    [503,'1800',1],[429,'bad',1],[408,'0',3],[502,'1',3],[500,'1',3],[504,'0',3],[200,'0',1]]) {
    let count=0;
    await assert.rejects(get(url,true,{request:async()=>{
      count++;
      return new Response('bad',{status,headers:{'Retry-After':after}});
    },pause:async()=>{}}),status===200?/PDF形式異常/:/HTTP/);
    assert.equal(count,n);
  }
  await assert.rejects(readOfficial(url,{limit:4,request:async()=>new Response('oversize'),pace:0}),/容量/);
});
test('一時DNS障害と接続中断だけを再取得し、恒久エラーは保留',async()=>{
  for (const [code,expected] of [['EAI_AGAIN',3],['ECONNRESET',3],['ENOTFOUND',1],['CERT_HAS_EXPIRED',1]]) {
    let count=0;
    await assert.rejects(get(url,false,{request:async()=>{
      count++;
      throw new Error('fetch failed',{cause:{code}});
    },pause:async()=>{}}),new RegExp(code));
    assert.equal(count,expected);
  }
});
const cases=(t)=>{
  const root=fixture(t);
  const names=['registry.json','data.json','site.json'];
  const changes=new Map(names.map(name=>[name,[1,2]]));
  for (const name of names) writeFileSync(join(root,name),'[1]\n');
  const base=snapshot(root,names);
  return {root,names,changes,base};
};
test('書込途中で失敗した場合は自動復元、成功時は全件の一致を確認',t=>{
  const {root,names,changes,base}=cases(t);
  assert.throws(()=>commit(root,base,changes,name=>{if(name==='data.json')throw Error('disk full');}),/自動復元/);
  assert.deepEqual(snapshot(root,names),base);
  commit(root,base,changes);
  assert.equal(hasPending(root),false);
  for (const v of snapshot(root,names).values()) assert.deepEqual(JSON.parse(v),[1,2]);
});
test('手編集との競合、別の書込中、対象外のファイルとリンクは上書きしない',t=>{
  const {root,names,changes,base}=cases(t);
  assert.throws(()=>commit(root,base,new Map([['/bad',[]]])),/対象外/);
  commit(root,base,changes,()=>{
    assert.throws(()=>snapshot(root,names),/中断/);
    assert.throws(()=>recover(root,names,()=>{}),/実行中/);
    assert.throws(()=>commit(root,base,changes),/EEXIST/);
  });
  assert.throws(()=>commit(root,base,changes),/同期中の変更/);
  symlinkSync(join(root,names[0]),join(root,'extra'));
  assert.throws(()=>snapshot(root,['extra']),/通常ファイル/);
});
test('処理途中に手編集が入った場合は復元記録を残して停止',t=>{
  const {root,changes,base}=cases(t);
  assert.throws(()=>commit(root,base,changes,()=>{
    writeFileSync(join(root,'data.json'),'edited');
    throw Error('interrupted');
  }),/手編集/);
  assert.equal(hasPending(root),true);
  assert.equal(readFileSync(join(root,'data.json'),'utf8'),'edited');
});
test('子プロセス強制終了後、復元対象の検証・競合保護・復元の再実行',t=>{
  const {root,names,changes,base}=cases(t);
  const mod=new URL('./transaction.mjs',import.meta.url).href;
  const child=spawnSync(process.execPath,['--input-type=module','-e',
    'import {commit} from '+JSON.stringify(mod)+';commit('+JSON.stringify(root)+',new Map('+
    JSON.stringify([...base])+'),new Map('+JSON.stringify([...changes])+'),()=>process.exit(17));']);
  assert.equal(child.status,17);
  assert.equal(hasPending(root),true);
  const check=()=>{};
  assert.throws(()=>recover(root,[...names].reverse(),check),/対象/);
  assert.throws(()=>recover(root,names,()=>{throw Error('corrupt');}),/corrupt/);
  writeFileSync(join(root,names[1]),'edited');
  assert.throws(()=>recover(root,names,check),/手編集/);
  writeFileSync(join(root,names[1]),base.get(names[1]));
  assert.equal(recover(root,names,check),1);
  assert.deepEqual(snapshot(root,names),base);
  assert.equal(recover(root,names,check),0);
});
test('別の見出しでの同じ結果表や重複掲載は上書きしない',()=>{
  const row={title:'令和8年第1回臨時会',source:url,url:url+'a.pdf',month:1};
  const published=merge([],[],[row]);
  assert.throws(()=>merge([{...published[0],session:'別の資料'}],[],[row]),/URLが競合/);
  assert.throws(()=>merge([...published,...published],[row],[row]),/重複/);
});
test('全市の取得失敗を検知、CIに保留数・変更なしを報告し、--check で上書きしない',t=>{
  const root=fixture(t);
  const stub=join(root,'mock.mjs');
  writeFileSync(stub,"globalThis.fetch=async()=>new Response('missing',{status:404});\n");
  const output=join(root,'output'), summary=join(root,'summary');
  const run=mode=>spawnSync(process.execPath,['--import',stub,join(import.meta.dirname,'sync.mjs'),mode],{
    env:{...process.env,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary},encoding:'utf8'});
  for(const mode of ['--dry-run','--refresh']){
    const result=run(mode);
    assert.equal(result.status,1);
    assert.match(result.stderr,/全市で保留/);
  }
  assert.equal(readFileSync(output,'utf8'),'held=5\nretries=0\nchanged=no\n');
  const report=readFileSync(summary,'utf8');
  assert.match(report,/保留 5市/);
  assert.equal(run('--check').status,0);
  assert.equal(readFileSync(summary,'utf8'),report);
});
