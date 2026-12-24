import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {compare,extract,audit} from './roster.mjs';

test('whitespace, IVS and spelling variants, duplicate names',()=>{
  const diff=compare(['渡邊 昭','山田 一郎','吉田 明'],['渡辺 昭','山 田　一郎','吉田明\u{E0100}']);
  assert.deepEqual(diff.onlyLocal,['渡邊昭','吉田明']);
  assert.equal(diff.possible.length,2);
  assert.throws(()=>compare(['佐藤太郎','佐藤 太郎'],['佐藤太郎']),/同姓同名/);
  assert.throws(()=>compare(['職名'],[]),/氏名/);
});
test('Naie vacancy is not a name and committee members are not counted twice',()=>{
  const t='<table><tr><th>職名</th><th>氏名</th><th>当選回数</th><th>所属党派</th></tr>'+
    '<tr><td></td><td>森 岡&nbsp;新 二</td><td>6</td><td></td></tr>'+
    '<tr><td></td><td>欠 員</td><td></td><td></td></tr></table>';
  assert.deepEqual(extract('naie',t+t),['森岡新二']);
});
test('Kyogoku committee rows deduplicated without inferring seats',()=>{
  const t='<table><tr><th>町議会議員及び所属</th></tr><tr><td>議長</td><td>小柳　光義</td></tr>'+
    '<tr><th>総務常任委員会</th><td>委員</td><td>渡邊　昭<br>小柳 光義</td></tr></table>';
  assert.deepEqual(extract('kyogoku',t),['小柳光義','渡邊昭']);
});
test('Abashiri checks headcount before reporting a difference',async()=>{
  const h='現員：2人<p><img><br>石垣 直樹（49歳）2期<br>委員</p><p>井戸　達也（56歳）4期</p>';
  const local=['石垣直樹','小田部照'];
  const {notices} = await audit('abashiri',local,async()=>h);
  assert.equal(notices.length,2);
  assert.deepEqual(local,['石垣直樹','小田部照']);
  assert.throws(()=>extract('abashiri',h.replace('2人','3人')),/不一致/);
});
test('Chitose extracts visible captions only',()=>{
  assert.deepEqual(extract('chitose','<h3>議席番号３</h3><figcaption><strong>小川 陽平（おがわ ようへい)</strong></figcaption>'),['小川陽平']);
});
test('Eniwa name columns, missing mapping and remote PDF rejection',async()=>{
  const stream=t=>Buffer.concat([Buffer.from('stream\n'),deflateSync(Buffer.from(t)),Buffer.from('\nendstream\n')]);
  const pdf=Buffer.concat([Buffer.from('%PDF-1.5\n'),stream('begincmap +F0+ <AB01> <5C71> <AB02> <7530>'),
    stream('/F0 10.2 Tf\n<AB01> Tj\n6.719 0 TD <AB02> Tj\n218.04 0 TD <AB02AB01> Tj\n/F0 9.3 Tf')]);
  assert.deepEqual(extract('eniwa','現員数 2人',pdf),['山田','田山']);
  assert.throws(()=>extract('eniwa','現員数 3人',pdf),/不一致/);
  assert.throws(()=>extract('eniwa','現員数 2人',Buffer.from('%PDF-1.5')),/形式/);
  let calls=0;
  await assert.rejects(()=>audit('eniwa',[],async()=>{calls++;return '<a href="https://example.org/file.pdf">議員名簿</a>'}));
  assert.equal(calls,1);
});
test('既知の差分を繰り返し警告せず、解消時も表示の確認を促す',async()=>{
  const old='現員：2人<p>石垣 直樹（49歳）2期</p><p>井戸　達也（56歳）4期</p>';
  const now=old.replace('2人','3人')+'<p>山田 太郎（48歳）3期</p>';
  const local=['石垣直樹','井戸達也','山田太郎'];
  assert.equal((await audit('abashiri',local,async()=>old,['山田太郎'])).changed,false);
  const resolved=await audit('abashiri',local,async()=>now,['山田太郎']);
  assert.equal(resolved.changed,true);
  assert.match(resolved.notices[0],/解消/);
});
