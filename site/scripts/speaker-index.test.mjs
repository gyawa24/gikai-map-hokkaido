import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import fs from "node:fs";
import {findSpeeches} from "../src/lib/findSpeeches.mjs";
import {speakerSource,validSourceUrl} from "../src/lib/speakerConfig.mjs";
import {speakerDays} from "./speaker-index.mjs";

const read = path => JSON.parse(fs.readFileSync(new URL("../"+path,import.meta.url),"utf8"));
const data = path => read("data/"+path+".json");
const summaries = data("_speaker-days");
const scopes = data("_speaker-scopes");
const indexFor = city => read("public/generated/speaker-index/"+city+".json");
const towns = data("municipalities").filter(speakerSource);

test("掲載不可・未確認の接続先に話者データを公開しない",()=>{
  assert.deepEqual(Object.keys(summaries).sort(), ["ebetsu","iwamizawa"]);
  for (const m of towns) {
    for (const patch of [{active:false}, {minutes_status:"unavailable"}, {minutes_access:"restricted"}, {system:"unknown"}]) {
      assert.equal(speakerSource({...m,...patch}),null);
      assert.deepEqual(speakerDays({...m,...patch}, {}, new Map()),[]);
    }
    assert.equal(validSourceUrl(m.slug,"https://example.org/",1,"2026-01-01"),false);
  }
});

test("発言位置・出典・会議名・日付が公式文書と台帳に一致し、公開する索引には全文を含めない", t=>{
  for (const city of towns) {
    const slug=city.slug;
    const {days}=indexFor(slug);
    assert.deepEqual(scopes[slug],days.map(d=>d.id+"/"+d.schedule));
    if(slug==="iwamizawa") assert.ok(!scopes[slug].includes("799/7"));
    const list=data(slug+"/minutes/index");
    const parsed=list.flatMap(entry=>speakerDays(city,data(slug+"/minutes/"+entry.council_id),new Map()));
    assert.equal(days.length,parsed.length);
    assert.equal(new Set(days.map(d=>d.url)).size,days.length);
    assert.deepEqual(days.map(({turns,id,meeting,schedule,date,url})=>({id,meeting,schedule,date,url,count:turns.length})),summaries[slug]);
    let count=0;
    for (const day of days) {
      const key=slug+"/"+day.id+"/"+day.schedule;
      const source=data(slug+"/minutes/"+day.id);
      const doc=source.schedules.find(d=>d.schedule_id===day.schedule).minutes[0];
      assert.deepEqual(day,parsed.find(d=>d.id===day.id && d.schedule===day.schedule),key);
      assert.equal(day.digest,createHash("sha256").update(doc.text).digest("hex"),key);
      assert.equal(source.name,day.meeting,key);
      assert.ok(validSourceUrl(slug,day.url,day.id,day.date),key);
      const entry=list.find(e=>e.council_id===day.id);
      assert.ok(day.date>=entry.start_date && day.date<=entry.end_date,key);
      let previous=0;
      for (const turn of day.turns) {
        assert.deepEqual(Object.keys(turn).sort(),["end","start","title"]);
        const {title,start,end}=turn;
        assert.ok(doc.text.slice(previous,start).includes(title),key+" "+title);
        assert.ok(start<end && end<=doc.text.length,key);
        assert.doesNotMatch(doc.text.slice(start,end),/\uFFFD/u,key);
        previous=end;
        count++;
      }
    }
    t.diagnostic(slug+" "+days.length+"日程 "+count+"発言");
  }
  assert.equal(summaries.ebetsu.find(d=>d.id===20242001).date,"2024-01-26");
});

test("同じ発言者と発言内の語を照合し、日程と本文がずれたら他の人の発言を返さない", async t=>{
  const fetched=[];
  let corrupt=false;
  t.mock.method(globalThis,"fetch",async url=>{
    fetched.push(url);
    if (url.startsWith("/generated/")) return Response.json(read("public"+url));
    const path=url.slice("https://example.invalid/".length);
    const session=read("data/"+path);
    if(corrupt)for (const d of session.schedules)d.minutes[0].text="語句の追加"+d.minutes[0].text;
    return Response.json(session);
  });
  for(const {slug:city} of towns) {
    const {days}=indexFor(city);
    const day=days.find(d=>d.turns.length>=3);
    const turn=day.turns[0];
    const raw=data(city+"/minutes/"+day.id).schedules.find(sc=>sc.schedule_id===day.schedule).minutes[0].text;
    const text=raw.slice(turn.start,turn.end);
    const phrase=text.trim().split(/\s/u)[0].slice(0,8);
    const params={city,rawBase:"https://example.invalid",q:phrase,speaker:turn.title,
      meeting:String(day.id),schedule:String(day.schedule),op:"and"};
    const run=(change={})=>findSpeeches({...params,...change},new AbortController().signal);
    const results=await run();
    assert.equal(results.failed,0);
    const hit=results.rows.find(r=>r.start===turn.start);
    assert.ok(hit && hit.title===turn.title && hit.url===day.url && hit.date===day.date);
    assert.ok(text.includes(hit.excerpt.replace(/^…|…$/gu,"")));
    assert.deepEqual((await run({q:phrase+" 存在しない語句ABCD"})).rows,[]);
    assert.ok((await run({q:phrase+" 存在しない語句ABCD",op:"or"})).rows.length);
    assert.ok((await run({q:""})).rows.length);
    assert.ok((await run({speaker:""})).rows.length);
    assert.deepEqual((await run({speaker:"該当なしZZZZ"})).rows,[]);
    corrupt=true;
    assert.deepEqual(await run(),{rows:[],failed:1});
    corrupt=false;
    const all=await run({speaker:"",meeting:"",schedule:"",q:"教育"});
    assert.equal(all.failed,0);
    assert.ok(all.rows.length);
    assert.ok(all.rows.every((row,i)=> !i || row.date<=all.rows[i-1].date));
  }
  assert.ok(fetched.every(url=>!url.includes("?")&&!url.includes("教育")));
});
