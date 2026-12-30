import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getMunicipality } from "./municipalities";
import { getCityTopics, type CityTopic } from "./cityTopics";
import { fetchCloudflareStaticAsset } from "./staticAssetFetch";
import { SITE_URL } from "./metadata";
import { speakerDirectory } from "./speakerDirectory";
import { validSourceUrl } from "./speakerConfig.mjs";
import { getRecordCatalog } from "./recordCatalog";
import { CHUNK_SIZE, topicPage } from "./topicPagination.mjs";

export type QuotedRecord = {
  vote?: {number:number; result:'可決'|'否決'; part:number; minute:number};
  date: string; id: number; meeting: string; schedule: number;
  part?: number; minute: number; speaker: string; kind: "質問" | "答弁" | "発言"; quote: string; sourceUrl?:string;
};

export function topicHref(city: string, key: string, page: number) {
  return "/" + city + "/minutes/topics/" + key + (page > 1 ? "?page=" + page : "");
}

async function readChunk(asset: string) {
  const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", asset);
  if (fs.existsSync(/*turbopackIgnore: true*/ file)) {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
  }
  const response = await fetchCloudflareStaticAsset(new URL(asset, SITE_URL));
  if (!response?.ok) throw new Error("発言の抜粋を取得できません");
  return response.json();
}

// 一覧で許可した識別子だけを使う。同じリクエスト内ではメタデータと本文で共有する。
export const loadCityTopic = cache(async (city: string, key: string, rawPage?: string) => {
  const municipality = getMunicipality(city);
  const topic = getCityTopics(city).find(t => t.key === key);
  if (!municipality || !topic) notFound();
  const pagination = topicPage(rawPage, topic.count);
  if (!pagination) notFound();
  const {page, total, chunk, start, length} = pagination;
  const {rows, source} = await readTopicRows(city, topic, chunk, start, length);
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return { municipality, topic, page, total, rows, today, source, url:topicHref(city, key, page) };
});

async function readTopicRows(city: string, topic: CityTopic, chunk: number, start: number, length: number) {
  const asset = "/generated/city-topics/" + city + "/" + topic.key + "-" + chunk + ".json";
  const data = await readChunk(asset);
  if (data?.city !== city || data.key !== topic.key || data.chunk !== chunk || data.count !== topic.count ||
      !Array.isArray(data.rows) || data.rows.length !== Math.min(CHUNK_SIZE, topic.count - chunk * CHUNK_SIZE)) {
    throw new Error("語句別の発言と公開台帳が一致しません");
  }
  const rows: QuotedRecord[] = data.rows.slice(start, start + length);
  const finder = speakerDirectory(city);
  for (const row of rows) {
    if (!Number.isSafeInteger(row.id) || !Number.isSafeInteger(row.minute) || !Number.isSafeInteger(row.schedule) ||
        !topic.forms.some(form => row.quote.includes(form)) || !row.speaker) {
      throw new Error("発言と原文の対応を確認できません");
    }
    if (finder) {
      const day = finder.days.find(day => day.id === row.id && day.schedule === row.schedule);
      if (!day || row.kind !== "発言" || day.date !== row.date || day.meeting !== row.meeting ||
          !validSourceUrl(city, day.url, row.id, row.date)) throw Error("発言の出典が不明です");
      row.sourceUrl = day.url;
    } else {
      const record = getRecordCatalog(city, String(row.id));
      if (row.vote && (!record || row.kind !== "答弁" || !Number.isSafeInteger(row.vote.number) || row.vote.number < 1 ||
          !["可決","否決"].includes(row.vote.result) || !Number.isSafeInteger(row.vote.minute) ||
          !Number.isSafeInteger(row.vote.part) || row.vote.part < (row.part ?? 1) || row.vote.part > record.count)) {
        throw Error("議案と採決の対応が不明です");
      }
      if (!record || !row.part || !Number.isSafeInteger(row.part) || row.part < 1 || row.part > record.count ||
          row.sourceUrl || !["質問","答弁"].includes(row.kind)) throw Error("発言と原文の対応を確認できません");
    }
  }
  return {rows, source:finder?.source};
}

// 比較ページを静的生成する場合も都市別ページと同じ原文・出典の照合を通す。
export async function readComparisonRows(city: string, key: string) {
  const topic = getCityTopics(city).find(t => t.key === key);
  if (!topic) notFound();
  const all: QuotedRecord[] = [];
  for (let chunk = 0; chunk * CHUNK_SIZE < topic.count; chunk++) {
    const {rows} = await readTopicRows(city, topic, chunk, 0, CHUNK_SIZE);
    all.push(...rows);
  }
  return all;
}
