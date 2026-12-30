"use client";

import { speakerSource } from "@/lib/speakerConfig.mjs";
import scopes from "../../data/_speaker-scopes.json";

import { useEffect, useId, useRef, useState } from "react";
import { getMunicipality } from "@/lib/municipalities";
import { validateSearchQueryLimits } from "@/lib/searchQueryLimits.mjs";

const speechDays: Record<string, string[]> = scopes;

type RecordRow = { title: string; type: string; excerpt: string; href: string };
type Page = { total: number; rows: RecordRow[] };

const action = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]";

export default function MatchedRecords({ href }: { href: string }) {
  const match = /^\/([a-z0-9_-]+)\/minutes\/([1-9]\d*)\?([^#]+)(?:#minute-(\d+)-\d+)?$/.exec(href);
  if (!match) return null;
  const [, city, id, search, linkedDay] = match;
  const municipality = getMunicipality(city);
  const source = speakerSource(municipality);
  if (!municipality || (!source && municipality.system !== "dnp") || municipality.minutes_access === "restricted") return null;
  const params = new URLSearchParams(search);
  const schedule = linkedDay ?? params.get("schedule");
  const q = params.get("q")?.trim();
  if (!schedule || !/^[1-9]\d*$/.test(schedule) || !q || !validateSearchQueryLimits(q).ok) return null;
  const op = params.get("op") === "or" ? "or" : "and";
  if (source) {
    if (!speechDays[city]?.includes(id + "/" + schedule)) return null;
    const scoped = new URLSearchParams({meeting:id, schedule, q, op});
    return <div className="-mt-3 px-4 pb-3 sm:px-6">
      <a rel="nofollow" href={`/${city}/minutes/speakers?${scoped}`} className={action}>この日の発言者と抜粋を探す</a>
    </div>;
  }
  const query = new URLSearchParams({ city, id, schedule, q, op }).toString();
  return <Records key={query} query={query} />;
}

function Records({ query }: { query: string }) {
  const panel = useId();
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<"unsupported" | "failed" | null>(null);
  const rows = page?.rows ?? [];
  useEffect(() => () => request.current?.abort(), []);

  async function load() {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/records?${query}&offset=${rows.length}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 404) return setError("unsupported");
      if (!response.ok) throw new Error();
      const data: Page = await response.json();
      if (!Number.isSafeInteger(data.total) || !Array.isArray(data.rows) || data.rows.length > 10
        || data.total < rows.length + data.rows.length || (data.total > rows.length && !data.rows.length)
        || !data.rows.every(row => /^\/[a-z0-9_-]+\/minutes\/\d+\/records\/[a-zA-Z0-9_-]+#minute-\d+-\d+$/.test(row.href)
          && [row.title, row.type, row.excerpt].every(value => typeof value === "string"))) throw new Error();
      if (!controller.signal.aborted) setPage({ total: data.total, rows: [...rows, ...data.rows] });
    } catch {
      if (!controller.signal.aborted) setError("failed");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function toggle() {
    if (open) {
      request.current?.abort();
      setLoading(false);
    } else if (!page && error !== "unsupported") void load();
    setOpen(!open);
  }

  return (
    <div className="-mt-3 px-4 pb-3 sm:px-6">
      <button type="button" className={action} aria-expanded={open} aria-controls={panel} onClick={toggle}>
        {open ? "発言者と原文を閉じる" : "この日の発言者と原文を見る"}
      </button>
      <div id={panel} hidden={!open} className="mb-2 rounded-lg bg-[#F4F6F9] px-4 py-3 text-sm text-[#4A5568]">
        <p role="status" className="tabular-nums">
          {loading ? "発言を読み込んでいます…" : page && (page.total
            ? `該当する発言 ${page.total}件のうち${rows.length}件を表示`
            : "この日の発言本文に一致がありません。同じ発言に検索語がそろっていない場合や、表記が異なる場合があります。")}
        </p>
        {rows.length > 0 && (
          <>
            <p>原文の一部を抜粋しています。検索語が離れた箇所にある場合があります。</p>
            <ul className="mt-2 divide-y divide-[#CBD5E0]">
              {rows.map(row => (
                <li key={row.href} className="pb-3 [overflow-wrap:anywhere]">
                  <a href={row.href} className={`${action} flex-wrap gap-x-2`}>
                    <span className="text-base font-bold">{row.title || "発言者不明"}</span>
                    {row.type}　前後の原文を読む
                  </a>
                  <p className="whitespace-pre-wrap text-base leading-relaxed text-[#1A202C]">{row.excerpt}</p>
                </li>
              ))}
            </ul>
          </>
        )}
        {error === "unsupported" && <p role="status">この会議は発言ごとの表示に対応していません。上の会議名から議事録を開けます。</p>}
        {error === "failed" && <p role="alert" className="text-[#78451F]">発言を読み込めませんでした。</p>}
        {(error === "failed" || (!error && page && rows.length < page.total)) && (
          <button type="button" className={action} disabled={loading} onClick={load}>
            {error ? "再試行" : "もっと見る"}
          </button>
        )}
      </div>
    </div>
  );
}
