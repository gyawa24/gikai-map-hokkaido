import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getMunicipality } from "./municipalities";
import { getCityTopics } from "./cityTopics";
import { fetchCloudflareStaticAsset } from "./staticAssetFetch";
import { SITE_URL } from "./metadata";
import { getRecordCatalog } from "./recordCatalog";
import { CHUNK_SIZE, topicPage } from "./topicPagination.mjs";

export type QuotedRecord = {
  date: string; id: number; meeting: string; schedule: number;
  part: number; minute: number; speaker: string; kind: "質問" | "答弁"; quote: string;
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
  for (const row of rows) {
    const record = getRecordCatalog(city, String(row.id));
    if (!record || !Number.isSafeInteger(row.part) || row.part < 1 || row.part > record.count ||
        !Number.isSafeInteger(row.minute) || !Number.isSafeInteger(row.schedule) ||
        !topic.forms.some(form => row.quote.includes(form)) || !row.speaker || !["質問","答弁"].includes(row.kind)) {
      throw new Error("発言と原文の対応を確認できません");
    }
  }
  return { municipality, topic, page, total, rows, url:topicHref(city, key, page) };
});
