import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {recordPages} from "../src/lib/recordPages.mjs";
import {motionLinks} from "./motion-links.mjs";

test("恵庭の提案説明と議案第14号の採決。意見案第14号とは区別",()=>{
  const s=JSON.parse(fs.readFileSync(new URL("../data/eniwa/minutes/272.json",import.meta.url)));
  const pages=recordPages(s);
  const pairs=motionLinks(pages);
  const item=pages[24].items.find(x=>x.minute_id===57);
  assert.ok(item.text.includes("学校給食費の公会計化"));
  assert.deepEqual(pairs.get(item),{number:14,result:"可決",part:26,minute:72});
  assert.ok(pages[25].items.some(x=>x.minute_id===72 && x.text.includes("議案第１４号は、原案のとおり可決")));
});
test("議案番号、会議日、発言種別、採決順を照合し、一括審議・同番号の重複・議員発言を除外",()=>{
  const proposal={minute_type:"◎答弁",text:"ただいま上程されました議案第２号 予算について説明いたします。"};
  const vote={minute_type:"○議長",text:"議案第２号は、否決されました。",minute_id:2};
  const schedule={};
  const links=(...items)=>motionLinks([{schedule,items}]);
  assert.equal(links(proposal,vote).get(proposal).result,"否決");
  for(const arr of [[vote,proposal],[proposal,proposal,vote],[proposal,{...vote,minute_type:"◆質問"}],[proposal,{...vote,text:"意見案第２号は、否決されました。"}],[{...proposal,text:proposal.text+"議案第３号"}, vote],[{...proposal,text:proposal.text+"一括"},vote]])assert.equal(links(...arr).size,0);
  assert.equal(motionLinks([{schedule,items:[proposal]},{schedule:{},items:[vote]}]).size,0);
});
