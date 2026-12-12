import fs from "node:fs";
import path from "node:path";

// レイアウトと各議会の表示で、同じ検索索引をページごとに読み直さない。
let stamp: { modified: number; label: string } | undefined;

export function getSearchIndexGeneratedAt(): Date | null {
  try {
    const fp = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "_search-index.json");
    const modified = fs.statSync(/*turbopackIgnore: true*/ fp).mtimeMs;
    if (stamp?.modified !== modified) {
      const { generated_at } = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf8"));
      if (typeof generated_at !== "string" || !Number.isFinite(Date.parse(generated_at))) return null;
      stamp = { modified, label: generated_at };
    }
    return new Date(stamp.label);
  } catch {
    return null;
  }
}

export function formatJaDate(d: Date | null | undefined): string {
  if (!d) return "";
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
