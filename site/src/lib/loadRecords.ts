import { cache } from "react";
import fs from "node:fs";
import path from "node:path";
import { getRecordCatalog } from "./recordCatalog";
import { isMinutesSession } from "./minutesSessionValidation";
import { getPublishedMinutesIndexResult } from "./minutesPublication";
import { recordPages } from "./recordPages.mjs";

const raw = "https://raw.githubusercontent.com/" + [
  process.env.GIKAI_REPO_OWNER ?? "gyawa24", process.env.GIKAI_REPO_NAME ?? "gikai-map-hokkaido",
  process.env.GIKAI_REPO_BRANCH ?? "main",
].join("/");

// メタデータと本文が同じ取得結果を使うよう、リクエスト内だけ共有する。
export const loadRecords = cache(async (city:string, id:string) => {
  const entry = getRecordCatalog(city, id);
  if (!entry) return null;
  const publication = await getPublishedMinutesIndexResult(city, id);
  if (publication.status === "absent") return null;
  if (publication.status !== "available") return "unavailable" as const;
  try {
    const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "minutes", id + ".json");
    let session:unknown;
    if (fs.existsSync(/*turbopackIgnore: true*/ file)) {
      session = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
    } else {
      const response = await fetch(raw + "/site/data/" + city + "/minutes/" + id + ".json", {
        cache:"no-store", signal:AbortSignal.timeout(10000),
      });
      if (!response.ok) return "unavailable" as const;
      session = await response.json();
    }
    if (!isMinutesSession(session, id) || session.name !== publication.item.name ||
        String(session.year) !== String(publication.item.year)) return "unavailable" as const;
    const pages = recordPages(session);
    if (pages.length !== entry.count) return "unavailable" as const;
    return {session, pages};
  } catch {
    return "unavailable" as const;
  }
});
