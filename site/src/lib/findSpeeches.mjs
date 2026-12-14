import { validSourceUrl } from "./speakerConfig.mjs";
import { buildSearchExcerpts } from "./searchExcerpts.mjs";
import { MAX_SEARCH_QUERY_INPUT_LENGTH } from "./searchQueryLimits.mjs";

const normal = text => text.normalize("NFKC").trim().toLowerCase();
const name = text => normal(text).replace(/\s+/gu, "");

async function readJSON(url, signal) {
  const response = await fetch(url, {
    signal:AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    credentials:"omit", referrerPolicy:"no-referrer",
  });
  if (!response.ok) throw Error("会議録を読み込めません");
  return response.json();
}

async function checksum(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,"0")).join("");
}

// 発言者と本文は同じ発言区間で照合する。位置の元になった日程と本文が違えば、その会議は表示しない。
async function matchMeeting(session, days, by, terms, any, signal) {
  const rows = [];
  for (const day of days) {
    signal.throwIfAborted();
    const {id, schedule, date, meeting, url} = day;
    const doc = session.schedules.find(d => d.schedule_id === schedule);
    const raw = doc?.minutes?.[0]?.text;
    if (session.council_id !== id || session.name !== meeting || session.year !== date.slice(0,4) ||
        typeof raw !== "string" || doc.minutes.length !== 1 || await checksum(raw) !== day.digest) {
      throw Error("会議の版と発言位置の不一致");
    }
    let previous = 0;
    for (const {start, end, title} of day.turns) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < previous ||
          end <= start || end > raw.length || !title || !raw.slice(previous,start).includes(title)) {
        throw Error("発言者と本文の位置の不一致");
      }
      previous = end;
      if (!name(title).includes(by)) continue;
      const body = raw.slice(start,end);
      if (terms.length) {
        const text = normal(body);
        const matches = term => text.includes(term);
        if (!(any ? terms.some(matches) : terms.every(matches))) continue;
      }
      const excerpt = buildSearchExcerpts(body, terms).snippet;
      rows.push({id, schedule, date, meeting, url, start, title, excerpt});
    }
  }
  return rows;
}

// 氏名・検索語を外部に送らず、該当する会議の既存の公開ファイルだけを取得する。
export async function findSpeeches({city, rawBase, speaker, q, meeting, schedule, op}, signal) {
  const by = name(speaker);
  const terms = [...new Set(normal(q).split(/\s+/u).filter(Boolean))];
  if (!by && !terms.length) return {rows:[], failed:0};
  if (!/^[a-z][a-z0-9_-]+$/u.test(city) || Math.max(speaker.length, q.length) > MAX_SEARCH_QUERY_INPUT_LENGTH ||
      (meeting && !/^[1-9]\d*$/u.test(meeting)) || (schedule && (!meeting || !/^[1-9]\d*$/u.test(schedule)))) {
    throw Error("検索条件の不一致");
  }
  const catalog = await readJSON("/generated/speaker-index/" + city + ".json", signal);
  if (catalog.city !== city || !Array.isArray(catalog.days) || !catalog.days.length) throw Error("発言索引の不一致");
  const batches = new Map();
  for (const day of catalog.days) {
    if (!Number.isSafeInteger(day.id) || !Number.isSafeInteger(day.schedule) ||
        !validSourceUrl(city, day.url, day.id, day.date)) throw Error("出典の不一致");
    if (meeting && day.id !== Number(meeting) || schedule && day.schedule !== Number(schedule)) continue;
    if (by && !day.turns.some(turn => name(turn.title).includes(by))) continue;
    if (!batches.has(day.id)) batches.set(day.id, []);
    batches.get(day.id).push(day);
  }
  const rows = [];
  let failed = 0;
  const work = batches.entries();
  async function worker() {
    for (const [id, days] of work) {
      signal.throwIfAborted();
      try {
        const session = await readJSON(rawBase + "/" + city + "/minutes/" + id + ".json", signal);
        rows.push(...await matchMeeting(session, days, by, terms, op === "or", signal));
      } catch {
        signal.throwIfAborted();
        failed++;
      }
    }
  }
  await Promise.all([worker(), worker()]);
  rows.sort((a,b) => b.date.localeCompare(a.date) || a.id-b.id || a.schedule-b.schedule || a.start-b.start);
  return {rows, failed};
}
