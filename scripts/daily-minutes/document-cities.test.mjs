import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { applyDocuments } from "./document-cities.mjs";

const json = value => JSON.stringify(value, null, 2);
const sha = data => createHash("sha256").update(data).digest("hex");
const put = (path, value) => {
  fs.mkdirSync(dirname(path), {recursive:true});
  fs.writeFileSync(path, json(value));
};
const now = Date.parse("2027-01-01T00:04:00+09:00");
const read = path => JSON.parse(fs.readFileSync(path));

function setup(t) {
  const root = fs.mkdtempSync(join(import.meta.dirname, "fixture-"));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const cities = [
    {slug:"ebetsu", active:true, system:"html_inhouse", council_name:"江別市議会"},
    {slug:"iwamizawa", active:true, system:"gijiroku_com", council_name:"岩見沢市議会"},
  ];
  const paths = (...files) => join(root, ...files);
  for (const prefix of ["data","site/data"]) {
    put(paths(prefix,"municipalities.json"), cities);
    for (const {slug} of cities) put(paths(prefix,slug,"minutes/index.json"), []);
  }
  for (const {slug} of cities) put(paths("data",slug,"segments/_index.json"), []);
  put(paths("site/scripts/iwamizawa-sources.json"), {});
  const eb = {id:20262001, name:"令和8年第1回臨時会", days:[{
    date:"2026-09-02",name:"令和8年9月2日",url:"https://www.city.ebetsu.hokkaido.jp/site/gijiroku1/12.html",
    text:"令和8年第1回江別市議会臨時会会議録（第1号）令和8年9月2日\n1 出席議員\n甲 乙 君\n2 欠席議員\n"
       + "6 議事次第\n◎ 開会宣告\n議長（壱弐君）\n開会します。\n甲乙君\n" + "発言。".repeat(350)
       + "\n議長（壱弐君）\n閉会します。\n午後２時１５分 閉会",
  }]};
  const iw = {id:100, name:"令和8年第1回定例会", days:[{
    date:"2026-03-03",name:"03月03日-01号",
    url:"https://iwamizawa-gikai.gijiroku.com/voices/cgi/voiweb.exe?ACT=200&KTYP=0,1,2,3&KGTP=1&FYY=2026&TYY=2026&KGNO=100&FINO=12&UNID=K_R08030300011",
    text:"令和8年第1回定例会\n令和8年第1回定例会\n岩見沢市議会会議録\n令和8年3月3日　岩見沢市議会議場\n"
       + "〇議事日程\n○議長（壱弐君）　開会します。\n◆議員（甲乙君）　" + "発言。".repeat(350)
       + "\n○議長（壱弐君）　閉会します。\n──────\n閉　会　午後２時１５分\nここに署名する。\n署名議員\n署名議員",
  }]};
  const report = {
    date:"2026-12-31", checkedAt:"2026-12-31T23:59:00+09:00",
    rows:cities.map(({slug},i) => {
      const meetings = [i ? iw : eb];
      return {slug,meetings,status:"checked",index_sha256:sha("[]"),digest:sha(json(meetings))};
    }),
  };
  return {root,paths,report};
}

test("日本時間の年越し後も照合開始日の範囲で両市の本文・索引・発言・出典を追加する", async t => {
  const {root,paths,report} = setup(t);
  const result = await applyDocuments(root,report,now);
  assert.equal(result.added.length,2);
  for (const {slug,id,days} of result.added) {
    const file = slug + "/minutes/" + id + ".json";
    const baseline = fs.readFileSync(paths("data",file));
    assert.deepEqual(baseline, fs.readFileSync(paths("site/data",file)));
    const {schedules} = JSON.parse(baseline);
    assert.equal(schedules.length,days);
    const segs = read(paths("data",slug,"segments",id + ".json"));
    assert.equal(segs.length,1);
    const [{source, text, speaker_role}] = segs;
    assert.equal(speaker_role,"発言");
    assert.equal(schedules[0].minutes[0].text.slice(source.start,source.end),text);
    assert.equal(text,"発言。".repeat(350));
  }
  assert.equal(read(paths("site/scripts/iwamizawa-sources.json"))["100/2"].url,report.rows[1].meetings[0].days[0].url);
  await assert.rejects(applyDocuments(root, report, now),/会議索引/);
});

