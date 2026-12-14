import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { speakerSource, validSourceUrl } from "../src/lib/speakerConfig.mjs";
import { ebetsuSpeakers } from "./ebetsu-speakers.mjs";
import { iwamizawaSpeakers } from "./iwamizawa-speakers.mjs";
import { addSpeech } from "./city-topics.mjs";

const iwSources = JSON.parse(readFileSync(new URL("./iwamizawa-sources.json", import.meta.url), "utf8"));
const parse = { ebetsu: ebetsuSpeakers, iwamizawa: iwamizawaSpeakers };
const hash = value => createHash("sha256").update(value).digest("hex");

function sourceDay(city, session, schedule, document) {
  const key = session.council_id + "/" + schedule.schedule_id;
  const label = schedule.name.normalize("NFKC").match(/(\d+)月(\d+)日/u);
  const header = document.text.slice(0,320).normalize("NFKC").replace(/\s+/gu, "");
  const bodyDate = header.match(/令和(\d+)年(\d+)月(\d+)日/u);
  const date = bodyDate && [String(Number(bodyDate[1])+2018), bodyDate[2].padStart(2,"0"), bodyDate[3].padStart(2,"0")].join("-");
  if (!date || !label || !header.includes(city.council_name) ||
      date !== [session.year, label[1].padStart(2,"0"), label[2].padStart(2,"0")].join("-") ||
      new Date(date).toISOString().slice(0,10) !== date) throw Error("会議名・日程の照合失敗 " + key);
  const ref = city.slug === "iwamizawa" ? iwSources[key] : {date, url:document.source_url};
  if (ref?.date !== date || !validSourceUrl(city.slug, ref.url, session.council_id, date)) {
    throw Error("発言の出典が日程に対応しません " + key);
  }
  return {id:session.council_id, meeting:session.name, schedule:schedule.schedule_id, date, url:ref.url};
}

// ブラウザには本文を再配布する索引を作らず、検証した元文書上の位置と照合用のハッシュを渡す。
export function speakerDays(city, session, buckets) {
  if (!speakerSource(city)) return [];
  const days = [];
  for (const schedule of session.schedules) {
    if (city.slug === "iwamizawa" && /-(目次|付録)$/u.test(schedule.name)) continue;
    const doc = schedule.minutes[0];
    if (schedule.minutes.length !== 1 || doc.minute_type !== "本会議" || doc.minute_id !== 1) {
      throw Error("想定外の会議録形式 " + city.slug + "/" + session.council_id);
    }
    const day = sourceDay(city, session, schedule, doc);
    const turns = [];
    let previous = 0;
    for (const row of parse[city.slug](doc.text)) {
      const {title, text, start, end, chair} = row;
      if (start < previous || end <= start || !title || doc.text.slice(start,end) !== text) {
        throw Error("発言区間が一致しません " + city.slug + "/" + day.date);
      }
      previous = end;
      if (chair) continue;
      if (title.includes("\uFFFD") || text.includes("\uFFFD")) throw Error("発言に文字化けがあります " + city.slug + "/" + day.date);
      turns.push({title, start, end});
      const {date, id, meeting, schedule:dayId} = day;
      addSpeech(buckets, text, {date, id, meeting, schedule:dayId, minute:start, speaker:title, kind:"発言"});
    }
    if (!turns.length) throw Error("発言見出しを照合できません " + city.slug + "/" + day.date);
    days.push({...day, digest:hash(doc.text), turns});
  }
  return days;
}
