import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recordPages } from "../src/lib/recordPages.mjs";
import { CHUNK_SIZE, PAGE_SIZE, topicPage } from "../src/lib/topicPagination.mjs";
import { validateSearchQueryLimits } from "../src/lib/searchQueryLimits.mjs";
import { speakerSource } from "../src/lib/speakerConfig.mjs";
import { topicTerms } from "../src/lib/topicTerms.mjs";
import { addMeeting, excerpt } from "./city-topics.mjs";

const site = fileURLToPath(new URL("../", import.meta.url));
const data = join(site, "data");
const assets = join(site, "public/generated/city-topics");
const read = (...parts) => JSON.parse(readFileSync(join(...parts), "utf8"));

test("掲載対象は発言本文のみで、同じ発言の同じ語は1回だけ数える", () => {
  const buckets = new Map();
  const items = ["○議長","◆質問","◎答弁","名簿"].map((minute_type, i) => ({
    minute_type, title:"学校給食", text:"環境の説明。公共交通の質問と公共交通の答弁。", minute_id:i+1
  }));
  addMeeting(buckets, {council_id:1, name:"テスト会議", year:"2026"}, [
    {schedule:{name:"03月10日－01号",schedule_id:1},items}
  ]);
  assert.equal(buckets.has("学校給食"),false);
  assert.deepEqual(buckets.get("公共交通").map(r => r.minute), [2,3]);
  const text = "😀".repeat(55) + "除雪" + "𠮷".repeat(100);
  const result = excerpt(text,text.indexOf("除雪"),2);
  assert.ok(result.includes("除雪") && result.isWellFormed());
  for (const invalid of ["0","00","01","-1","","1.0","1e2","%","../../","a",["1"],"999999999999"]) {
    assert.equal(topicPage(invalid, 20),null);
  }
});

test("話題の識別子・表記は一意で、引用の強調に使える文字だけを使う", () => {
  const ids = new Set(), all = new Set();
  for (const {group, key, term, forms} of topicTerms) {
    assert.ok(group && !ids.has(key));
    ids.add(key);
    assert.equal(forms[0], term);
    assert.equal(validateSearchQueryLimits(forms.join(" ")).ok, true, term);
    for (const form of forms) {
      assert.match(form, /^[\p{L}\p{N}ー・、]+$/u);
      assert.ok(!all.has(form), form);
      all.add(form);
    }
  }
});

test("表記が違っても最初の原文を1回引用し、重なる別の話題を取りこぼさない", () => {
  const buckets = new Map();
  const text = "こども食堂の質問です。" + "中略。".repeat(50) +
    "子供食堂と子ども食堂、学校給食費、移住・定住、生成AI、除排雪。";
  addMeeting(buckets, {council_id:2, name:"会議", year:"2026"}, [{
    schedule:{name:"03月10日－01号", schedule_id:1},
    items:[{minute_type:"◆質問", title:"議員", text, minute_id:5}]
  }]);
  assert.deepEqual([...buckets.keys()].sort(),
    ["子ども食堂","学校給食","給食費","移住定住","生成ＡＩ","除排雪"].sort());
  assert.equal(buckets.get("子ども食堂").length, 1);
  assert.match(buckets.get("子ども食堂")[0].quote, /^こども食堂/u);
  assert.ok(!buckets.get("子ども食堂")[0].quote.includes("子供食堂"));
  assert.ok(!buckets.has("除雪"));
});

