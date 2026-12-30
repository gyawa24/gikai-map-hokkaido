import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ebetsuSpeakers } from "./ebetsu-speakers.mjs";

const read = file => JSON.parse(readFileSync(new URL("../data/ebetsu/minutes/" + file, import.meta.url), "utf8"));
const intro = "江別市議会会議録\r\n1 出席議員\r\n議員\r\n甲 乙 君\r\n2 欠席議員\r\n丙 丁 君\r\n6 議事次第\r\n◎ 開議宣告\r\n";

test("江別市は出席者だけを名簿照合し、曖昧な見出しや休憩の先を前の話者に結び付けない", () => {
  const raw = intro + [
    "議長（壱弐君）", "御異議ありませんか。", "（「異議なし」の声あり）", "決しました。",
    "甲乙君", "𠮷野について。", "", "　続きを質問します。",
    "丙丁君", "欠席者と同じ名前。", "市長（参肆君） 答えます。",
    "午前１０時１５分 休憩", "休憩後の記載。", "副議長（伍陸君）", "再開します。",
    "◎ 日程第２", "議事日程", "甲乙君", "次の発言。", "未知の職（氏名君）", "保留。",
    "議長（壱弐君）", "閉会します。", "午後 ２時０３分 閉会", "甲乙君", "署名欄。"
  ].join("\r\n");
  const rows = ebetsuSpeakers(raw);
  assert.deepEqual(rows.map(r => [r.title, r.chair, r.text]), [
    ["議長（壱弐君）", true, "御異議ありませんか。"],
    ["議長（壱弐君）", true, "決しました。"],
    ["甲乙君", false, "𠮷野について。\r\n\r\n　続きを質問します。"],
    ["市長（参肆君）", false, "答えます。"],
    ["副議長（伍陸君）", true, "再開します。"],
    ["甲乙君", false, "次の発言。"],
    ["議長（壱弐君）", true, "閉会します。"],
  ]);
  for (const r of rows) assert.equal(raw.slice(r.start,r.end), r.text);
  assert.deepEqual(ebetsuSpeakers(raw.replace("江別市議会", "別の市議会")), []);
  assert.deepEqual(ebetsuSpeakers(raw.replace("◎ 開議宣告", "")), []);
  assert.deepEqual(ebetsuSpeakers(intro + "甲乙君\n問い。\nこのページに関するお問い合わせ先\n案内。").map(r => r.text), ["問い。"]);
});

test("江別市の各日程で発言者見出しを全件照合し、本文に他の話者、議場の声、案内を含めない", t => {
  let days = 0, headers = 0, fragments = 0, statements = 0, inline = 0;
  for (const {file} of read("index.json")) {
    for (const {schedule_id, minutes} of read(file).schedules) {
      const id = file + "/" + schedule_id;
      assert.equal(minutes.length, 1, id);
      const {text, source_url} = minutes[0];
      assert.equal(new URL(source_url).origin, "https://www.city.ebetsu.hokkaido.jp", id);
      const start = text.indexOf("議事次第");
      const footer = text.indexOf("このページに関するお問い合わせ先");
      // 追加分では議会録以外のウェブ案内を保存せず、散会・閉会の時刻で終える。
      if (footer < 0) assert.match(text, /午[前後]\s*[０-９0-9]+時[０-９0-9]+分\s*(?:閉会|散会)$/u, id);
      const end = footer < 0 ? text.length : footer;
      assert.ok(start > 0 && end > start, id);
      const rows = ebetsuSpeakers(text);
      assert.ok(rows.length, id);
      const headings = new Set();
      let previous = start;
      for (const row of rows) {
        assert.ok(row.start >= previous && row.end > row.start && row.end <= end, id);
        previous = row.end;
        assert.equal(text.slice(row.start, row.end), row.text, id);
        assert.equal(row.chair, /^(副)?議長（/u.test(row.title), id);
        assert.doesNotMatch(row.text, /^(?:◎|─|（.*）$|午[前後].*時.*分\s*(?:休憩|再開|閉会|散)|.*君）|.{1,20}君$)/mu, id);
        const position = text.lastIndexOf(row.title, row.start);
        assert.ok(position > start, id);
        if (!row.chair) {
          assert.equal(text.slice(position + row.title.length, row.start).replace(/[\s\u200b]/gu,""), "", id);
          statements++;
        }
        headings.add(position);
      }

      // 役職や出席者を推定せず、原稿の「君」「君）」で終わる全見出しを独立に数える。
      const expected = [];
      for (const m of text.matchAll(/[^\r\n]+/gu)) {
        if (m.index < start || m.index >= end) continue;
        const line = m[0].replace(/^[\s\u200b]+|[\s\u200b]+$/gu, "");
        if (!line) continue;
        const at = m.index + m[0].indexOf(line);
        const tag = line.match(/^[^（]+（[^（）]+君）|^.{1,20}君$/u);
        if (tag) {
          expected.push(at);
          const row = rows.find(r => r.start >= at + tag[0].length);
          assert.equal(row?.title, tag[0], id);
          if (tag[0].length < line.length) {
            inline++;
            assert.ok(row.text.startsWith(line.slice(tag[0].length).trim()), id);
          }
        } else if (!/^(?:◎|─|（.*）$|午[前後].*時.*分)/u.test(line)) {
          assert.ok(rows.some(r => r.start <= at && r.end >= at + line.length), id + " 原文の欠落 " + at);
        }
      }
      assert.deepEqual([...headings], expected, id);
      headers += expected.length;
      fragments += rows.length;
      days++;
    }
  }
  assert.ok(days >= 31 && headers >= 1759 && statements >= 1024 && inline >= 2);
  t.diagnostic(`江別市 ${days}日程、見出し${headers}件、原文の連続部分${fragments}件、進行役以外${statements}件、本文と同じ行の見出し${inline}件`);
});
