"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { PublicInventoryRow } from "@/lib/publicInformationInventory";

type Row = PublicInventoryRow & {
  reading: string;
  restricted: boolean;
  hasDecisions: boolean;
};

const filters = [
  { key: "", label: "すべての議会", test: () => true },
  { key: "members", label: "議員名簿", test: (row: Row) => row.hasMembers },
  { key: "minutes", label: "議事録の掲載あり", test: (row: Row) => row.hasMinutes && !row.restricted },
  { key: "budgets", label: "予算書の掲載あり", test: (row: Row) => row.hasBudget },
  { key: "decisions", label: "議決結果", test: (row: Row) => row.hasDecisions },
  { key: "sessions", label: "速報", test: (row: Row) => row.hasSessionsData },
  { key: "themes", label: "テーマ別の質問", test: (row: Row) => row.hasTopicData && !row.restricted },
  { key: "candidates", label: "予算書の取得候補・保留", test: (row: Row) => row.hasBudgetCandidate },
  { key: "unavailable", label: "議事録の本文未掲載", test: (row: Row) => !row.hasMinutes || row.restricted },
];
const pageSize = 20;
const linkStyle = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline decoration-[#CBD5E0] underline-offset-4 hover:decoration-current";

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "")
    .replace(/[ァ-ヶ]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) - 96));
}

function SourceRow({ row }: { row: Row }) {
  const path = `/${row.slug}`;
  const external = row.sourceHref?.startsWith("https://") || row.sourceHref?.startsWith("http://");
  const readable = row.hasMinutes && !row.restricted;
  return (
    <li className="grid items-start gap-y-2 bg-white p-4 sm:grid-cols-[12rem_1fr] sm:gap-x-5 sm:p-5">
      <div>
        <p className="text-sm text-[#4A5568]">{row.region}</p>
        <h2>
          <Link className="inline-flex min-h-11 items-center text-lg font-bold text-[#1B3A6B] hover:underline" prefetch={false} href={path}>
            {row.councilName} <span className="ml-2" aria-hidden="true">›</span>
          </Link>
        </h2>
        {row.otherInfo.length > 0 && <p className="text-sm text-[#4A5568]">{row.otherInfo.join("・")}</p>}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap gap-x-5">
          {row.hasMembers && <Link className={linkStyle} prefetch={false} href={`${path}#members`}>議員名簿</Link>}
          {readable && <Link className={linkStyle} prefetch={false} href={`${path}/minutes`}>議事録</Link>}
          {row.hasTopicData && !row.restricted && <Link className={linkStyle} prefetch={false} href={`${path}/themes`}>テーマ別の質問</Link>}
          {row.hasDecisions && <Link className={linkStyle} prefetch={false} href={`${path}/decisions`}>議決結果</Link>}
          {row.hasSessionsData && <Link className={linkStyle} prefetch={false} href={`${path}/sessions`}>速報</Link>}
          {row.hasBudget && <Link className={linkStyle} prefetch={false} href={`${path}/budgets`}>予算書</Link>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 text-sm text-[#4A5568]">
          {row.restricted ? <span>議事録は公式サイトで閲覧</span> : <span>議事録　{row.recordState}</span>}
          {row.verifiedAt && <time className="tabular-nums" dateTime={row.verifiedAt}>{row.verifiedAt} 確認</time>}
          {external && row.sourceHref && (
            <a className={linkStyle} href={row.sourceHref} target="_blank" rel="noopener noreferrer">
              {row.sourceLabel} ↗<span className="sr-only">（新しいタブ）</span>
            </a>
          )}
        </div>
        {!external && !row.restricted && (
          <p className="mt-1 text-sm text-[#4A5568]">
            {readable ? "公式資料の確認先は各議事録に記載しています。" : `${row.sourceLabel}　${row.sourceNote}`}
          </p>
        )}
        {row.budgetState !== "未確認" && (
          <div className="mt-3 border-t border-[#E2E8F0] pt-2 text-sm text-[#4A5568]">
            <div className="flex flex-wrap items-center gap-x-4">
              <span className="font-semibold">{row.budgetYear && `${row.budgetYear}年度 `}予算書　{row.budgetState}</span>
              {row.budgetSourceHref && (
                <a className={linkStyle} href={row.budgetSourceHref} target="_blank" rel="noopener noreferrer">
                  {row.budgetSourceLabel || "公式の予算資料"} ↗<span className="sr-only">（新しいタブ）</span>
                </a>
              )}
            </div>
            {row.budgetSourceNote && <p>{row.budgetSourceNote}</p>}
            {row.hasBudget && row.budgetEnterpriseCoverage && (
              <p>予算書の目次で確認した公営企業など　{row.budgetEnterpriseCoverage.labels.join("・") || "該当項目なし"}</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export default function SourceDirectory({ rows }: { rows: Row[] }) {
  const params = useSearchParams();
  const initialCity = params.get("city");
  const filter = filters.find((option) => option.key === params.get("type")) ?? filters[0];
  const [keyword, setKeyword] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const needle = initialCity ? "" : normalize(keyword);
  const filtered = rows.filter((row) =>
    (!initialCity || row.slug === initialCity) && filter.test(row) &&
    [row.councilName, row.name, row.region, row.reading, row.slug].some((value) => normalize(value).includes(needle))
  );

  function updateScope(type: string, city: string | null) {
    const next = new URLSearchParams();
    if (type) next.set("type", type);
    if (city) next.set("city", city);
    window.history.replaceState(null, "", next.size ? `/sources?${next}` : "/sources");
    setLimit(pageSize);
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-bold text-[#1B3A6B]">
          自治体名・地域
          <input
            className="theme-input mt-1 px-3 text-base font-normal"
            type="search" placeholder="自治体名やふりがなを入力"
            value={initialCity ? rows.find((row) => row.slug === initialCity)?.name ?? initialCity : keyword}
            onChange={(event) => {
              if (initialCity) updateScope(filter.key, null);
              setKeyword(event.target.value);
              setLimit(pageSize);
            }}
          />
        </label>
        <label className="text-sm font-bold text-[#1B3A6B]">
          資料・掲載状況
          <select className="theme-select mt-1 px-3 text-base font-normal" value={filter.key} onChange={(event) => updateScope(event.target.value, initialCity)}>
            {filters.map((option) => (
              <option key={option.key} value={option.key}>{option.label}（{rows.filter(option.test).length}）</option>
            ))}
          </select>
        </label>
      </div>
      <div className="my-2 flex min-h-11 items-center justify-between gap-2 text-sm text-[#4A5568]">
        <p role="status" className="tabular-nums">{filtered.length}議会のうち {Math.min(filtered.length, limit)}議会を表示</p>
        {(initialCity || keyword || filter.key) && (
          <button type="button" className={linkStyle} onClick={() => { setKeyword(""); updateScope("", null); }}>条件を解除</button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-lg border border-[#CBD5E0] bg-white p-6">該当する議会がありません。自治体名や資料の条件を変えてください。</p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-[#CBD5E0] divide-y divide-[#E2E8F0]">
          {filtered.slice(0, limit).map((row) => <SourceRow key={row.slug} row={row} />)}
        </ul>
      )}
      {filtered.length > limit && (
        <button type="button" className="theme-button mt-4 w-full" onClick={() => setLimit(limit + pageSize)}>
          次の{Math.min(pageSize, filtered.length - limit)}議会を表示
        </button>
      )}
    </>
  );
}