test("自治体・キーワード別の全発言とページ境界が公開原文に一致する", t => {
  const catalog = read(data, "_city-topics.json");
  const days = read(data, "_speaker-days.json");
  const {cities} = read(data, "_city-capabilities.json");
  const municipalities = new Map(read(data, "municipalities.json").map(m => [m.slug, m]));
  const names = Object.keys(catalog).sort();
  assert.ok(names.length > 0);
  const entries = dir => readdirSync(dir).filter(name => name !== ".DS_Store").sort();
  assert.deepEqual(entries(assets), names);
  let topics = 0, records = 0;
  for (const city of names) {
    const m = municipalities.get(city);
    const external = speakerSource(m);
    assert.ok(m?.active && (m.system === "dnp" || external) && m.minutes_access !== "restricted", city);
    const offsets = external ? read(data, "../public/generated/speaker-index", city + ".json").days : [];
    assert.equal(cities[city].paths.minutes, "minutes/index.json");
    const dir = join(data, city, "minutes");
    const sessions = new Map(read(dir, "index.json").map(e => [e.council_id, e.file]));
    const files = new Set(), terms = new Set(), pending = new Map();
    for (const {key, term, count, meetings} of catalog[city]) {
      const definition = topicTerms.find(t => t.key === key);
      assert.equal(definition?.term, term);
      const forms = definition.forms;
      assert.match(key, /^[a-z0-9-]+$/);
      assert.ok(term.trim() && !terms.has(term));
      terms.add(term);
      assert.ok(Number.isSafeInteger(count) && count >= 3);
      const total = Math.ceil(count / PAGE_SIZE);
      assert.deepEqual(topicPage(undefined, count), topicPage("1", count));
      for (let offset = 0; offset < count; offset += PAGE_SIZE) {
        const page = 1 + offset / PAGE_SIZE;
        const length = Math.min(PAGE_SIZE, count - offset);
        const chunk = Math.floor(offset / CHUNK_SIZE);
        const start = offset % CHUNK_SIZE;
        assert.deepEqual(topicPage(String(page), count), {page, total, chunk, start, length});
        assert.ok(start + length <= CHUNK_SIZE);
      }
      assert.equal(topicPage(String(total + 1), count), null);
      const seen = new Set(), ids = new Set(), days = new Set();
      let previous = "";
      for (let chunk = 0; chunk < Math.ceil(count / CHUNK_SIZE); chunk++) {
        const file = key + "-" + chunk + ".json";
        assert.ok(!files.has(file));
        files.add(file);
        const {rows, ...meta} = read(assets, city, file);
        assert.deepEqual(meta, {city, key, chunk, count});
        assert.equal(rows.length, Math.min(CHUNK_SIZE, count - chunk * CHUNK_SIZE));
        for (const row of rows) {
          const {id, schedule, minute} = row;
          assert.equal(sessions.get(id), id + ".json");
          const anchor = [id, schedule, minute].join("/");
          assert.ok(!seen.has(anchor), city + "/" + key + "/" + anchor);
          assert.ok(!previous || previous >= row.date);
          previous = row.date;
          days.add(row.date);
          seen.add(anchor);
          ids.add(id);
          if (!pending.has(id)) pending.set(id, []);
          pending.get(id).push({row, term, forms});
        }
      }
      assert.equal(seen.size, count);
      assert.equal(ids.size, meetings);
      assert.ok(days.size >= 2);
      topics++;
      records += seen.size;
    }
    assert.deepEqual(entries(join(assets, city)), [...files].sort());
    for (const [id, refs] of pending) {
      const session = read(dir, sessions.get(id));
      assert.equal(session.council_id, id);
      const pages = recordPages(session);
      for (const {row, term, forms} of refs) {
        const label = [city, id, row.part, row.schedule, row.minute, term].join("/");
        if (external) {
          const d = days[city].find(d => d.id === id && d.schedule === row.schedule);
          assert.ok(d && row.kind === "発言" && d.date === row.date && d.meeting === session.name, label);
          const speaker = offsets.find(day => day.id === id && day.schedule === row.schedule)
            ?.turns.find(turn => turn.start === row.minute);
          assert.ok(speaker && speaker.title === row.speaker && row.meeting === session.name, label);
          const raw = session.schedules.find(sc => sc.schedule_id === row.schedule).minutes[0].text;
          const text = raw.slice(speaker.start,speaker.end);
          const quote = row.quote.replace(/^…|…$/gu, "");
          assert.ok(forms.some(form => quote.includes(form)) && text.includes(quote), label);
          continue;
        }
        const page = pages[row.part - 1];
        assert.ok(page && Number.isSafeInteger(row.part), label);
        assert.equal(page.schedule.schedule_id, row.schedule, label);
        assert.equal(session.name, row.meeting, label);
        const day = page.schedule.name.normalize("NFKC").match(/(\d{1,2})月(\d{1,2})日/u);
        assert.ok(day, label);
        assert.equal(row.date, [session.year, day[1].padStart(2, "0"), day[2].padStart(2, "0")].join("-"), label);
        const item = page.items.find(m => m.minute_id === row.minute);
        assert.ok(item, label);
        assert.equal(item.title, row.speaker, label);
        assert.ok(["◆質問", "◎答弁"].includes(item.minute_type), label);
        assert.equal(item.minute_type.slice(1), row.kind, label);
        const quote = row.quote.replace(/^…|…$/gu, "");
        assert.ok(forms.some(form => quote.includes(form)) && item.text.includes(quote), label);
        const first = Math.min(...forms.map(form => item.text.indexOf(form)).filter(n => n >= 0));
        assert.ok(first >= item.text.indexOf(quote) && first < item.text.indexOf(quote) + quote.length, label);
      }
    }
  }
  assert.ok(records > 0);
  t.diagnostic(names.length + "議会、" + topics + "テーマ、延べ" + records + "発言");
});
