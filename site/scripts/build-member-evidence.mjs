import fs from "node:fs";
import path from "node:path";
import { recordPages } from "../src/lib/recordPages.mjs";
import { speakerSource } from "../src/lib/speakerConfig.mjs";
import { speakerDays } from "./speaker-index.mjs";
import { firstReply, questionBlocks } from "./member-exchanges.mjs";
import { excerpt } from "./city-topics.mjs";

const compact = s => s.replace(/\s/gu, "");
const digits = s => s.replace(/[０-９]/gu, c => String.fromCodePoint(c.codePointAt(0) - 0xfee0));
const read = name => JSON.parse(fs.readFileSync(name, "utf8"));
const dayOf = (year, month, day) => [year, month.padStart(2,"0"), day.padStart(2,"0")].join("-");
const isoDay = date => /^20\d\d-\d\d-\d\d$/u.test(date) && Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0,10) === date;

// 議員番号は会議ごとに変わり得る。現在の議席を過去の発言者の同定には使用しない。
function attendance(text) {
  const body = digits(compact(text)).match(/[○〇◯]出席議員[（(](\d+)人[）)](.+?)[○〇◯]欠席議員/u);
  if (!body) return new Map();
  const pairs = [...body[2].matchAll(/(\d+)番([\p{L}々]+)(?=\d+番|$)/gu)];
  const result = new Map(pairs.map(([, seat, name]) => [seat, name]));
  if (result.size !== Number(body[1]) || result.size !== pairs.length ||
      new Set(result.values()).size !== result.size || pairs.map(m => m[0]).join("") !== body[2]) return new Map();
  return result;
}

function* numberedTurns(day) {
  const names = attendance(day);
  if (!names.size) return;
  for (const match of day.matchAll(/^●議長\r?\n([^\n]{1,80})\r?\n(?:（([０-９0-9]+)番 登壇）\r?\n)?●([０-９0-9]+)番\r?\n/gmu)) {
    const label = digits(compact(match[1])).match(/^(?:(\d+)番、?)?([\p{L}々]+)議員。(?:\2議員。)?$/u);
    if (!label) continue;
    const seat = digits(match[3]), name = names.get(seat);
    if (!name || !name.startsWith(label[2]) || (label[1] && label[1] !== seat) ||
        (match[2] && digits(match[2]) !== seat)) continue;
    const body = day.slice(match.index + match[0].length, match.index + match[0].length + 250)
      .split(/(?:^|\r?\n)(?=[●○〇◯◎◆■─△（〔［\-]|令和|午[前後])/u, 1)[0].trim();
    if (body.length >= 25 && !/[○〇◯●◎◆�]/u.test(body)) yield { name, body };
  }
}

// 本会議の原本PDFで、発言者そのものの見出しと日付が確認できる箇所だけを抽出。
export function* pdfTurns(city, session) {
  for (const schedule of session.schedules) for (const item of schedule.minutes) {
    if (item.minute_type !== "本会議" || !URL.canParse(item.source_url)) continue;
    const url = new URL(item.source_url);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !/\.pdf$/iu.test(url.pathname) ||
      !["city","town","vill"].some(k => ["jp","hokkaido.jp","lg.jp"].some(suffix =>
        url.hostname.replace(/^www\./u, "") === k + "." + city.slug + "." + suffix))) continue;
    if (!compact(item.text.slice(0,700)).includes(city.council_name)) continue;
    const days = [...item.text.matchAll(/^令和[ 　]*([０-９0-9]+)年[ 　]*([０-９0-9]+)月[ 　]*([０-９0-9]+)日[ 　]*（([日月火水木金土])曜日）[^\n]*$/gmu)];
    for (const [i, match] of days.entries()) {
      const date = dayOf(Number(digits(match[1])) + 2018, digits(match[2]), digits(match[3]));
      if (!isoDay(date) || !date.startsWith(String(session.year) + "-") ||
          "日月火水木金土"[new Date(date).getUTCDay()] !== match[4]) continue;
      const day = item.text.slice(match.index, days[i+1]?.index);
      for (const row of numberedTurns(day)) yield {...row, date, url:url.href, source:"公式会議録（PDF）"};
      // 二段組みや目次の混入を避け、本文中に空白がある行を連結しない。
      const named = /^[○〇◯◆][０-９0-9]+番（([\p{L}々 　]{2,22}?)）[ 　]*([^\s○〇◯◆◎●…─�]+)$/gmu;
      for (const m of day.matchAll(named)) {
        const name = compact(m[1]).replace(/(?:議員|君)$/u, "");
        const more = day.slice(m.index + m[0].length, m.index + m[0].length + 220)
          .match(/^(?:\r?\n[^\s○〇◯◆◎●…─�（〔［\-]+){0,3}/u)[0];
        const body = (m[2] + more).split(/\r?\n(?=令和|午[前後])/u,1)[0];
        const stop = body.lastIndexOf("。");
        if (stop >= 24 && !/^（|^〔|^［/u.test(body)) {
          yield { name, body:body.slice(0,stop+1), date, url:url.href, source:"公式会議録（PDF）" };
        }
      }
    }
  }
}

