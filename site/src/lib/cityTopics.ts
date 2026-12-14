import { speakerSource } from "./speakerConfig.mjs";
import index from "../../data/_city-topics.json";
import { getMunicipality } from "./municipalities";
import { getCityCapability } from "./cityCapabilities";
import { topicTerms } from "./topicTerms.mjs";

type Entry = { key: string; term: string; count: number; meetings: number };
export type CityTopic = Entry & { forms: string[]; group: string };
const definitions = new Map(topicTerms.map(t => [t.key, t]));
const catalog: Record<string, CityTopic[]> = Object.fromEntries(
  Object.entries<Entry[]>(index).map(([slug, entries]) => [slug, entries.map(entry => {
    const def = definitions.get(entry.key);
    if (!def || def.term !== entry.term) throw Error("話題の定義と台帳が一致しません");
    return { ...entry, forms: def.forms, group: def.group };
  })])
);

// 本文・抜粋はバンドルに含めず、公開中の議会と生成済みの語句だけを返す。
export function getCityTopics(city: string): CityTopic[] {
  const m = getMunicipality(city);
  if (!m || (m.system !== "dnp" && !speakerSource(m)) || m.minutes_access === "restricted" ||
      getCityCapability(city).paths.minutes !== "minutes/index.json") return [];
  return Object.hasOwn(catalog, city) ? catalog[city] : [];
}
