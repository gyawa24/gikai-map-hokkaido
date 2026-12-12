import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordPages } from "../src/lib/recordPages.mjs";

const data = fileURLToPath(new URL("../data/", import.meta.url));
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(data, ...parts), "utf8"));
const { cities } = read("_city-capabilities.json");
const catalog = {};
let total = 0;
for (const m of read("municipalities.json")) {
  const {slug} = m;
  if (!m.active || m.minutes_access === "restricted" || m.system !== "dnp"
    || cities[slug]?.paths.minutes !== "minutes/index.json") continue;
  for (const {council_id:id, file} of read(slug, "minutes/index.json")) {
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
  }
}
const out = path.join(data, "_record-pages.json");
fs.writeFileSync(out + ".tmp", JSON.stringify(catalog));
fs.renameSync(out + ".tmp", out);
console.log("発言の索引", Object.keys(catalog).length, "会議", total, "ページ");