function* sessionTurns(city, session, blocks) {
  if (city.system === "dnp" && city.tenant_id) {
    // 日高町などは自治体slugと会議録システムのテナント名が異なる。
    const url = city.minutes_official_url ?? "https://ssp.kaigiroku.net/tenant/" + city.slug + "/MinuteBrowse.html";
    if (!/^https:\/\/ssp\.kaigiroku\.net\/tenant\/[a-z0-9_]+\//u.test(url)) return;
    const agendaNames = new Map();
    for (const day of session.schedules) {
      for (const [i,item] of day.minutes.entries()) {
        if (item.minute_type !== "◆質問" || i < 2 || day.minutes[i-1].minute_type !== "○議長") continue;
        const agenda = day.minutes[i-2];
        const full = compact(agenda.title ?? "").match(/^([\p{L}々]+)議員の(?:一般|代表)質問$/u)?.[1];
        const heading = digits(compact(item.title ?? "")).match(/^(\d+)番([\p{L}々]+)議員$/u);
        if (agenda.minute_type !== "△議題" || !full || !heading || !full.startsWith(heading[2])) continue;
        const call = digits(compact(day.minutes[i-1].text ?? "")).match(/(?:^|[、。])(\d+)番、?([\p{L}々]+)議員。$/u);
        if (call && call[1] === heading[1] && (call[2] === full || call[2] === heading[2])) agendaNames.set(item,full);
      }
    }
    const pages = recordPages(session);
    const parts = new Map();
    const base = "/" + city.slug + "/minutes/" + session.council_id;
    for (const [i,page] of pages.entries()) for (const item of page.items) parts.set(item,i+1);
    for (const [part, {schedule, items}] of pages.entries()) {
      const dateName = digits(schedule.name).match(/^(\d{1,2})月(\d{1,2})日/u);
      if (!dateName) continue;
      const date = dayOf(session.year, dateName[1], dateName[2]);
      for (const item of items) {
        if (item.minute_type !== "◆質問" || !item.text.startsWith("◆" + item.title)) continue;
        const match = compact(item.title).match(/^(?:(?:[０-９0-9]+番(?:議員)?|議員)?（([\p{L}々]+?)(?:議員|君)?）|(?:[０-９0-9]+番)?([\p{L}々]+)(?:議員|君))$/u);
        if (!match || !Number.isSafeInteger(item.minute_id) || !Number.isSafeInteger(schedule.schedule_id)) continue;
        const content = item.text.slice(1 + item.title.length);
        if (!/^[\s：:（〔－]/u.test(content)) continue;
        const body = content.trim().replace(/^－登壇－\s*/u,"");
        const name = agendaNames.get(item) ?? match[1] ?? match[2];
        const anchor = "#minute-" + schedule.schedule_id + "-" + item.minute_id;
        const recordPath = base + "/records/" + (part+1) + anchor;
        const pair = firstReply(blocks.get(base + anchor), { name, date, session, schedule, item, body, parts, base });
        yield { name, date, body, source:"公式会議録の一覧・検索", recordPath, url, ...pair };
      }
    }
  } else if (city.system === "html_inhouse" && speakerSource(city)) {
    for (const day of speakerDays(city, session, new Map())) {
      const doc = session.schedules.find(s => s.schedule_id === day.schedule).minutes[0];
      for (const turn of day.turns) {
        const match = compact(turn.title).match(/^([\p{L}々]+)君$/u);
        if (match) yield {name:match[1], date:day.date, body:doc.text.slice(turn.start,turn.end),
          source:"公式会議録", url:day.url};
      }
    }
  } else if (city.system === "pdf_inhouse") {
    yield* pdfTurns(city, session);
  }
}

export function collectEvidence(city, roster, index, load, activities = {}) {
  if (!city.active || city.minutes_access === "restricted" || city.minutes_status === "unavailable" ||
      !/^[a-z][a-z0-9_]*$/u.test(city.slug) || !isoDay(city.council_term_end)) return [];
  const end = city.council_term_end;
  const start = String(Number(end.slice(0,4)) - 4) + end.slice(4);
  const people = new Map();
  const blocks = questionBlocks(activities);
  for (const m of roster) {
    const name = compact(m.name ?? "");
    if (!name || !Number.isSafeInteger(m.seat_number) || m.seat_number < 1 ||
        roster.some(other => other !== m && (other.seat_number === m.seat_number || compact(other.name ?? "") === name))) continue;
    people.set(name, {city:city.slug, seat_number:m.seat_number, member_name:m.name, records:[]});
  }
  for (const row of index) {
    // 本文公開だけの承認は、人物との自動ひも付けの根拠に用いない。
    if (row.body_source?.format === "council-record.v2") continue;
    if (!Number.isSafeInteger(row.council_id) || row.file !== row.council_id + ".json" ||
        !isoDay(row.start_date) || !isoDay(row.end_date) || row.end_date <= start || row.start_date > end) continue;
    const session = load(row.file);
    if (session.name !== row.name || session.council_id !== row.council_id ||
        session.year !== row.year || (row.schedule_count != null && session.schedules.length !== row.schedule_count)) throw Error("会議台帳との不一致 " + city.slug + "/" + row.file);
    for (const {name, body, date, text:pairedText, ...link} of sessionTurns(city, session, blocks)) {
      const person = people.get(name);
      if (!person || !isoDay(date) || date < row.start_date || date > row.end_date || date <= start || date > end ||
          body.length < 25) continue;
      const previous = person.records.findIndex(r => r.date === date);
      if (previous >= 0 && (!link.answer || person.records[previous].answer)) continue;
      const text = pairedText ?? excerpt(body, 0, 50);
      if (/[�◆◎●]/u.test(text)) continue;
      if (previous >= 0) person.records.splice(previous,1);
      person.records.push({date, type:"発言", title:row.name, text, ...link});
      person.records.sort((a,b) => b.date.localeCompare(a.date));
      person.records.length = Math.min(person.records.length, 3);
    }
  }
  return [...people.values()].filter(person => person.records.length);
}

export function buildMemberEvidence(site) {
  const data = path.join(site,"data"), out = path.join(site,"public/generated/member-evidence");
  const {cities} = read(path.join(data,"_city-capabilities.json"));
  const shards = [];
  for (const m of read(path.join(data,"municipalities.json"))) {
    const paths = cities[m.slug]?.paths;
    if (paths?.minutes !== "minutes/index.json" || paths.members !== "members.json" ||
        !["dnp","pdf_inhouse","html_inhouse"].includes(m.system) || !/^[a-z][a-z0-9_]*$/u.test(m.slug)) continue;
    const dir = path.join(data,m.slug);
    shards.push(...collectEvidence(m,read(path.join(dir,paths.members)), read(path.join(dir,paths.minutes)),
      file => read(path.join(dir,"minutes",file)),
      m.system === "dnp" && paths.themes === "members_activity.json" ? read(path.join(dir,paths.themes)) : {}));
  }
  fs.rmSync(out, {recursive:true, force:true});
  for (const shard of shards) {
    const dir = path.join(out,shard.city);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,shard.seat_number + ".json"),JSON.stringify(shard));
  }
  console.log("会議録の発言抜粋", new Set(shards.map(r=>r.city)).size, "議会", shards.length, "人");
  return shards;
}

if (import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename)) {
  buildMemberEvidence(path.resolve(import.meta.dirname,".."));
}
