import fs from "node:fs";
import path from "node:path";
import data from "../../data/member-evidence.json";
import { absoluteUrl } from "./metadata";
import { safeMinutesSourceUrl } from "./minutesSource";
import { fetchCloudflareStaticAsset } from "./staticAssetFetch";
import type { Member } from "@/types/member";

type Speech = {
  date: string; title: string; text: string; source: string; url: string; recordPath?: string;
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

function validSpeech(item: Speech, city: string) {
  return item && [item.title, item.date, item.text, item.source].every(v => typeof v === "string" && v.length) &&
    safeMinutesSourceUrl(item.url) && (!item.recordPath ||
    (item.recordPath.startsWith("/" + city + "/minutes/") &&
      /^\/[a-z0-9_-]+\/minutes\/\d+\/records\/\d+#minute-\d+-\d+$/.test(item.recordPath)));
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
