import fs from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { speakerSource } from "../src/lib/speakerConfig.mjs";
import { speakerDays } from "./speaker-index.mjs";
import { addMeeting, writeTopics } from "./city-topics.mjs";
import { recordPages } from "../src/lib/recordPages.mjs";

const data = fileURLToPath(new URL("../data/", import.meta.url));
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(data, ...parts), "utf8"));
const { cities } = read("_city-capabilities.json");
const catalog = {};
const topicIndex = {};
const publicDir = fileURLToPath(new URL("../public/generated/city-topics/", import.meta.url));
fs.rmSync(publicDir, {recursive:true, force:true});
const recordDir = path.join(publicDir, "..", "record-pages");
fs.rmSync(recordDir, {recursive:true, force:true});
const directory = {};
const speakers = path.join(publicDir, "..", "speaker-index");
fs.rmSync(speakers, {recursive:true, force:true});
fs.mkdirSync(speakers, {recursive:true});
let total = 0;
for (const m of read("municipalities.json")) {
  const {slug} = m;
  const source = speakerSource(m);
  if (!m.active || m.minutes_access === "restricted" || (!source && m.system !== "dnp")
    || cities[slug]?.paths.minutes !== "minutes/index.json") continue;
  const days = [];
  const buckets = new Map();
  const index = read(slug,"minutes/index.json");
  const editions = new Map(index.map(row => [row.council_id,row]));
  for (const {council_id:id, file} of index) {
    if (!Number.isSafeInteger(id) || file !== id + ".json") continue;
    const session = read(slug, "minutes", file);
    if (session.council_id !== id) throw Error("会議番号が一致しません " + slug + "/" + id);
    if (source) {
      const entry = editions.get(id);
      if (entry.name !== session.name || entry.year !== session.year || entry.schedule_count !== session.schedules.length) {
        throw Error("会議台帳との不一致 " + slug + "/" + id);
      }
      days.push(...speakerDays(m, session, buckets));
      continue;
    }
    const pages = recordPages(session);
    if (!pages.length) continue;
    // 本文をWorkerに含めず、日程の先頭とページ数だけを公開導線に使う。
    const dates = [];
    for (const [i, {schedule}] of pages.entries()) {
      if (schedule !== pages[i - 1]?.schedule) dates.push([i + 1, schedule.name]);
    }
    catalog[slug + "/" + id] = {count:pages.length, dates};
    const edition = editions.get(id);
    if (edition.name !== session.name || String(edition.year) !== String(session.year)) {
      throw Error("発言と会議台帳の不一致 " + slug + "/" + id);
    }
    writeRecordPages(slug, session, pages);
    total += pages.length;
    // 旭川市の2025年に再掲された2会議は既存の両URLを残し、語句別には現行分だけを集計。
    const replacement = m.tenant_id === 529 && slug === "asahikawa" ? ({312:320,314:321})[id] : null;
    const current = editions.get(replacement);
    if (!current || current.name !== session.name || current.year !== session.year) {
      addMeeting(buckets,session,pages);
    }
  }
  if (days.length) {
    days.sort((a,b) => b.date.localeCompare(a.date) || a.id-b.id || a.schedule-b.schedule);
    if (new Set(days.map(r => r.url)).size !== days.length) throw Error("会議録の出典が重複 " + slug);
    fs.writeFileSync(path.join(speakers, slug + ".json"), JSON.stringify({city:slug, days}));
    directory[slug] = days.map(({id, meeting, schedule, date, url, turns}) =>
      ({id, meeting, schedule, date, url, count:turns.length}));
    console.log(slug, days.length, "日程", days.reduce((n, day) => n + day.turns.length, 0), "発言");
  }
  const topics = writeTopics(publicDir,slug,buckets);
  if (topics.length) topicIndex[slug] = topics;
}
// 日程内の全発言が指す原典を残す。ページ内の発言だけで原典を決めると、複数資料の
// 混在する日程で誤った出典になるため、本文とは別に日程全体のURL候補を持つ。
function writeRecordPages(city, session, pages) {
  const {council_id, name, year, japanese_year, type_label, source_url} = session;
  const folder = path.join(recordDir, city);
  fs.mkdirSync(folder, {recursive:true});
  const urls = new Map(session.schedules.map(day => [
    day, [...new Set(day.minutes.map(m => m.source_url).filter(url => typeof url === "string" && url))],
  ]));
  // 無料枠のファイル数を抑えるため4ページ単位で同梱。先頭16バイトに各ページの
  // 終端位置を格納し、Workerでは指定ページだけを展開する。
  for (let start = 0; start < pages.length; start += 4) {
    const header = Buffer.alloc(16);
    const pieces = [header];
    let end = header.length;
    for (let i = start; i < Math.min(start + 4, pages.length); i++) {
      const {schedule, items} = pages[i];
      const day = {
        schedule_id:schedule.schedule_id, name:schedule.name, page_no:schedule.page_no,
        source_url:schedule.source_url, minutes:items.map(({minute_id, title, minute_type, text}) =>
          ({minute_id, title, minute_type, text})),
      };
      const json = JSON.stringify({
        city, part:i + 1, count:pages.length, sources:urls.get(schedule),
        session:{council_id, name, year, japanese_year, type_label, source_url, schedules:[day]},
      });
      const compressed = gzipSync(json, {level: 3});
      pieces.push(compressed);
      end += compressed.length;
      header.writeUInt32LE(end, (i - start) * 4);
    }
    const packed = Buffer.concat(pieces);
    for (let slot = 0; slot < pieces.length - 1; slot++) {
      const from = slot === 0 ? 16 : packed.readUInt32LE(4 * slot - 4);
      const to = packed.readUInt32LE(4 * slot);
      const page = JSON.parse(gunzipSync(packed.subarray(from, to)));
      const original = pages[start + slot];
      const day = page.session.schedules[0];
      if (page.part !== start + slot + 1 || day.schedule_id !== original.schedule.schedule_id ||
          day.minutes.length !== original.items.length || day.minutes.some((item, i) =>
            Object.keys(item).some(key => item[key] !== original.items[i][key]))) {
        throw Error("発言ページの原文不一致 " + city + "/" + council_id);
      }
    }
    fs.writeFileSync(path.join(folder, council_id + "-" + (start / 4) + ".bin"), packed);
  }
}

const sourceFile = path.join(data, "_speaker-days.json");
fs.writeFileSync(sourceFile + ".tmp", JSON.stringify(directory));
fs.renameSync(sourceFile + ".tmp", sourceFile);
// 全道検索には、発言のある会議と日程の番号だけを渡す。
const scopeFile = path.join(data, "_speaker-scopes.json");
const scopes = Object.fromEntries(Object.entries(directory).map(([slug, days]) =>
  [slug, days.map(d => d.id + "/" + d.schedule)]));
fs.writeFileSync(scopeFile + ".tmp", JSON.stringify(scopes));
fs.renameSync(scopeFile + ".tmp", scopeFile);
const topicFile = path.join(data, "_city-topics.json");
fs.writeFileSync(topicFile + ".tmp",JSON.stringify(topicIndex));
fs.renameSync(topicFile + ".tmp",topicFile);
console.log("語句別の発言",Object.keys(topicIndex).length,"議会",Object.values(topicIndex).flat().length,"ページ");
const out = path.join(data, "_record-pages.json");
fs.writeFileSync(out + ".tmp", JSON.stringify(catalog));
fs.renameSync(out + ".tmp", out);
console.log("発言の索引", Object.keys(catalog).length, "会議", total, "ページ");
