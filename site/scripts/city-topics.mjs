import { motionLinks } from "./motion-links.mjs";
import fs from "node:fs";
import path from "node:path";
import { CHUNK_SIZE } from "../src/lib/topicPagination.mjs";
import { topicTerms } from "../src/lib/topicTerms.mjs";

const segmenter = new Intl.Segmenter("ja", {granularity:"grapheme"});

// 単一発言内の連続した原文だけを引用する。近くに句点があれば文の切れ目を使う。
export function excerpt(text, at, length) {
  let start = Math.max(0, at - 54);
  let end = Math.min(text.length, at + length + 84);
  if (start || end < text.length) {
    const spans = segmenter.segment(text);
    const prefix = text.slice(start,at);
    const boundary = Math.max(prefix.indexOf("。"), prefix.indexOf("\n"));
    if (start && boundary >= 0) start += boundary + 1;
    const suffix = text.slice(at+length,end);
    const lastStop = suffix.lastIndexOf("。");
    if (end < text.length && lastStop >= 26) end = at+length+lastStop+1;
    start = spans.containing(start).index;
    const last = spans.containing(end - 1);
    end = last.index + last.segment.length;
  }
  return (start ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

export function addMeeting(buckets, session, pages) {
  const links = motionLinks(pages);
  pages.forEach(({schedule,items}, index) => {
    const day = /^(\d{1,2})月(\d{1,2})日/u.exec(schedule.name);
    if (!day) return;
    const date = [session.year, day[1].padStart(2,"0"), day[2].padStart(2,"0")].join("-");
    for (const item of items) {
      if (!["◆質問","◎答弁"].includes(item.minute_type)) continue;
      addSpeech(buckets, item.text, {
        ...(links.has(item) ? {vote:links.get(item)} : {}),
        date, id:session.council_id, meeting:session.name, schedule:schedule.schedule_id,
        part:index + 1, minute:item.minute_id, speaker:item.title, kind:item.minute_type.slice(1),
      });
    }
  });
}

export function addSpeech(buckets, text, details) {
  // 「学校給食費」のように語の範囲が重なるときも両方の話題で拾う。
  for (const {term, forms} of topicTerms) {
    let start = -1, length = 0;
    for (const form of forms) {
      const at = text.indexOf(form);
      if (at !== -1 && (start === -1 || at < start)) {
        start = at;
        length = form.length;
      }
    }
    if (start < 0) continue;
    if (!buckets.has(term)) buckets.set(term, []);
    buckets.get(term).push({...details, quote:excerpt(text, start, length)});
  }
}

export function writeTopics(root, city, buckets) {
  const topics = [];
  for (const {key,term} of topicTerms) {
    const rows = buckets.get(term);
    if (!rows || rows.length < 3 || new Set(rows.map(r => r.date)).size < 2) continue;
    rows.sort((a,b) => b.date.localeCompare(a.date) || a.id - b.id);
    const folder = path.join(root,city);
    fs.mkdirSync(folder,{recursive:true});
    for (let at = 0; at < rows.length; at += CHUNK_SIZE) {
      const chunk = at / CHUNK_SIZE;
      const data = {city,key,chunk,count:rows.length,rows:rows.slice(at,at + CHUNK_SIZE)};
      fs.writeFileSync(path.join(folder,key + "-" + chunk + ".json"), JSON.stringify(data));
    }
    topics.push({key,term,count:rows.length,meetings:new Set(rows.map(r => r.id)).size});
  }
  return topics;
}
