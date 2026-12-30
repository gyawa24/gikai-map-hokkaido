import fs from "node:fs";
import path from "node:path";
import data from "../../data/member-evidence.json";
import { absoluteUrl } from "./metadata";
import { safeMinutesSourceUrl } from "./minutesSource";
import { fetchCloudflareStaticAsset } from "./staticAssetFetch";
import type { Member } from "@/types/member";

type FirstAnswer = {
  kind: "一般質問" | "代表質問";
  speaker: string;
  term?: string;
  text: string;
  recordPath: string;
};

type Speech = {
  date: string; title: string; text: string; source: string; url: string; recordPath?: string;
  answer?: FirstAnswer;
};
const compact = (s: string) => s.replace(/\s/g, "");

export function directory(city: string) {
  const links = data.directories.find(row => row.city === city)?.links ?? [];
  const notices = data.notices.rows.find(row => row.city === city)?.names ?? [];
  return { links, notices, checked: data.notices.checked };
}

export function needsReview(city: string, name: string) {
  return directory(city).notices.includes(compact(name));
}

export function questions(city: string, member: Member) {
  return data.profiles.find(row => row.city === city && row.id === member.seat_number &&
    compact(row.name) === compact(member.name))?.records ?? [];
}

const record = /^\/([a-z0-9_-]+)\/minutes\/(\d+)\/records\/\d+#minute-(\d+)-(\d+)$/u;

function validSpeech(item: Speech, city: string) {
  if (!item || ![item.title, item.date, item.text, item.source].every(v => typeof v === "string" && v.length) ||
      !safeMinutesSourceUrl(item.url)) return false;
  const question = record.exec(item.recordPath ?? "");
  if (item.recordPath && question?.[1] !== city) return false;
  const { answer } = item;
  if (!answer) return true;
  const reply = record.exec(answer.recordPath);
  return question && reply && reply[1] === city && reply[2] === question[2] && reply[3] === question[3] &&
    Number(reply[4]) > Number(question[4]) && ["一般質問", "代表質問"].includes(answer.kind) &&
    [answer.speaker, answer.text].every(v => typeof v === "string" && v.trim()) &&
    (answer.term === undefined || (typeof answer.term === "string" && answer.term.length &&
      item.text.includes(answer.term) && answer.text.includes(answer.term)));
}

export async function speeches(city: string, member: Member): Promise<Speech[]> {
  if (!/^[a-z0-9_-]+$/.test(city) || !Number.isSafeInteger(member.seat_number)) return [];
  const asset = "/generated/member-evidence/" + city + "/" + member.seat_number + ".json";
  try {
    let raw: string;
    try {
      const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", asset);
      raw = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
    } catch {
      const response = await fetchCloudflareStaticAsset(new URL(asset, absoluteUrl("/")));
      if (!response?.ok) return [];
      raw = await response.text();
    }
    const shard = JSON.parse(raw);
    if (shard.city !== city || shard.seat_number !== member.seat_number ||
        compact(shard.member_name) !== compact(member.name) || !Array.isArray(shard.records)) return [];
    return shard.records.filter((item: Speech) => validSpeech(item, city)).slice(0, 3);
  } catch {
    // A missing or stale excerpt must never hide the original profile or its sources.
    return [];
  }
}
