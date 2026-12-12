import { loadRecords } from "@/lib/loadRecords";
import { matchingRecords } from "@/lib/recordPages.mjs";
import { validateSearchQueryLimits } from "@/lib/searchQueryLimits.mjs";
import { buildSearchExcerpts } from "@/lib/searchExcerpts.mjs";

export const dynamic = "force-dynamic";

function reply(payload:unknown, status = 200) {
  return Response.json(payload, {status, headers:{"X-Robots-Tag":"noindex", "Cache-Control":"no-store"}});
}

export async function GET(request:Request) {
  const params = new URL(request.url).searchParams;
  const city = params.get("city") ?? "";
  const id = params.get("id") ?? "";
  const sid = params.get("schedule") ?? "";
  const q = params.get("q") ?? "";
  const op = params.get("op") ?? "and";
  const start = params.get("offset") ?? "0";
  if (!/^\d{1,12}$/.test(sid) || !/^\d{1,6}$/.test(start) ||
    !["and","or"].includes(op) || q.length > 80 || !validateSearchQueryLimits(q).ok) {
    return reply({error:"検索条件を確認してください。"}, 400);
  }
  const data = await loadRecords(city, id);
  if (!data) return reply({error:"発言ごとの表示は対象外です。"}, 404);
  if (data === "unavailable") return reply({error:"議事録を取得できません。"}, 503);
  const terms = q.trim().split(/\s+/);
  const offset = Number(start);
  const matches = matchingRecords(data.pages, Number(sid), terms, op === "or");
  const rows = matches.slice(offset, offset + 10).map(({part, item}) => ({
    title:item.title, type:item.minute_type, excerpt:buildSearchExcerpts(item.text, terms).snippet,
    href:`/${city}/minutes/${id}/records/${part}#minute-${Number(sid)}-${item.minute_id}`,
  }));
  return reply({total:matches.length, rows});
}
