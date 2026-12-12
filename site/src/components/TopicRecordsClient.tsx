"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { aliasesForTag, canonicalizeTag, normalizeTopic, slugForTag } from "@/lib/topicAliases";

type TopicRecord = {
  city?: string;
  cityId?: string;
  cityName: string;
  council_id: number;
  name: string;
  summary?: string;
  highlights?: string[];
  tags?: string[];
};

type Props = {
  canonical: string;
  availableCities: string[];
};

const PAGE_SIZE = 20;

function recordCityId(record: TopicRecord) {
  return record.cityId || record.city || "";
}

export default function TopicRecordsClient({ canonical, availableCities }: Props) {
  const params = useSearchParams();
  const city = params.get("city") ?? "";
  const [records, setRecords] = useState<TopicRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    const controller = new AbortController();
    const cities = new Set(availableCities);
    const aliases = new Set(aliasesForTag(canonical).map(normalizeTopic));

    async function load() {
      try {
        const response = await fetch("/generated/topics-index.json", {
          cache: "force-cache",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("topic index");
        const index = await response.json() as { records: TopicRecord[] };
        if (!controller.signal.aborted) {
          setRecords(index.records.filter((record) =>
            cities.has(recordCityId(record)) && record.tags?.some((tag) => aliases.has(normalizeTopic(tag)))
          ));
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [availableCities, canonical]);

  if (!records && !error) return <p role="status" className="py-6">議事録を読み込んでいます。</p>;
  if (error || !records?.length) {
    return (
      <div className="mt-5 rounded-lg border border-[#CBD5E0] bg-white p-5">
        <p role="status">{error ? "議事録の一覧を読み込めませんでした。" : "このテーマに分類された議事録はありません。"}</p>
        <Link href={`/search?q=${encodeURIComponent(canonical)}`} className="mt-3 inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline">
          キーワードで探す
        </Link>
      </div>
    );
  }

  const cities = new Map(records.map((record) => [recordCityId(record), record.cityName]));
  const results = city ? records.filter((record) => recordCityId(record) === city) : records;
  const shown = results.slice(0, limit);

  function selectCity(slug: string) {
    const next = new URLSearchParams(params);
    if (slug) next.set("city", slug);
    else next.delete("city");
    window.history.replaceState(null, "", window.location.pathname + (next.size ? `?${next}` : ""));
    setLimit(PAGE_SIZE);
  }

  return (
    <>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex max-w-full items-center gap-3 text-sm font-semibold text-[#1B3A6B]">
          <span className="shrink-0">自治体</span>
          <select className="theme-select min-w-0 px-3 text-base font-normal" value={city} onChange={(event) => selectCity(event.target.value)}>
            <option value="">すべて（{cities.size}議会）</option>
            {city && !cities.has(city) && <option value={city}>このテーマの掲載なし</option>}
            {[...cities].sort((a, b) => a[1].localeCompare(b[1], "ja")).map(([slug, name]) => (
              <option key={slug} value={slug}>{name}</option>
            ))}
          </select>
        </label>
        <p role="status" className="text-sm tabular-nums text-[#4A5568]">議事録 {results.length}件中 {shown.length}件を表示</p>
      </div>

      {results.length === 0 && <button type="button" className="theme-button px-4" onClick={() => selectCity("")}>すべての自治体を表示</button>}
      <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
        {shown.map((record) => {
          const cityId = recordCityId(record);
          const related = [...new Set((record.tags ?? []).map(canonicalizeTag))].filter((tag) => tag !== canonical);
          return (
            <li key={`${cityId}-${record.council_id}`} className="p-4 sm:p-5">
              <h2 className="text-lg font-bold text-[#1B3A6B]">
                <Link href={`/${cityId}/minutes/${record.council_id}`} prefetch={false} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 hover:underline">
                  <span className="text-sm text-[#4A5568]">{record.cityName}</span>
                  <span className="min-w-0 flex-1 basis-48">{record.name}</span>
                  <span className="text-sm text-[#2A5298]">議事録を読む →</span>
                </Link>
              </h2>
              {(record.summary || !!record.highlights?.length || related.length > 0) && (
                <details className="text-[#4A5568]">
                  <summary className="cursor-pointer py-3 text-sm font-medium text-[#2A5298]">会議全体のAI要約・関連テーマ</summary>
                  {record.summary && <p className="mb-2 leading-relaxed">{record.summary}</p>}
                  {!!record.highlights?.length && (
                    <ul className="mb-2 list-disc space-y-1 pl-5 text-sm">{record.highlights.map((line, i) => <li key={i}>{line}</li>)}</ul>
                  )}
                  <div className="flex flex-wrap gap-x-4">
                    {related.map((tag) => (
                      <Link key={tag} prefetch={false} href={`/topics/${slugForTag(tag)}`} className="inline-flex min-h-11 items-center text-sm text-[#2A5298] underline underline-offset-4">{tag}</Link>
                    ))}
                  </div>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {limit < results.length && (
        <button type="button" className="theme-button mt-4 w-full" onClick={() => setLimit(limit + PAGE_SIZE)}>
          次の{Math.min(PAGE_SIZE, results.length - limit)}件を表示
        </button>
      )}
    </>
  );
}
