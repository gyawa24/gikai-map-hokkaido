import index from "../../data/_city-topics.json";
import { getMunicipality } from "./municipalities";
import { getCityCapability } from "./cityCapabilities";

export type CityTopic = { key: string; term: string; count: number; meetings: number };
const catalog: Record<string, CityTopic[]> = index;

// 本文・抜粋はバンドルに含めず、公開中の議会と生成済みの語句だけを返す。
export function getCityTopics(city: string): CityTopic[] {
  const m = getMunicipality(city);
  if (!m || m.system !== "dnp" || m.minutes_access === "restricted" ||
      getCityCapability(city).paths.minutes !== "minutes/index.json") return [];
  return Object.hasOwn(catalog, city) ? catalog[city] : [];
}
