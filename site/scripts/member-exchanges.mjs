import { topicTerms } from "../src/lib/topicTerms.mjs";
import { excerpt } from "./city-topics.mjs";

const compact = s => s.replace(/\s/gu, "");
const kinds = new Map([["general_question", "一般質問"], ["representative_question", "代表質問"]]);

// 分類済みの本会議質問だけを、最初の発言の固定リンクで引く。重複は採用しない。
export function questionBlocks(activities) {
  const blocks = new Map();
  for (const person of Object.values(activities)) {
    if (person.classification_status !== "classified" || !person.name) continue;
    for (const row of person.sessions ?? []) {
      if (row.source_type !== "official_minutes" || row.source_status !== "official" ||
          !kinds.has(row.question_kind) || !row.href) continue;
      blocks.set(row.href, blocks.has(row.href) ? null : { name:compact(person.name), row });
    }
  }
  return blocks;
}

function speech(item, symbol) {
  if (!item.title || !item.text?.startsWith(symbol + item.title)) return "";
  const body = item.text.slice(1 + item.title.length);
  if (!/^[\s：:（〔－]/u.test(body)) return "";
  return body.trim().replace(/^(?:[:：]|－登壇－|（登壇）|〔登壇〕)\s*/u, "");
}

// 例「佐藤市長。」→「市長（佐藤一郎）」。「鈴木市長。」のような別人の指名は通さない。
function calledByChair(text, speaker) {
  const call = text.replace(/〔[^〕]*〕$/u, "").replace(/。$/u, "")
    .replace(/、登壇願います$/u, "").split("。").at(-1);
  if (!call) return false;
  const [, role, full] = speaker.match(/^(.+?)（(.+?)）$/u) ?? [];
  if (full) return call === role || (call.endsWith(role) && full.startsWith(call.slice(0, -role.length)));
  return call === speaker || (["市長", "町長", "教育長"].includes(call) && speaker.endsWith(call) && !speaker.endsWith("副" + call));
}

// 同じ表記が両方に現れたときだけ引用位置を合わせる。個々の論点の対応関係は推測しない。
function commonTerm(question, answer) {
  let best, first = Infinity;
  for (const {forms} of topicTerms) for (const term of forms) {
    const start = question.indexOf(term);
    if (start >= 0 && start < first && answer.includes(term)) {
      best = term;
      first = start;
    }
  }
  return best;
}

export function firstReply(block, { name, date, session, schedule, item, body, parts, base }) {
  if (!block || block.name !== name || session.schedules.filter(s => s.schedule_id === schedule.schedule_id).length !== 1) return;
  const {row} = block;
  if (row.council_id !== session.council_id || row.session !== session.name || row.year !== session.year ||
      row.schedule_id !== schedule.schedule_id || row.schedule_name !== schedule.name || row.date !== date ||
      !Array.isArray(row.evidence_minute_ids) || row.evidence_minute_ids[0] !== item.minute_id ||
      !Number.isSafeInteger(row.marker_minute_id) ||
      row.marker_minute_id > item.minute_id || !Number.isSafeInteger(row.end_minute_id)) return;

  // ページ分割前の原本で順序を確認。議題変更や他の発言を飛び越して答弁を探さない。
  const minutes = schedule.minutes;
  const start = minutes.indexOf(item);
  let next = start + 1;
  const chairs = [];
  while (minutes[next]?.minute_type === "○議長" && chairs.length < 2) {
    const chair = minutes[next++];
    const line = compact(speech(chair, "○"));
    if (!chair.title?.includes("議長") || !line || /終わ|終了|終結|次に移|議題|採決|散会|異議|議員|討論|取り下げ/u.test(line)) return;
    chairs.push(line);
  }
  const reply = minutes[next];
  if (reply?.minute_type !== "◎答弁" || !parts.has(reply) || reply.minute_id > row.end_minute_id ||
      minutes.slice(start,next+1).some((m,i) => m.minute_id !== item.minute_id + i) ||
      minutes.filter(m => m.minute_id >= item.minute_id && m.minute_id <= reply.minute_id).length !== next-start+1) return;
  const speaker = compact(reply.title);
  const response = speech(reply, "◎");
  if (response.length < 25 || !/^(?!.*議長)[\p{L}々]+(?:長|監|官|理事|主幹)(?:（[\p{L}々]+）)?$/u.test(speaker)) return;
  const target = compact(response).slice(0,90).match(/([\p{L}々]+)議員(?:の|から|に)/u)?.[1];
  if (target && !name.startsWith(target)) return;

  const term = commonTerm(body,response);
  if (chairs.length === 2 && (!chairs[0].includes("休憩") || !/再開|休憩前/u.test(chairs[1]))) return;
  if (chairs.length === 2 && /^再開(?:いた)?します。$/u.test(chairs[1])) {
    if (!target) return;
  } else if (chairs.length) {
    if (!calledByChair(chairs.at(-1),speaker)) return;
  } else if (!target && !(term && /質問|お尋ね/u.test(response.slice(0,80)))) return;

  const quote = text => term ? excerpt(text, text.indexOf(term), term.length) : excerpt(text,0,50);
  const text = quote(response);
  if (/[�◆◎●]/u.test(text)) return;
  return {
    text:quote(body),
    answer:{ kind:kinds.get(row.question_kind), speaker:reply.title, term, text,
      recordPath:base + "/records/" + parts.get(reply) + "#minute-" + schedule.schedule_id + "-" + reply.minute_id }
  };
}
