import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildLinks, syncLinks } from "./link-minutes.mjs";

const city = "example";
const municipality = {slug:city, active:true, system:"dnp"};
const project = {id:"water", name:"水道事業費", keywords:["水道事業", "水"]};
const budget = {city, year:2026, projects:[project]};
const entry = {council_id:77, year:"2026", file:"77.json", name:"第1回定例会",
  start_date:"2026-03-05", end_date:"2026-03-05", schedule_count:1};
const question = (minute_id, text = "水道事業について") =>
  ({minute_id, title:"山田議員", minute_type:"◆質問", text});
const answer = (minute_id, text = "水道事業の答弁") =>
  ({minute_id, title:"総務部長", minute_type:"◎答弁", text});
const day = minutes => ({schedule_id:8, name:"03月05日－01号", minutes});
const session = minutes => ({...entry, japanese_year:"令和8年", type_label:"定例会", schedules:[day(minutes)]});
const links = (minutes, row = project) => buildLinks({...budget, projects:[row]}, municipality,
  [entry], () => session(minutes)).links[row.id];

test("発言ページと同じページ割り・原IDで発言に直行し、本文を再配布しない", () => {
  const rows = links([question(30, "基".repeat(22200)), answer(44, "水道事業" + "答".repeat(2000))]);
  assert.deepEqual(rows, {query:"水道事業", items:[
    {title:entry.name, speaker:"総務部長", role:"答弁", date:entry.start_date, href:"/example/minutes/77/records/2#minute-8-44"},
  ]});
});

test("語句が一方の発言にしかなければ、他方へは結び付けない", () => {
  assert.deepEqual(links([question(1), answer(4, "そのとおりです")]).items.map(t => t.role), ["質問"]);
  assert.deepEqual(links([question(1, "水の配布"), answer(2, "水以外")]), {query:"水道事業", items:[]});
});

test("会議冒頭・委員長報告・議長・議案説明・討論を除外", () => {
  const rows = links([answer(1), {...question(2), title:"予算特別委員長"}, {...question(3), minute_type:"○議長"},
    question(4, "他の件"), answer(5, "ただいま上程の水道事業"), question(6, "水道事業に反対の立場から討論")]);
  assert.deepEqual(rows.items, []);
});

test("答弁者の肩書や議員名だけの語句を拾わない", () => {
  const rows = links([question(1, "別の質問"), {...answer(3, "◎水道事業部長　別の答弁"), title:"水道事業部長"}]);
  assert.equal(rows.items.length, 0);
});

test("当初予算審議を含む暦年だけを処理し、日程をまたいだ回答の紐付けをしない", () => {
  const next = {...entry, schedule_count:2, end_date:"2026-03-12"};
  const prev = {...entry, year:"2025", council_id:76, file:"76.json"};
  const records = session([question(1), answer(2)]);
  records.schedules.push({...day([answer(1), question(2), question(3), question(4), answer(5), answer(6)]),
    name:"03月12日－02号", schedule_id:10});
  const output = buildLinks(budget, municipality, [prev, next], file => {
    assert.equal(file, "77.json");
    return records;
  });
  assert.deepEqual(output.links.water.items.map(t => t.href.split("#")[1]),
    ["minute-10-2", "minute-10-3", "minute-10-5", "minute-10-6"]);
});

test("全角・半角と英字大小を同一視し、役職と原表記はそのまま", () => {
  const row = {id:"ict", name:"小中学校ICT機器等整備事業費", keywords:["ICT機器"]};
  const items = links([question(1, "学校のＩＣＴ機器について"), answer(2, "学校のict機器について")], row).items;
  assert.deepEqual(items.map(t => t.speaker), ["山田議員", "総務部長"]);
});

test("固有名詞が同じ別事業や別の文だけにある用語は除く", () => {
  const school = {id:"building", name:"勇舞中学校校舎増築事業費", keywords:["勇舞中学校"]};
  assert.equal(links([question(1, "勇舞中学校前の信号。別の学校の増築について")], school).items.length, 0);
  assert.equal(links([question(1, "勇舞中学校を増築")], school).items.length, 1);
  assert.equal(links([question(1, "給食費を読みます。負担は他の件")], {id:"meal", name:"給食提供業務経費"}).items.length, 0);
});

