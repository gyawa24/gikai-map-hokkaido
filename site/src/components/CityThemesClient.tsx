"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

export type CityThemeMemberRow = {
  name: string;
  seat_number: number;
  faction: string;
  photo_url?: string;
  generated_topics?: string[];
  themes: string[];
};

type Props = {
  city: string;
  rows: CityThemeMemberRow[];
};

export default function CityThemesClient({ city, rows }: Props) {
  const params = useSearchParams();
  const selected = params.get("theme") ?? "";
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const theme of row.themes) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  const themes = [...counts.keys()].sort((a, b) => a.localeCompare(b, "ja"));
  const filtered = rows.filter((row) => !selected || row.themes.includes(selected))
    .sort((a, b) => a.seat_number - b.seat_number || a.name.localeCompare(b.name, "ja"));
  const path = `/${city}/themes`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <label className="flex max-w-full items-center gap-3 text-sm font-bold text-[#1B3A6B]">
          <span className="shrink-0">テーマ</span>
          <select
            className="theme-select min-w-0 px-3 text-base font-normal"
            value={selected}
            onChange={(event) => {
              const theme = event.target.value;
              window.history.replaceState(null, "", theme ? `${path}?theme=${encodeURIComponent(theme)}` : path);
            }}
          >
            <option value="">すべての議員</option>
            {selected && !counts.has(selected) && <option value={selected}>未登録のテーマ</option>}
            {themes.map((theme) => (
              <option key={theme} value={theme}>{theme}（{counts.get(theme)}名）</option>
            ))}
          </select>
        </label>
        <p role="status" className="text-sm tabular-nums text-[#4A5568]">{filtered.length}名（議席番号順）</p>
      </div>
      {filtered.length === 0 ? (
        <p className="rounded-lg border border-[#CBD5E0] bg-white p-6">該当する議員が見つかりません。</p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {filtered.map((row) => (
            <li key={row.seat_number} className="flex items-start gap-3 p-4 sm:gap-5 sm:p-5">
              {row.photo_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.photo_url} alt="" width={52} height={72} loading="lazy" decoding="async"
                  className="h-[72px] w-[52px] shrink-0 rounded border border-[#E2E8F0] object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm tabular-nums text-[#4A5568]">
                  {row.seat_number > 0 && <span className="mr-3">{row.seat_number}番</span>}
                  {row.faction}
                </p>
                <Link href={`/${city}/members/${row.seat_number}#activity`} prefetch={false}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 font-bold text-[#1B3A6B] hover:underline">
                  <span className="text-lg">{row.name}</span>
                  <span className="text-sm text-[#2A5298]">質問履歴 →</span>
                </Link>
                {!selected && !!row.generated_topics?.length && (
                  <p className="text-sm text-[#4A5568]">AI整理テーマ　{row.generated_topics.slice(0, 4).join("、")}</p>
                )}
                {!selected && (row.themes.length > 0 ? (
                  <details className="mt-1 text-sm text-[#2A5298]">
                    <summary className="cursor-pointer py-3">関連するテーマで絞り込む</summary>
                    <div className="flex flex-wrap gap-x-4">
                      {row.themes.map((theme) => (
                        <Link key={theme} prefetch={false} href={`${path}?theme=${encodeURIComponent(theme)}`} className="inline-flex min-h-11 items-center underline underline-offset-4">{theme}</Link>
                      ))}
                    </div>
                  </details>
                ) : <p className="text-sm text-[#4A5568]">このサイトでのテーマ分類はありません。</p>)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
