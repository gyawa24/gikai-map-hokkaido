import test from 'node:test';
import assert from 'node:assert/strict';
import {inspect,follow,audit,summary} from './coverage.mjs';

const city={name:'照合町',slug:'demo'};
const day='2026-12-24';
const item={council_id:1,file:'1.json',start_date:'2026-06-25',end_date:'2026-06-27'};
const files=()=>new Set(['1.json']);
const track={city:'demo',key:'lunch-fees',checked:'2026-06-26',reviewAfter:'2027-04-01'};
const session=(text,d='06月27日')=>({council_id:1,schedules:[{
  name:d+'－01号',minutes:[{minute_type:'◆質問',text}]
}]});
const info=inspect(city,day,()=>[item],files);

test('180 days inclusive, month precision conservative, latest from unsorted index',()=>{
  assert.equal(info.state,'old');
  assert.equal(info.age,180);
  assert.equal(inspect(city,day,()=>[item,{council_id:2,file:'2.json',sort_date:'2026-06'}],
    ()=>new Set(['1.json','2.json'])).state,'recent');
  assert.equal(inspect(city,day,()=>[{...item,end_date:'2026-06-28'}],files).age,179);
  assert.equal(inspect(city,day,()=>[{council_id:1,file:'1.json'}],files).state,'unknown');
});
test('restricted and unavailable municipalities bypass both local file readers',()=>{
  let reads=0;
  const probe=()=>{reads++;};
  assert.equal(inspect({...city,minutes_access:'restricted'},day,probe,probe).state,'restricted');
  assert.equal(inspect({...city,minutes_status:'unavailable'},day,probe,probe).state,'unavailable');
  assert.equal(reads,0);
});
test('missing, invalid, duplicate and future records never pass as recent',()=>{
  assert.equal(inspect(city,day,()=>[item],()=>new Set()).state,'missing');
  assert.equal(inspect(city,day,()=>{throw Error('invalid')},files).state,'missing');
  assert.equal(inspect(city,day,()=>[item,item],files).state,'missing');
  assert.equal(inspect(city,day,()=>[{...item,file:'../a.json'}],files).state,'missing');
  assert.equal(inspect(city,day,()=>[{...item,end_date:'2026-12-25'}],files).state,'unknown');
});
test('only later days and matching subjects generate review candidates, one per meeting',()=>{
  assert.deepEqual(follow(track,info,day,()=>session('給食費')).matches,[{id:1,latest:'2026-06-27'}]);
  assert.deepEqual(follow(track,info,day,()=>session('給食費','06月26日')).matches,[]);
  assert.deepEqual(follow(track,info,day,()=>session('除雪')).matches,[]);
  assert.equal(follow({...track,key:'childrens-cafeteria'},info,day,()=>session('こども食堂')).matches.length,1);
  assert.equal(follow(track,info,day,()=>session('給食費','不明')).warnings.length,1);
  assert.equal(follow(track,info,day,()=>({})).warnings.length,1);
});
test('review date counts independently, optional through-date handles late arrivals',()=>{
  let loads=0;
  const load=()=>{loads++;return session('給食費');};
  const after={...track,checked:day};
  assert.equal(follow(after,info,'2027-03-31',load).reviewDue,false);
  assert.equal(follow(after,info,'2027-04-01',load).reviewDue,true);
  assert.equal(loads,0);
  assert.equal(follow({...after,minutesThrough:track.checked},info,day,load).matches.length,1);
  assert.equal(loads,1);
});
test('summary prioritizes actionable notifications without publishing excerpts',()=>{
  const load=p=>({
    'municipalities.json':[city], 'demo/minutes/index.json':[item],
    'policy-tracks.json':[track], 'demo/minutes/1.json':session('給食費の原文は非表示')
  })[p];
  const result=audit({today:day,load,list:files});
  const {body,warnings}=summary(result);
  assert.equal(result.counts.old,1);
  assert.equal(warnings.length,1);
  assert.match(body,/demo\/minutes\/1/);
  assert.doesNotMatch(body,/原文は非表示/);
});
