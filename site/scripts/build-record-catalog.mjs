import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addMeeting, writeTopics } from "./city-topics.mjs";
import { recordPages } from "../src/lib/recordPages.mjs";

const data = fileURLToPath(new URL("../data/", import.meta.url));
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(data, ...parts), "utf8"));
const { cities } = read("_city-capabilities.json");
const catalog = {};
const topicIndex = {};
const publicDir = fileURLToPath(new URL("../public/generated/city-topics/", import.meta.url));
fs.rmSync(publicDir, {recursive:true, force:true});
let total = 0;
for (const m of read("municipalities.json")) {
  const {slug} = m;
  if (!m.active || m.minutes_access === "restricted" || m.system !== "dnp"
    || cities[slug]?.paths.minutes !== "minutes/index.json") continue;
  const buckets = new Map();
  const index = read(slug,"minutes/index.json");
  const editions = new Map(index.map(row => [row.council_id,row]));
  for (const {council_id:id, file} of index) {
    if (!Number.isSafeInteger(id) || file !== id + ".json") continue;
    const session = read(slug, "minutes", file);
    if (session.council_id !== id) throw Error("会議番号が一致しません " + slug + "/" + id);
    const pages = recordPages(session);
    if (!pages.length) continue;
    // 本文をWorkerに含めず、日程の先頭とページ数だけを公開導線に使う。
    const dates = [];
    for (const [i, {schedule}] of pages.entries()) {
      if (schedule !== pages[i - 1]?.schedule) dates.push([i + 1, schedule.name]);
    }
    catalog[slug + "/" + id] = {count:pages.length, dates};
    total += pages.length;
    // 旭川市の2025年に再掲された2会議は既存の両URLを残し、語句別には現行分だけを集計。
    const replacement = m.tenant_id === 529 && slug === "asahikawa" ? ({312:320,314:321})[id] : null;
    const current = editions.get(replacement);
    if (!current || current.name !== session.name || current.year !== session.year) {
      addMeeting(buckets,session,pages);
    }
  }
  const topics = writeTopics(publicDir,slug,buckets);
  if (topics.length) topicIndex[slug] = topics;
}
const topicFile = path.join(data, "_city-topics.json");
fs.writeFileSync(topicFile + ".tmp",JSON.stringify(topicIndex));
fs.renameSync(topicFile + ".tmp",topicFile);
console.log("語句別の発言",Object.keys(topicIndex).length,"議会",Object.values(topicIndex).flat().length,"ページ");
const out = path.join(data, "_record-pages.json");
fs.writeFileSync(out + ".tmp", JSON.stringify(catalog));
fs.renameSync(out + ".tmp", out);
console.log("発言の索引", Object.keys(catalog).length, "会議", total, "ページ");
