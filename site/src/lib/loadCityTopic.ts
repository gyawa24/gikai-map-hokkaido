import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getMunicipality } from "./municipalities";
import { getCityTopics } from "./cityTopics";
import { fetchCloudflareStaticAsset } from "./staticAssetFetch";
import { SITE_URL } from "./metadata";
import { speakerDirectory } from "./speakerDirectory";
import { validSourceUrl } from "./speakerConfig.mjs";
import { getRecordCatalog } from "./recordCatalog";
import { CHUNK_SIZE, topicPage } from "./topicPagination.mjs";

export type QuotedRecord = {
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
  const asset = "/generated/city-topics/" + municipality.slug + "/" + topic.key + "-" + chunk + ".json";
  const data = await readChunk(asset);
  if (data?.city !== city || data.key !== key || data.chunk !== chunk || data.count !== topic.count ||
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
      if (!record || !row.part || !Number.isSafeInteger(row.part) || row.part < 1 || row.part > record.count ||
          row.sourceUrl || !["質問","答弁"].includes(row.kind)) throw Error("発言と原文の対応を確認できません");
    }
  }
  return { municipality, topic, page, total, rows, source:finder?.source, url:topicHref(city, key, page) };
});
