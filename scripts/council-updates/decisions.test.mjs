import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {indexes,refresh,validate} from './decisions.mjs';

const all = JSON.parse(await readFile(new URL('decisions.json',import.meta.url),'utf8'));
const seed = all.filter(r=>r.year===2026 && ((r.kind==='定例会' && r.number<=4) || (r.city==='eniwa' && r.kind==='臨時会' && r.number<=3)));
const mock = rows => {
  const files = new Map(Object.values(indexes).map(url=>[url,'']));
  const years = new Set();
  for (const r of rows) {
    const root = indexes[r.city];
    const path = new URL(r.source).pathname;
    if (r.city==='chitose') {
      files.set(root,files.get(root)+'<li><a class="link" href="'+path+'">議決結果：<span>'+r.title+'</span> （'+r.month+'月）</a></li>');
      files.set(r.source,'<a href="'+r.url+'">'+r.title+'議決結果表 （PDF 80.4 KB）</a>');
    } else {
      if (!years.has(r.year)) {
        files.set(root,files.get(root)+'<li><a href="'+path+'">令和'+(r.year-2018)+'年 恵庭市議会 定例会・臨時会の会議結果</a></li>');
        years.add(r.year);
      }
      const label = r.title.replace('令和8年第4回','令和８年第４');
      files.set(r.source,(files.get(r.source)||'')+'<a class="pdf" href="'+new URL(r.url).pathname+'">'+label+'（'+r.month+'月1日～2日） (PDFファイル: 82.5KB)</a>');
    }
    files.set(r.url,'PDF');
  }
  return {files, read: async (url,pdf) => {
    if (!files.has(url)) throw Error('missing file '+url);
    if (pdf) assert.equal(files.get(url),'PDF');
    return files.get(url);
  }};
};
test('official 2026 seed and retained data pass local validation',()=>{
  validate(all);
  assert.equal(seed.filter(r=>r.city==='chitose').length,4);
  assert.equal(seed.filter(r=>r.city==='eniwa').length,7);
  assert.throws(()=>validate([...seed,seed[0]]),/重複/);
  assert.throws(()=>validate(seed.slice(1)),/欠落/);
  assert.throws(()=>validate(seed.filter(r=>r!==seed[1])),/欠番/);
});
test('normalization, omitted 回, relative links, no timestamp churn',async()=>{
  const {read} = mock(seed);
  const result = await refresh(seed,{year:2026,read});
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.rows,seed);
});
const next = ['chitose','eniwa'].map((city,i)=>({city,year:2027,kind:'定例会',number:1,month:3,
  title:'令和9年第1回定例会',source:new URL('2027.html',indexes[city]).href,url:new URL('2027.pdf',indexes[city]).href}));
test('cross-year discovery, deduplication and idempotence',async()=>{
  const {read,files} = mock([...next,...seed]);
  files.set(indexes.chitose,files.get(indexes.chitose).repeat(2));
  const result = await refresh(seed,{year:2027,read});
  assert.deepEqual(result.issues,[]);
  assert.equal(result.rows.length,seed.length+2);
  assert.deepEqual((await refresh(result.rows,{year:2027,read})).rows,result.rows);
});
test('failed PDF stops updates only in the affected municipality',async()=>{
  const {files,read} = mock([...next,...seed]);
  files.delete(next[0].url);
  const result = await refresh(seed,{year:2027,read});
  assert.equal(result.issues.length,1);
  assert.match(result.issues[0],/chitose/);
  assert.equal(result.rows.length,seed.length+1);
  assert.deepEqual(result.rows.filter(r=>r.city==='chitose'),seed.filter(r=>r.city==='chitose'));
});
test('missing meeting and timeout keep both old series intact',async()=>{
  const {files,read} = mock(seed.slice(1));
  files.delete(indexes.eniwa);
  const result = await refresh(seed,{year:2026,read});
  assert.equal(result.issues.length,2);
  assert.match(result.issues[0],/一覧から消え/);
  assert.deepEqual(result.rows,seed);
});
test('offsite link and conflicting duplicate stop publication',async()=>{
  const {files,read} = mock(seed);
  files.set(seed[0].source,files.get(seed[0].source).replace(seed[0].url,'https://example.com/bad.pdf'));
  const en = seed.at(-1);
  files.set(en.source,files.get(en.source)+'<a href="other.pdf">'+en.title+'（2月）</a>');
  const result = await refresh(seed,{year:2026,read});
  assert.match(result.issues[0],/ドメイン外/);
  assert.match(result.issues[1],/同一キー/);
  assert.deepEqual(result.rows,seed);
});
