"use client";

import { useState, type ReactNode } from "react";

type HistoryRow = {
  id: string;
  year: string;
  kind: string;
  source: string;
  content: ReactNode;
};

const options = { year: "すべての年", kind: "すべての質問種別", source: "すべての資料" };
const defaults = { year: "", kind: "", source: "" };

export default function HistoryFilter({ rows }: { rows: HistoryRow[] }) {
  const [filters, setFilters] = useState(defaults);
  const keys = Object.keys(options) as (keyof typeof options)[];
  const filtered = rows.filter(row => keys.every(key => !filters[key] || filters[key] === row[key]));
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-[#4A5568]" data-no-print="true">
        {keys.map(key => {
          const choices = [...new Set(rows.map(row => row[key]))];
          return choices.length > 1 && (
            <select key={key} value={filters[key]} aria-label={options[key].replace("すべての", "") + "で絞り込む"}
              onChange={event => setFilters({ ...filters, [key]: event.target.value })}
              className="min-h-11 max-w-full rounded-lg border border-[#CBD5E0] bg-white px-2 text-base text-[#1A202C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
              <option value="">{options[key]}</option>
              {choices.map(label => <option key={label} value={label}>{label}</option>)}
            </select>
          );
        })}
        <span role="status" className="tabular-nums">{filtered.length}件（新しい順）</span>
        {Object.values(filters).some(Boolean) && (
          <button type="button" onClick={() => setFilters(defaults)}
            className="min-h-11 rounded px-1 text-[#2A5298] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
            条件をリセット
          </button>
        )}
      </div>
      {filtered.length ? (
        <ol className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {filtered.map(row => <li key={row.id} className="px-4 pt-4 pb-2 sm:px-6">{row.content}</li>)}
        </ol>
      ) : <p className="rounded-lg border border-[#CBD5E0] bg-white p-4 text-[#4A5568]">条件に合う記録がありません。</p>}
    </>
  );
}
