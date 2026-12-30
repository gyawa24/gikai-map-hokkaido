import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { matchesNotice, noticeAnchor, noticeItems } from "../src/lib/noticeSearch.mjs";

const file = new URL("../data/chitose/question-notices.json", import.meta.url);
const { sessions } = JSON.parse(readFileSync(file, "utf8"));
const { rows } = sessions.find(session => session.meeting === "令和8年第4回定例会");
const search = (q, op) => rows.filter(row => matchesNotice(row, q, op)).map(row => row.page);

test("議員・項目・表記揺れを同一の通告内で照合し、原文は維持する", () => {
  assert.deepEqual(search("小川陽平　多文化共生"), [15]);
  assert.deepEqual(search("佐々木 除雪"), [14]);
  assert.deepEqual(search("小川 除雪"), []);
  assert.deepEqual(search("hpv"), [9]);
  assert.equal(rows[8].items[2].details[0], "ＨＰＶワクチン");
  assert.deepEqual(search("灯油 町内会", "or"), [1, 2, 3, 6, 15]);
  assert.equal(search("").length, 15);
});

test("一覧・議員・話題のアンカーを共有し、姓だけや別人の通告を議員に紐付けない", () => {
  const all = sessions.flatMap(s => s.rows);
  assert.equal(new Set(all.map(noticeAnchor)).size, all.length);
  assert.equal(noticeAnchor(rows[14]), "notice-2026-12-11-3");
  assert.equal(noticeItems(rows[14], "小川　陽平").length, 2);
  assert.deepEqual(noticeItems(rows[14], "小川"), []);
  assert.deepEqual(noticeItems(rows[14], "小川太郎"), []);
  assert.deepEqual(noticeItems(rows[14], undefined, ["庁内連携"]), [rows[14].items[1]]);
  assert.deepEqual(noticeItems(rows[14], undefined, ["陽平"]), []);
  assert.deepEqual(noticeItems(rows[14], undefined, []), []);
});
