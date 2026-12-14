import fs from "node:fs";
import path from "node:path";
import { CHUNK_SIZE } from "../src/lib/topicPagination.mjs";

// すべての議会で同じ表記を用いる。URL は見出しの変更に依存させない。
// 類義語、議長の進行、議題名だけの一致、推定した人物情報は掲載しない。
export const keywords = {
  "school-lunch":"学校給食", "school-refusal":"不登校", "bullying":"いじめ", "school-bus":"スクールバス",
  "childcare":"子育て支援", "after-school":"放課後児童", "childrens-cafeteria":"子ども食堂", "nursery":"保育所",
  "public-transport":"公共交通", "bus-routes":"路線バス", "snow-removal":"除雪", "vacant-homes":"空き家",
  "public-housing":"公営住宅", "water-rates":"水道料金", "water-supply":"上下水道", "parks":"公園整備",
  "healthcare":"地域医療", "nursing-care":"介護保険", "dementia":"認知症", "medical-fees":"医療費助成",
  "community-care":"地域包括ケア", "welfare":"生活保護", "care-work":"介護人材", "loneliness":"孤独・孤立",
  "multiculturalism":"多文化共生", "foreign-residents":"外国人住民", "gender-equality":"男女共同参画",
  "population":"人口減少", "migration":"移住定住", "citizen-participation":"市民参加",
  "disaster-preparedness":"防災", "shelters":"避難所", "inundation":"浸水", "bears":"ヒグマ",
  "tourist-tax":"宿泊税", "hometown-tax":"ふるさと納税", "business-attraction":"企業誘致",
  "semiconductors":"半導体", "labor-shortage":"人手不足", "inflation":"物価高騰", "heating":"暖房費",
  "renewable-energy":"再生可能エネルギー", "decarbonization":"脱炭素", "food-loss":"食品ロス",
  "digitalization":"デジタル化", "generative-ai":"生成ＡＩ", "disclosure":"情報公開", "voting":"投票率",
};
const pattern = new RegExp(Object.values(keywords).join("|"),"gu");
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
  pages.forEach(({schedule,items}, index) => {
    const day = /^(\d{1,2})月(\d{1,2})日/u.exec(schedule.name);
    if (!day) return;
    const date = [session.year, day[1].padStart(2,"0"), day[2].padStart(2,"0")].join("-");
    for (const item of items) {
      if (!["◆質問","◎答弁"].includes(item.minute_type)) continue;
      const matched = new Set();
      for (const match of item.text.matchAll(pattern)) {
        const term = match[0];
        if (matched.has(term)) continue;
        matched.add(term);
        if (!buckets.has(term)) buckets.set(term, []);
        buckets.get(term).push({
          date, id:session.council_id, meeting:session.name, schedule:schedule.schedule_id,
          part:index + 1, minute:item.minute_id, speaker:item.title, kind:item.minute_type.slice(1),
          quote:excerpt(item.text, match.index, term.length),
        });
      }
    }
  });
}

export function writeTopics(root, city, buckets) {
  const topics = [];
  for (const [key,term] of Object.entries(keywords)) {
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
