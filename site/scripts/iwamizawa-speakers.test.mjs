import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { iwamizawaSpeakers } from "./iwamizawa-speakers.mjs";

test("議場からの声・署名・役割の異なる同名の話者を混ぜず、文字位置を保つ", () => {
  const text = [
    "目次　𠮷",
    "　　○委員長 ………… ３",
    "○副議長（田中一郎君）　御異議ありませんか。",
    "　（「異議なし」と呼ぶ者あり）",
    "　誰の発言か分からない行。",
    "◆議員（田中一郎君）　〔登壇〕　公共交通について。",
    "　（１）𠮷田地区のバス路線について。",
    "　　〔議場閉鎖〕",
    "◎市長（鈴木二郎君）［登壇］　お答えします。",
    "　未知の役職（中野五郎君）　別の発言です。",
    "　別の発言の続きです。",
    "◎委員長（木村三郎君）　会議を開きます。",
    "　　　──────────",
    "　　　散　会　　午後５時",
    "　地方自治法第１２３条第２項の規定により、ここに署名する。",
  ].join("\r\n");
  const rows = iwamizawaSpeakers(text);
  assert.deepEqual(rows.map(r => [r.title, r.chair, r.text]), [
    ["○副議長（田中一郎君）", true, "御異議ありませんか。"],
    ["◆議員（田中一郎君）", false, "公共交通について。\r\n　（１）𠮷田地区のバス路線について。"],
    ["◎市長（鈴木二郎君）", false, "お答えします。"],
    ["◎委員長（木村三郎君）", true, "会議を開きます。"],
  ]);
  for (const r of rows) assert.equal(text.slice(r.start, r.end), r.text);
});

test("本文中の取消箇所の伏字を維持し、改行後の罫線・閉会時刻は除く", () => {
  const text = "◆議員（田中一郎君）　この箇所、─────という文言。\n　　　──────────\n　閉　会　午後５時";
  const [row] = iwamizawaSpeakers(text);
  assert.equal(row.text, "この箇所、─────という文言。");
  assert.equal(text.slice(row.start, row.end), row.text);
});

test("役職だけの名簿・不完全な見出し・登壇の注記だけの行を発言として扱わない", () => {
  assert.deepEqual(iwamizawaSpeakers("議員（田中一郎君）\n　○議長（佐藤二郎君）　目次"), []);
  assert.deepEqual(iwamizawaSpeakers("◆議員（田中一郎君）　〔登壇〕\n　（何事か発言する者あり）"), []);
  const [r] = iwamizawaSpeakers("◆議員（田中一郎君）　質問します。\n◆議員（氏名欠落\n　回答します。");
  assert.equal(r.text, "質問します。");
});

const read = file => JSON.parse(readFileSync(new URL("../data/iwamizawa/minutes/" + file, import.meta.url), "utf8"));

test("岩見沢市の全日程で見出しを順番に照合し、発言の間には議場注記か時刻だけが残る", t => {
  const index = read("index.json");
  let documents = 0, days = 0, count = 0, chairs = 0;
  for (const {file} of index) {
    for (const schedule of read(file).schedules) {
      assert.equal(schedule.minutes.length, 1);
      documents++;
      const raw = schedule.minutes[0].text;
      const label = file + "/" + schedule.name;
      const rows = iwamizawaSpeakers(raw);
      if (/目次|付録/u.test(schedule.name)) {
        assert.deepEqual(rows, [], label);
        continue;
      }
      days++;
      assert.match(raw, /岩見沢市議会会議録/u, label);
      const headings = [...raw.matchAll(/^[○◎◆][^\n\r]*?君）/gmu)];
      assert.ok(headings.length > 0, label);
      assert.equal(rows.length, headings.length, label);
      for (const [i, row] of rows.entries()) {
        const h = headings[i];
        const prefix = raw.slice(h.index + h[0].length, row.start);
        assert.equal(row.title, h[0], label);
        assert.match(prefix, /^　?(?:〔登壇〕|［登壇］)?　?$/u, label);
        assert.equal(row.chair, /^(?:○議長|○副議長|◎委員長)（/u.test(row.title), label);
        assert.ok(row.start < row.end && row.start > h.index, label);
        assert.equal(raw.slice(row.start, row.end), row.text, label);
        // 取消発言の原文に含まれる「、─────という」は伏字のまま残す。行を区切る罫線は混ぜない。
        assert.doesNotMatch(row.text, /[〔［]|(?:^|\s)─{2}|─{2}(?:\s|$)|（[^）\n]*(?:者|声)あり）|ここに署名する|^[　 ]*[○◎◆]/mu, label);
        const gap = raw.slice(row.end, headings[i+1]?.index).trim();
        if (i+1 === rows.length) {
          assert.match(gap, /^─+\s*(?:閉|散)　会/u, label);
        } else if (gap) {
          for (const line of gap.split(/\r?\n/u)) {
            assert.match(line.trim(), /^(?:─+|〔[^〕]+〕|（[^）]+(?:者|声)あり）|(?:休　憩|再　開|開　議)　+午[前後][０-９]+時[０-９]+分)$/u, label);
          }
        }
        count++;
        if (row.chair) chairs++;
      }
    }
  }
  assert.ok(days > 0 && count > chairs);
  t.diagnostic(index.length + "会議、" + documents + "資料、" + days + "日程、" + count + "発言（進行" + chairs + "件）");
});
