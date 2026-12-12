import fs from "node:fs";
import path from "node:path";
import type { CityCapability } from "@/lib/cityCapabilities";
import type { MinutesIndexItem } from "@/types/minutes";

export function getMinutesSummary({ slug, capabilities, paths }: CityCapability) {
  if (!capabilities.minutes || !paths.minutes) return null;
  try {
    const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", slug, paths.minutes);
    const items: MinutesIndexItem[] = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
    if (!Array.isArray(items) || !items.length) return null;
    const years = [...new Set(items.map(item => item.year).filter(year => /^\d{4}$/u.test(year)))].sort();
    return {
      count: items.length,
      years: years.length > 1 ? `${years[0]}〜${years.at(-1)}年` : years.length ? `${years[0]}年` : null,
    };
  } catch {
    return null;
  }
}
