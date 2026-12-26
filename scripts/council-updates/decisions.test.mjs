import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {indexes,refresh,validate} from './decisions.mjs';

const all = JSON.parse(await readFile(new URL('decisions.json',import.meta.url),'utf8'));
const seed = all.filter(r=>r.year===2026 && ((r.kind==='定例会' && r.number<=4) || (r.city==='eniwa' && r.kind==='臨時会' && r.number<=3) ||
  (r.city==='hakodate' && r.kind==='臨時会' && r.number===1) ||
  (r.city==='tomakomai' && r.number>=17 && r.number<=21)));
// 令和8年の公式4会期と試験用の翌年開催例。年またぎの臨時会は実在を示さない。
const kitaDates={
  '00158891': ['2月16日（月）','3月19日（木）'],
  '00159775': ['6月5日（金）','6月29日（月）'],
  '00160522': ['9月7日（月）','10月2日（金）'],
  '00161142': ['11月26日（木）','12月21日（月）'],
  '00999901': ['1月18日（月）',null],
  '00999902': ['3月1日（月）','3月19日（金）'],
  '00999903': ['6月1日（火）',null],
};
const mock = rows => {
  const files = new Map(Object.values(indexes).map(url=>[url,'']));
  const years = new Set();
  for (const r of rows) {
    const root = indexes[r.city];
    const path = new URL(r.source).pathname;
    if (r.city==='chitose') {
      files.set(root,files.get(root)+'<li><a class="link" href="'+path+'">議決結果：<span>'+r.title+'</span> （'+r.month+'月）</a></li>');
      files.set(r.source,'<a href="'+r.url+'">'+r.title+'議決結果表 （PDF 80.4 KB）</a>');
    } else if (r.city==='hakodate') {
      const name=r.title.replaceAll('8','８');
      files.set(root,files.get(root)+'<li><a href="'+path+'">'+name+'</a></li>');
      files.set(r.source,'<h1>'+name+'議決結果一覧</h1><li>会期の決定について　'+r.month+'月1日　決定</li>'+
        '<a href="'+new URL(r.url).pathname+'">'+name+'会議結果[PDF：66.1KB]</a>'+
        '<a href="other.csv">'+name+'会議結果[CSV：4.2KB]</a>');
    } else if (r.city==='tomakomai') {
      const label='第'+r.number+'回'+r.kind;
      const y='令和'+(r.year-2018)+'年';
      files.set(root,files.get(root)+'<h2>令和'+(r.year-(r.month<4?2019:2018))+'年度</h2>'+
        '<h3>\u200b'+label+' '+y+r.month+'月４日（木）～'+r.month+'月１１日（金）</h3><table></table>'+
        '<a href="'+new URL(r.url).pathname+'">'+label+'議決結果表</a>(232.3KB)');
    } else if (r.city==='kitahiroshima') {
      const [start,end]=kitaDates[path.match(/(\d{8})\.html$/)[1]];
      const year='令和'+(r.year-2018)+'年（'+r.year+'年）';
      files.set(root,files.get(root)+'<li><a href="'+path+'"><span>'+r.title+'</span>の結果</a></li>');
      files.set(r.source,'<h1>'+r.title+'の結果</h1><p>'+r.title+'が'+year+start+'に開会し、'+
        (end?year+end:'同日')+'に閉会となりました。</p><span>PDF</span><a href="'+new URL(r.url).pathname+
        '">'+r.title+'議決結果</a><a href="other.pdf">'+r.title+'議案書</a>');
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
  assert.equal(seed.filter(r=>r.city==='kitahiroshima').length,4);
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
const kitaNext=(id,kind,number,month)=>({city:'kitahiroshima',year:2027,kind,number,month,
  title:'令和9年第'+number+'回'+kind,
  source:new URL('/hotnews/detail/'+id+'.html',indexes.kitahiroshima).href,
  url:new URL('/hotnews/files/00999900/'+id+'/giketukekka.pdf',indexes.kitahiroshima).href});
next.push(kitaNext('00999901','臨時会',1,1),kitaNext('00999902','定例会',1,3));
const futureHak={city:'hakodate',year:2027,kind:'定例会',number:1,month:3,title:'令和9年第1回定例会',
  source:new URL('/docs/2027031200001/',indexes.hakodate).href,
  url:new URL('/docs/2027031200001/file_contents/file_20270312120000_1.pdf',indexes.hakodate).href};
const futureTom={city:'tomakomai',year:2027,kind:'臨時会',number:22,month:1,title:'令和9年第22回臨時会',
  source:indexes.tomakomai,url:new URL('/files/00049100/00049149/20270112120000.pdf',indexes.tomakomai).href};
next.push(futureHak,futureTom);
const nextTime={year:2027,asOf:'2027-07-01'};
test('cross-year discovery, deduplication and idempotence',async()=>{
  const {read,files} = mock([...next,...seed]);
  files.set(indexes.chitose,files.get(indexes.chitose).repeat(2));
  const result = await refresh(seed,{...nextTime,read});
  assert.deepEqual(result.issues,[]);
  assert.equal(result.rows.length,seed.length+next.length);
  assert.deepEqual((await refresh(result.rows,{...nextTime,read})).rows,result.rows);
});
test('failed PDF stops updates only in the affected municipality',async()=>{
  const {files,read} = mock([...next,...seed]);
  files.delete(next[0].url);
  const result = await refresh(seed,{...nextTime,read});
  assert.equal(result.issues.length,1);
  assert.match(result.issues[0],/chitose/);
  assert.equal(result.rows.length,seed.length+next.length-1);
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
  const en = seed.find(x=>x.city==='eniwa');
  files.set(en.source,files.get(en.source)+'<a href="other.pdf">'+en.title+'（2月）</a>');
  const result = await refresh(seed,{year:2026,read});
  assert.match(result.issues[0],/ドメイン外/);
  assert.match(result.issues[1],/同一キー/);
  assert.deepEqual(result.rows,seed);
});

const kitaSeed = seed.filter(r=>r.city==='kitahiroshima');
test('北広島市の公式4会期は開会月と記事番号を保持、議案書を除外', async()=>{
  const checked=[];
  const {read,files}=mock(seed);
  const root=indexes.kitahiroshima;
  files.set(root,files.get(root).replaceAll('令和8年','令和８年')+
    '<a href="/hotnews/detail/00157179.html">令和7年第2回臨時会の結果</a>');
  const result = await refresh(seed,{year:2026,read:async(url,pdf)=>{
    if(pdf && url.startsWith(new URL(root).origin+'/'))checked.push(url);
    return read(url,pdf);
  }});
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(checked,kitaSeed.map(r=>r.url));
  assert.deepEqual(kitaSeed.map(r=>[r.number,r.month,new URL(r.source).pathname.split('/').at(-1),r.url.split('/').at(-1)]),[
    [4,11,'00161142.html','giketukekka.pdf'],
    [3,9,'00160522.html','giketukekka.pdf'],
    [2,6,'00159775.html','giketukekka2.pdf'],
    [1,2,'00158891.html','giketukekka.pdf'],
  ]);
  assert.deepEqual(result.status.kitahiroshima,{checked:4,count:4,latest:'令和8年第4回定例会'});
});

const hold = async (change, expected, options={})=>{
  const {files,read}=mock([...next,...seed]);
  change(files);
  const result=await refresh(seed,{...nextTime,...options,read});
  assert.equal(result.issues.length,1);
  assert.match(result.issues[0],/^kitahiroshima 更新保留・既存分を維持/);
  assert.match(result.issues[0],expected);
  assert.deepEqual(result.rows.filter(r=>r.city==='kitahiroshima'),kitaSeed);
  assert.equal(result.status.kitahiroshima,undefined);
  assert.equal(result.rows.length,seed.length+next.length-2);
};
const changeLink = (url,from,to) => files=>{
  assert.ok(files.get(url).includes(from));
  files.set(url,files.get(url).replace(from,to));
};
test('北広島市で会議番号の欠番や最新会の詳細・PDF未取得があれば他の四市だけ更新', async()=>{
  await hold(files=>files.delete(next[3].source),/missing file/);
  await hold(files=>files.delete(next[3].url),/missing file/);
  await hold(files=>files.delete(indexes.kitahiroshima),/missing file/);
  await hold(files=>files.set(indexes.kitahiroshima,files.get(indexes.kitahiroshima)+
    '<span>令和9年第2回定例会の結果</span>'),/未取得/);
  await hold(files=>files.set(indexes.kitahiroshima,files.get(indexes.kitahiroshima)+
    '<a href="other.html">令和9年第1回定例会の結果（修正）</a>'),/会議名/);
  await hold(files=>files.set(indexes.kitahiroshima,mock(seed).files.get(indexes.kitahiroshima)),/当年/);
  const third=kitaNext('00999903','臨時会',3,6);
  const gap=await refresh(seed,{...nextTime,read:mock([...next,third,...seed]).read});
  assert.match(gap.issues[0],/欠番 kitahiroshima\/2027\/臨時会\/2/);
  assert.deepEqual(gap.rows.filter(r=>r.city==='kitahiroshima'),kitaSeed);
});
test('北広島市の議決結果は同一会期・記事・公式ドメインだけを許可', async()=>{
  const src=next[3].source;
  await hold(changeLink(src,'第1回定例会議決結果','第2回定例会議決結果'),/不一致/);
  await hold(changeLink(src,'議決結果','議案書'),/欠落/);
  await hold(changeLink(src,'00999900/00999902/','00999900/00999901/'),/記事番号/);
  await hold(changeLink(src,'/hotnews/files/','https://example.com/hotnews/files/'),/ドメイン外/);
  await hold(changeLink(src,'議案書','議決結果'),/重複/);
  await hold(changeLink(src,'giketukekka.pdf','giansho1kara12.pdf'),/議決結果PDF名/);
  await hold(changeLink(kitaSeed[0].source,'giketukekka.pdf','giketsu_update.pdf'),/参照先/);
  await hold(changeLink(indexes.kitahiroshima,'/hotnews/detail/00999901.html','//example.org/00999901.html'),/ドメイン外/);
});
test('北広島市の会期は和暦・西暦・日付・曜日と閉会を二重確認', async()=>{
  const src=next[3].source;
  await hold(changeLink(src,'令和9年第1回定例会が','令和9年第2回定例会が'),/会議名/);
  await hold(changeLink(src,'2027年','2026年'),/日付/);
  await hold(changeLink(src,'3月1日（月）','2月30日（火）'),/日付/);
  await hold(changeLink(src,'3月1日（月）','3月1日（水）'),/曜日/);
  await hold(changeLink(src,'3月19日（金）','2月26日（金）'),/閉会日/);
  await hold(()=>{},/閉会日/,{asOf:'2027-03-18'});
});

test('函館と苫小牧の10件は開会月で登録、年度をまたぐ会議とCSVを区別',async()=>{
  const {files,read}=mock(seed);
  const tom=indexes.tomakomai;
  files.set(tom,files.get(tom).replaceAll('令和8年','令和８年')
    .replace('2月４日（木）～2月１１日（金）','２月１８日（水）～３月１６日（月）')
    .replace('1月４日（木）～1月１１日（金）','１月９日（金）')+
    '<h3>第16回定例会 令和７年１２月４日（木）～１２月１２日（金）</h3>'+
    '<h3><span>第５回定例会 令和元年１２月５日（木）～１２月１３日（金）</span></h3>');
  const result=await refresh(seed,{year:2026,read,asOf:'2026-12-25'});
  assert.deepEqual(result.issues,[]);
  const mapped=slug=>result.rows.filter(r=>r.city===slug).map(r=>[r.number,r.month,r.url.split('/').at(-1)]);
  assert.deepEqual(mapped('hakodate'),[
    [4,12,'file_20261216313168_1.pdf'],[3,9,'file_20269281141232_1.pdf'],
    [2,6,'file_20266173171449_1.pdf'],[1,2,'file_2026325322112_1.pdf'],[1,1,'file_202624314042_1.pdf']]);
  assert.deepEqual(mapped('tomakomai'),[
    [21,12,'20261215143635.pdf'],[20,9,'20260928172245.pdf'],[19,6,'20260827114710.pdf'],
    [18,2,'20260416142720.pdf'],[17,1,'20260113143225.pdf']]);
  assert.deepEqual(result.rows,seed);
});
async function isolate(city,edit,reason,extra={}) {
  const {files,read}=mock([...next,...seed]);
  edit(files);
  const result=await refresh(seed,{...nextTime,read,...extra});
  assert.equal(result.issues.length,1);
  assert.ok(result.issues[0].startsWith(city+' '));
  assert.match(result.issues[0],reason);
  assert.equal(result.rows.length,seed.length+next.length-1);
  assert.deepEqual(result.rows.filter(r=>r.city===city),seed.filter(r=>r.city===city));
}
test('函館の異なる記事・異なる会期・日付不明・重複・当年未掲載を保留', async()=>{
  const h=(f,re)=>isolate('hakodate',f,re);
  const detail=futureHak.source;
  await h(changeLink(detail,'2027031200001','2027031200002'),/記事番号/);
  await h(changeLink(detail,'第1回定例会議決結果一覧','第2回定例会議決結果一覧'),/見出し/);
  await h(changeLink(detail,'第1回定例会会議結果','第2回定例会会議結果'),/会議名/);
  await h(changeLink(detail,'3月1日','2月30日'),/日付/);
  await h(changeLink(detail,'会期の決定について','閉会'),/決定日/);
  await h(changeLink(detail,'other.csv','other.pdf'),/重複/);
  await h(changeLink(detail,'/docs/','https://example.org/docs/'),/ドメイン外/);
  await h(f=>f.delete(futureHak.url),/missing file/);
  const index=indexes.hakodate;
  await h(f=>f.set(index,mock(seed).files.get(index)),/当年/);
  await h(f=>f.set(index,f.get(index)+'<li>令和9年第2回定例会</li>'),/未取得/);
});
test('苫小牧は通算番号を検査、種別違い・別会期・欠番・任期途中の番号逆転を拒否',async()=>{
  const t=(from,to,re)=>isolate('tomakomai',changeLink(indexes.tomakomai,from,to),re);
  await t('第22回臨時会議決結果表','第22回定例会議決結果表',/会議名/);
  await t('令和9年1月','令和10年1月',/会期/);
  await t('1月１１日','1月１日',/閉会/);
  await t('00049149','00049150',/参照先/);
  await t('20261215143635','20261215143636',/参照先/);
  await t('20270112120000','20260112120000',/参照先/);
  await t('/files/','https://example.org/files/',/ドメイン外/);
  for (const number of [1,21,23]) {
    assert.throws(()=>validate([...seed,{...futureTom,number,title:'令和9年第'+number+'回臨時会'}]),/通算番号/);
  }
  await isolate('tomakomai',f=>f.delete(futureTom.url),/missing file/);
  await isolate('tomakomai',f=>f.set(indexes.tomakomai,f.get(indexes.tomakomai)+
    '<h3>第23回定例会 令和9年2月1日（月）</h3>'),/欠落/);
});
test('一時障害だけ再取得し、失敗した市は次の照合で復帰。繰り返しても差分なし',async()=>{
  const {read}=mock([...next,...seed]);
  const failures=new Map([[futureHak.url,1],[futureTom.url,3]]);
  const transport={pause:async()=>{},request:async(url)=>{
    if (failures.get(url)>0) {
      failures.set(url,failures.get(url)-1);
      return new Response('busy',{status:503});
    }
    return new Response(url.endsWith('.pdf')?'%PDF-1.6\n%%EOF':await read(url));
  }};
  const first=await refresh(seed,{...nextTime,transport});
  assert.equal(first.retries.length,3);
  assert.equal(first.issues.length,1);
  assert.match(first.issues[0],/tomakomai .*503.*3回取得/);
  assert.equal(first.rows.length,seed.length+next.length-1);
  const recovered=await refresh(first.rows,{...nextTime,transport});
  assert.deepEqual(recovered.issues,[]);
  assert.equal(recovered.rows.length,seed.length+next.length);
  assert.deepEqual((await refresh(recovered.rows,{...nextTime,transport})).rows,recovered.rows);
});
