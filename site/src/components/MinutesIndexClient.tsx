"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import type { MinutesIndexItem } from "@/types/minutes";
import { minutesDateLabel } from "@/lib/minutesIndexPresentation";

type MinutesEntry = MinutesIndexItem & {
  category: string;
  tags?: string[];
  hasStructuredMinutes?: boolean;
};

type Props = {
  items: MinutesEntry[];
  city: string;
  minutesBasePath?: string;
  restricted?: boolean;
};

const PAGE_SIZE = 10;
const control = "mt-1 block min-h-11 w-full rounded-lg border border-[#CBD5E0] bg-white px-3 py-2 text-base font-normal text-[#1A202C] focus-visible:outline-2 focus-visible:outline-[#2A5298]";
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]";

function compact(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

function MinutesIndexInner({ items, city, minutesBasePath = `/${city}/minutes`, restricted }: Props) {
  const params = useSearchParams();
  const year = params.get("year") ?? "";
  const category = params.get("category") ?? "";
  const name = params.get("name") ?? "";
  const tag = params.get("tag") ?? "";
  const years = [...new Set(items.map(item => item.year))].sort().reverse();
  const categories = [...new Set(items.map(item => item.category).filter(Boolean))];
  const tags = [...new Set(items.flatMap(item => item.tags ?? []))].sort((a, b) => a.localeCompare(b, "ja"));
  const filtered = items.filter(item =>
    (!year || item.year === year)
    && (!category || item.category === category)
    && (!name || compact(`${item.name} ${item.japanese_year}`).includes(compact(name)))
    && (!tag || item.tags?.includes(tag)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.max(1, Math.min(pages, parseInt(params.get("page") ?? "1", 10) || 1));
  const entries = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (!value) next.delete(key);
    else next.set(key, value);
    const path = next.size ? `${minutesBasePath}?${next}` : minutesBasePath;
    window.history.replaceState(null, "", path);
    if (key === "page") document.getElementById("minutes-list")?.scrollIntoView({ block: "start" });
  }

  return (
    <>
      {!restricted && (
        <form action="/search" method="get" role="search" className="mb-6 rounded-xl border border-[#CBD5E0] bg-white p-4 sm:p-5">
          <label className="mb-1 block font-bold text-[#1B3A6B]" htmlFor="minutes-search">この議会の本文を検索</label>
          <div className="flex items-end gap-2">
            <input type="hidden" name="city" value={city} />
            <input type="hidden" name="source" value="minutes" />
            <input required name="q" id="minutes-search" type="search" className={control} placeholder="例　除雪、学校給食" />
            <button type="submit" className="min-h-11 shrink-0 rounded-lg bg-[#1B3A6B] px-5 py-2 font-semibold text-white hover:bg-[#2A5298]">検索</button>
          </div>
        </form>
      )}

      <section className="mb-5" aria-labelledby="filter-title">
        <h2 className="mb-3 text-xl font-bold text-[#1B3A6B]" id="filter-title">会議を選ぶ</h2>
        <div className="grid grid-cols-2 gap-3 text-sm font-medium text-[#4A5568] sm:grid-cols-[1fr_1.5fr_2fr]">
          <label className="min-w-0">開催年
            <select className={control} value={year} onChange={e => update("year", e.target.value)}>
              <option value="">すべての年</option>
              {years.map(value => <option key={value} value={value}>{value}年</option>)}
            </select>
          </label>
          <label className="min-w-0">会議の種類
            <select className={control} value={category} onChange={e => update("category", e.target.value)}>
              <option value="">すべて</option>
              {categories.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="col-span-2 min-w-0 sm:col-span-1">会議名
            <input className={control} type="search" placeholder="例　第1回定例会" value={name} onChange={e => update("name", e.target.value)} />
          </label>
        </div>
        {!!tags.length && !restricted && (
          <details className="mt-2 text-sm text-[#4A5568]" open={!!tag || undefined}>
            <summary className="cursor-pointer py-3 font-medium text-[#2A5298]">AIが整理したテーマで絞る{tag && `（${tag}）`}</summary>
            <label className="block max-w-sm">テーマのある会議だけが絞り込みの対象です。
              <select className={control} value={tag} onChange={e => update("tag", e.target.value)}>
                <option value="">指定しない</option>
                {tags.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </details>
        )}
      </section>

      <div id="minutes-list" className="scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 border-b border-[#CBD5E0] pb-2">
          <p className="text-sm tabular-nums text-[#4A5568]" role="status">{filtered.length}会議
            {pages > 1 && `のうち ${(page - 1) * PAGE_SIZE + 1}〜${(page - 1) * PAGE_SIZE + entries.length}件`}
          </p>
          {(year || category || tag || name) && <Link className={link} href={minutesBasePath} prefetch={false} scroll={false}>絞り込みを解除</Link>}
        </div>
        {!entries.length && <p className="rounded-lg border border-[#CBD5E0] bg-white p-5">条件に合う会議はありません。開催年や会議名を変えてお試しください。</p>}
        {years.map(value => {
          const meetings = entries.filter(item => item.year === value);
          if (!meetings.length) return null;
          return (
            <section key={value} className="mb-7">
              <h3 className="mb-3 border-l-4 border-[#F7C948] pl-3 text-lg font-bold tabular-nums text-[#1B3A6B]">{value ? `${value}年` : "開催年未確認"}</h3>
              <ul className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
                {meetings.map(item => {
                  const href = `${minutesBasePath}/${item.council_id}`;
                  const content = (
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="mb-1 text-sm tabular-nums text-[#4A5568]">{minutesDateLabel(item)}</p>
                        <p className="font-bold leading-relaxed text-[#1B3A6B]">{item.name}</p>
                        <p className="mt-1 flex flex-wrap gap-x-5 text-sm tabular-nums text-[#4A5568]">
                          <span>{item.category}</span>
                          {typeof item.schedule_count === "number" && Number.isInteger(item.schedule_count) && item.schedule_count >= 0 &&
                            <span>日程・資料 {item.schedule_count}件</span>}
                        </p>
                      </div>
                      {!restricted && <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[#2A5298]" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 5 7 7-7 7" /></svg>}
                    </div>
                  );
                  return (
                    <li key={item.council_id}>
                      {restricted
                        ? <div className="px-5 py-4">{content}</div>
                        : <Link href={href} prefetch={false} className="block px-5 py-4 hover:bg-[#F4F6F9] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2A5298]">{content}</Link>}
                      {!restricted && item.hasStructuredMinutes && (
                        <Link prefetch={false} href={`${href}/turns`} className={`${link} mx-5 mb-2`}>発言・質問項目別に読む（試験版）</Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {pages > 1 && <nav aria-label="会議一覧のページ" className="flex items-center justify-center gap-6 text-sm tabular-nums">
          <button className={`${link} disabled:opacity-40`} disabled={page <= 1} onClick={() => update("page", String(page - 1))}>← 前へ</button>
          <span>{page} / {pages} ページ</span>
          <button className={`${link} disabled:opacity-40`} disabled={page >= pages} onClick={() => update("page", String(page + 1))}>次へ →</button>
        </nav>}
      </div>
    </>
  );
}

export default function MinutesIndexClient(props: Props) {
  return <Suspense fallback={<p>会議一覧を読み込んでいます。</p>}><MinutesIndexInner {...props} /></Suspense>;
}