test("データの利用区分と自治体、会議番号、開催日、台帳の不整合を拒否", () => {
  const load = () => session([question(1)]);
  for (const props of [{active:false}, {system:"other"}, {slug:"other"}, {minutes_access:"restricted"}, {minutes_status:"unavailable"}]) {
    assert.throws(() => buildLinks(budget, {...municipality,...props}, [entry], load));
  }
  for (const props of [{file:"../77.json"}, {name:"別会議"}, {schedule_count:2}, {end_date:"2026-03-10"}]) {
    assert.throws(() => buildLinks(budget, municipality, [{...entry,...props}], load));
  }
  assert.throws(() => buildLinks(budget, municipality, [entry, entry], load));
  assert.throws(() => buildLinks({...budget, projects:[project, project]}, municipality, [entry], load));
  assert.throws(() => links([question(1), answer(1)]));
  assert.throws(() => links([question(1)], {id:"a", name:"額"}));
  assert.throws(() => links([question(1)], {id:"__proto__", name:"水道事業"}));
});

test("新着反映、生成結果の照合、台帳記載ファイル欠損・破損時の旧データ維持", t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "budget-links-"));
  t.after(() => fs.rmSync(base, {recursive:true,force:true}));
  const dir = path.join(base,city,"budget-projects");
  const minutes = path.join(base,city,"minutes");
  const output = path.join(dir,"2026-minutes.json");
  fs.mkdirSync(dir, {recursive:true});
  fs.mkdirSync(minutes);
  const save = (folder, name, value) => fs.writeFileSync(path.join(folder,name), JSON.stringify(value));
  save(base,"municipalities.json",[municipality]);
  save(dir,"2026.json",budget);
  save(minutes,"index.json",[entry]);
  save(minutes,entry.file,session([question(1)]));
  const args = [city,"2026"];
  syncLinks(args,base);
  const first = fs.readFileSync(output,"utf8");
  syncLinks([...args,"--check"],base);
  save(minutes,entry.file,session([question(1),answer(2)]));
  assert.throws(() => syncLinks([...args,"--check"],base));
  assert.equal(fs.readFileSync(output,"utf8"), first);
  syncLinks(args,base);
  const updated = fs.readFileSync(output,"utf8");
  assert.equal(JSON.parse(updated).links.water.items.length,2);
  fs.unlinkSync(path.join(minutes,entry.file));
  assert.throws(() => syncLinks(args,base), {code:"ENOENT"});
  assert.equal(fs.readFileSync(output,"utf8"),updated);
  save(minutes,entry.file,session([question(3),answer(3)]));
  assert.throws(() => syncLinks(args,base));
  assert.equal(fs.readFileSync(output,"utf8"),updated);
});

test("日次収集と同様に全角数字と和暦を受け、別年や本文欠落を拒否", () => {
  const read = name => {
    const record = session([question(1)]);
    record.schedules[0].name = name;
    return buildLinks(budget, municipality, [entry], () => record);
  };
  for (const name of ["２０２６年３月５日", "令和 ８年 ３月 ５日", "2026-03-05"]) {
    assert.equal(read(name).links.water.items[0].date, "2026-03-05");
  }
  assert.throws(() => read("令和７年３月５日"));
  assert.throws(() => read("2027-03-05"));
  assert.throws(() => read("02月30日"));
  assert.throws(() => links([]));
});

test("下水道を水道の議事録に含めず、双方への言及がある場合は結び付ける", () => {
  const row = {id:"water", name:"水道事業繰出金"};
  assert.equal(links([question(1, "下水道事業繰出金")], row).items.length, 0);
  assert.equal(links([question(1, "下水道事業繰出金及び水道事業繰出金")], row).items.length, 1);
});
