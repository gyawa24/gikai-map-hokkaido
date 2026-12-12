import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { recordPages, matchingRecords } from "../src/lib/recordPages.mjs";
import { isMinutesSession } from "../src/lib/minutesSessionValidation.ts";

const data = file => JSON.parse(fs.readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));

test("日程全文で別の発言に分散した検索語を、1人の発言とみなさない", () => {
  const pages = recordPages(data("chitose/minutes/545.json"));
  assert.equal(matchingRecords(pages, 6, ["分科", "調整"], false).length, 0);
  const [hit] = matchingRecords(pages, 6, ["分科会"], false);
  assert.equal(hit.item.minute_id, 122);
  assert.equal(hit.item.title, "石田保健福祉部長");
  assert.ok(matchingRecords(pages, 6, ["分科会", "調整"], true).length > 1);
});

test("同じ日の質問者・答弁者の原文を個別の位置に対応させる", () => {
  const session = data("chitose/minutes/578.json");
  const pages = recordPages(session);
  const hits = matchingRecords(pages, 4, ["多文化共生"], false);
  assert.deepEqual(hits.map(r => r.item.minute_id), [8, 11, 14]);
  assert.equal(hits[0].item.title, "１６番山口議員");
  assert.equal(hits[1].item.title, "横田市長");
  for (const {part, item} of hits) {
    assert.ok(pages[part - 1].items.includes(item));
    assert.equal(pages[part - 1].schedule.schedule_id, 4);
    assert.ok(item.text.includes("多文化共生"));
  }
});

test("掲載可能な原文の発言順・日程・氏名とページ数を全件照合する", t => {
  const catalog = data("_record-pages.json");
  const municipalities = data("municipalities.json");
  const caps = data("_city-capabilities.json").cities;
  let meetings = 0, total = 0, records = 0;
  for (const m of municipalities) {
    const slug = m.slug;
    if (m.system !== "dnp" || m.minutes_access === "restricted" || !m.active || !caps[slug]?.paths.minutes) {
      assert.ok(!Object.keys(catalog).some(k => k.startsWith(slug + "/")));
      continue;
    }
    for (const row of data(slug + "/minutes/index.json")) {
      const session = data(slug + "/minutes/" + row.file);
      const key = slug + "/" + row.council_id;
      assert.ok(isMinutesSession(session, row.council_id), key);
      assert.equal(session.name, row.name, key);
      assert.equal(String(session.year), String(row.year), key);
      const pages = recordPages(session);
      if (!pages.length) {
        assert.equal(catalog[key], undefined);
        continue;
      }
      assert.equal(pages.length, catalog[key].count);
      const original = session.schedules.flatMap(day => day.minutes.filter(m =>
        ["◆質問","◎答弁","○議長"].includes(m.minute_type) && m.title.trim() && m.text.trim()));
      let pos = 0;
      for (const {items, schedule} of pages) {
        const set = new Set(schedule.minutes);
        for (const row of items) {
          assert.ok(set.has(row));
          assert.equal(row, original[pos++]);
        }
      }
      assert.equal(pos, original.length);
      records += pos;
      meetings++;
      total += pages.length;
    }
  }
  assert.equal(meetings, Object.keys(catalog).length);
  t.diagnostic(`${meetings}会議、${total}ページ、${records}発言。`);
});
