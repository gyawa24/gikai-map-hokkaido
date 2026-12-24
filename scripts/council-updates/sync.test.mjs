import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildChanges} from './sync.mjs';
import {recordPages} from '../../site/src/lib/recordPages.mjs';

const read = file=>JSON.parse(readFileSync(new URL('../../'+file,import.meta.url),'utf8'));
const registry=read('scripts/council-updates/decisions.json');

test('議決結果台帳の再実行に差分がない',()=>{
  assert.equal(buildChanges(registry,registry).size,0);
});
test('新着を両方の配信元へ同期し、既存資料と他市のデータを保持',()=>{
  const year=Math.max(...registry.map(r=>r.year))+1;
  const fresh={...registry[0],year,number:1,kind:'定例会',month:3,title:'令和'+(year-2018)+'年第1回定例会',
    url:'https://www.city.chitose.lg.jp/'+year+'.pdf'};
  const rows=[fresh,...registry], delta=buildChanges(registry,rows);
  assert.equal(delta.size,3);
  const path='data/chitose/decisions.json';
  assert.deepEqual(delta.get(path),delta.get('site/'+path));
  assert.deepEqual(delta.get(path).slice(1),read(path));
  assert.equal(buildChanges(rows,rows,false,p=>delta.get(p)??read(p)).size,0);
});
test('同期の片側だけの変更、掲載漏れと手編集の衝突は上書きしない',()=>{
  const run=fn=>buildChanges(registry,registry,false,p=>fn(read(p),p));
  assert.throws(()=>run((list,p)=>p.startsWith('site/')?list.slice(1):list),/不一致/);
  assert.throws(()=>run(list=>list.slice(1)),/欠落/);
  assert.throws(()=>run(list=>[{...list[0],note:'custom'},...list.slice(1)]),/競合/);
});
test('質問要約の氏名・議席・該当PDFと公式名簿の出典を照合',()=>{
  const {profiles,directories}=read('site/data/member-evidence.json');
  for(const p of profiles){
    const roster=read('site/data/'+p.city+'/members.json');
    assert.equal(roster.find(m=>m.seat_number===p.id)?.name,p.name);
    const official=new URL(directories.find(d=>d.city===p.city).links[0].url);
    assert.equal(official.protocol,'https:');
    for(const r of p.records){
      assert.equal(new URL(r.url).origin,official.origin);
      assert.ok(r.page>0 && r.url.endsWith('.pdf#page='+r.page));
    }
  }
});
test('政策の経過から飛べる会議録の発言位置を照合、出典は当該自治体に限定',()=>{
  for(const t of read('site/data/policy-tracks.json')){
    assert.ok(t.minutesThrough<=t.checked && t.checked<t.reviewAfter);
    let date='';
    for(const e of t.events){
      assert.ok(e.date>=date && e.date<=t.checked && e.links.length);
      date=e.date;
      for(const [,url] of e.links){
        if (url.startsWith('https://')){
          const parsed=new URL(url);
          assert.equal(parsed.host,new URL(registry.find(r=>r.city===t.city).source).host);
          continue;
        }
        const [,slug,id,part,schedule,minute]=url.match(/^\/(\w+)\/minutes\/(\d+)\/records\/(\d+)#minute-(\d+)-(\d+)$/);
        assert.equal(slug,t.city);
        const body=read('site/data/'+slug+'/minutes/'+id+'.json');
        const page=recordPages(body)[Number(part)-1];
        assert.equal(page.schedule.schedule_id,Number(schedule));
        assert.ok(page.items.some(item=>item.minute_id===Number(minute)),url);
      }
    }
  }
});

test('議決だけが更新された日の公開フラグを後続の整合性検査で上書きしない', t=>{
  const dir=mkdtempSync(join(tmpdir(),'council-check-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const output=join(dir,'output'), summary=join(dir,'summary');
  writeFileSync(output,'changed=yes\n');
  writeFileSync(summary,'議決結果 新着1件\n');
  execFileSync(process.execPath,[fileURLToPath(new URL('./sync.mjs',import.meta.url)),'--check'],{
    env:{...process.env,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary},
  });
  assert.equal(readFileSync(output,'utf8'),'changed=yes\n');
  assert.equal(readFileSync(summary,'utf8'),'議決結果 新着1件\n');
});