test("2市目の出典・日付・文字・ハッシュ不一致、重複パスで1市目も書き込まない", async t => {
  const {root,paths,report} = setup(t);
  for (const field of ["url","date","text","digest","path"]) {
    const copy = structuredClone(report);
    const row = copy.rows[1], day = row.meetings[0].days[0];
    if (field === "url") day.url += "&other=1";
    if (field === "date") day.date = "2027-01-01";
    if (field === "text") day.text = day.text.replace("発言。","��");
    row.digest = field === "digest" ? "" : sha(json(row.meetings));
    if (field === "path") put(paths("site/data/iwamizawa/minutes/100.json"),"保存済み");
    await assert.rejects(applyDocuments(root,copy,now));
    assert.equal(fs.existsSync(paths("data/ebetsu/minutes/20262001.json")),false);
    assert.deepEqual(read(paths("data/ebetsu/minutes/index.json")),[]);
  }
  assert.equal(read(paths("site/data/iwamizawa/minutes/100.json")),"保存済み");
  await assert.rejects(applyDocuments(root,report,now+3600000),/期限切れ/);
});

test("反映後に既存の会議録欠落を検出したら発言・本文・索引・出典を全て戻す", async t => {
  const {root,paths,report} = setup(t);
  const old = [{council_id:10,file:"10.json",name:"令和7年第1回定例会",sort_date:"2025-03-15"}];
  for (const prefix of ["data","site/data"]) put(paths(prefix,"iwamizawa/minutes/index.json"),old);
  report.rows[1].index_sha256 = sha(json(old));
  await assert.rejects(applyDocuments(root,report,now),/整合性/);
  for (const prefix of ["data","site/data"]) {
    assert.deepEqual(read(paths(prefix,"ebetsu/minutes/index.json")),[]);
    assert.deepEqual(read(paths(prefix,"iwamizawa/minutes/index.json")),old);
    assert.equal(fs.existsSync(paths(prefix,"ebetsu/minutes/20262001.json")),false);
    assert.equal(fs.existsSync(paths(prefix,"iwamizawa/minutes/100.json")),false);
  }
  assert.deepEqual(read(paths("site/scripts/iwamizawa-sources.json")),{});
  assert.deepEqual(read(paths("data/ebetsu/segments/_index.json")),[]);
  assert.equal(fs.existsSync(paths("data/ebetsu/segments/20262001.json")),false);
});

test("一市の通信失敗は保留し、照合できた市だけを反映する", async t => {
  const {root,paths,report} = setup(t);
  report.rows[1] = {slug:"iwamizawa",status:"unreachable"};
  const result = await applyDocuments(root,report,now);
  assert.deepEqual(result.held,["iwamizawa"]);
  assert.deepEqual(result.added,[{slug:"ebetsu",id:20262001,days:1}]);
  assert.deepEqual(read(paths("site/scripts/iwamizawa-sources.json")),{});
});

test("両市の通信失敗時は警告と報告だけ残し、検証違反時は異常終了する", t => {
  const {root,paths} = setup(t);
  const summary = paths("summary"), output = paths("output");
  for (const status of ["unreachable","held"]) {
    const rows = ["ebetsu","iwamizawa"].map(slug => ({slug,status}));
    const checkedAt = new Date().toISOString();
    const date = new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    put(paths("report.json"),{date,checkedAt,rows});
    const result = spawnSync(process.execPath,[join(import.meta.dirname,"document-cities.mjs"),"--input",root],{
      encoding:"utf8", env:{GITHUB_STEP_SUMMARY:summary,GITHUB_OUTPUT:output},
    });
    assert.equal(result.status,status === "unreachable" ? 0 : 1,result.stderr);
    if (status === "unreachable") assert.match(result.stderr,/::warning::/);
    assert.equal(fs.existsSync(output),false);
    assert.match(fs.readFileSync(summary,"utf8"),/江別市.*保留\n- 岩見沢市.*保留/u);
    fs.unlinkSync(summary);
  }
});
