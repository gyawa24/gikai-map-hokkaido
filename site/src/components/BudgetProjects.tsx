"use client";

import { useEffect, useMemo, useState } from "react";
import { compactForSearch } from "@/lib/searchNormalization.mjs";
import type { BudgetCollection } from "@/lib/budget-projects";
import BudgetProjectsItem from "./BudgetProjectsItem";

const control = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-3 py-2 text-base font-normal text-[#1A202C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";
const initial = { keyword: "", category: "", change: "", amount: "", discussions: false };
const pageSize = 10;
const ranges = [
  { label: "1,000万円未満", min: 0, max: 10_000 },
  { label: "1,000万円〜1億円未満", min: 10_000, max: 100_000 },
  { label: "1億円〜10億円未満", min: 100_000, max: 1_000_000 },
  { label: "10億円以上", min: 1_000_000, max: Infinity },
];

export default function BudgetProjects({ collection }: { collection: BudgetCollection }) {
  const { city, year, projects, links, fees } = collection;
  const [filters, setFilters] = useState(initial);
  const [limit, setLimit] = useState(pageSize);
  const [target, setTarget] = useState("");
  const categories = [...new Set(projects.map(item => item.category))];
  const index = useMemo(() => projects.map(item => ({
    item,
    text: [item.name, item.category, item.description, item.reason, ...item.keywords]
      .filter(Boolean).map(word => compactForSearch(word ?? "")).join(" "),
  })), [projects]);
  const words = filters.keyword.split(/\s+/).map(compactForSearch).filter(Boolean);
  const range = ranges.find(row => row.label === filters.amount);
  const matches = index.filter(({ item, text }) => {
    if (!words.every(word => text.includes(word))) return false;
    if (range && (item.amount < range.min || item.amount >= range.max)) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (filters.discussions && !links[item.id]?.items.length) return false;
    if (filters.change === "reason") return Boolean(item.reason);
    if (item.previous === null) return !filters.change;
    if (filters.change === "up") return item.amount > item.previous;
    if (filters.change === "down") return item.amount < item.previous;
    if (filters.change === "same") return item.amount === item.previous;
    return true;
  });

  // 2ページ目以降の項目も、共有リンクから直接開けるようにする。
  useEffect(() => {
    function readHash() {
      const hash = window.location.hash.slice(1);
      const position = projects.findIndex(item => hash === `project-${year}-${item.id}`);
      if (position < 0) {
        setTarget("");
        return;
      }
      setFilters(initial);
      setLimit(Math.ceil((position + 1) / pageSize) * pageSize);
      setTarget(hash);
    }
    const start = requestAnimationFrame(readHash);
    window.addEventListener("hashchange", readHash);
    return () => {
      cancelAnimationFrame(start);
      window.removeEventListener("hashchange", readHash);
    };
  }, [year, projects]);

  useEffect(() => {
    if (!target) return;
    const row = document.getElementById(target);
    if (row instanceof HTMLDetailsElement) {
      row.setAttribute("open", "");
      row.scrollIntoView({ block: "start" });
    }
  }, [target]);

  function update(next: Partial<typeof initial>) {
    setFilters({ ...filters, ...next });
    setLimit(pageSize);
    if (target) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setTarget("");
    }
  }

  return (
    <section id="projects" aria-labelledby="projects-title" className="mb-8 scroll-mt-4 tabular-nums">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="projects-title" className="border-l-4 border-[#F7C948] pl-3 text-xl font-bold text-[#1B3A6B]">
          事業から探す<span className="ml-2 inline-block text-sm font-medium">{year}年度当初</span>
        </h2>
        <a href="#originals" className={link}>予算書の原本を読む ↓</a>
      </div>
      <div role="search" aria-label="事業別予算" className="rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 pb-2 text-sm font-medium text-[#4A5568] sm:px-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1.4fr] lg:grid-cols-[1.7fr_1fr_1fr_1.4fr]">
          <label className="col-span-2 min-w-0 sm:col-span-3 lg:col-span-1">事業名・内容で検索
            <input type="search" className={control} value={filters.keyword} onChange={e => update({ keyword: e.target.value })}
              placeholder="例　給食、子育て、バス" />
          </label>
          <label className="min-w-0">分野
            <select className={control} value={filters.category} onChange={e => update({ category: e.target.value })}>
              <option value="">すべての分野</option>
              {categories.map(category => <option key={category}>{category}</option>)}
            </select>
          </label>
          <label className="min-w-0">前年度比
            <select className={control} value={filters.change} onChange={e => update({ change: e.target.value })}>
              <option value="">すべて</option>
              <option value="known">比較できる項目</option>
              <option value="up">増額</option>
              <option value="down">減額</option>
              <option value="same">同額</option>
              <option value="reason">増減理由あり</option>
            </select>
          </label>
          <label className="col-span-2 min-w-0 sm:col-span-1">当初予算額
            <select className={control} value={filters.amount} onChange={e => update({ amount: e.target.value })}>
              <option value="">すべての金額</option>
              {ranges.map(range => <option key={range.label}>{range.label}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[#1B3A6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              checked={filters.discussions} onChange={e => update({ discussions: e.target.checked })} />
            関連発言がある項目のみ
          </label>
          <button type="button" className={link} onClick={() => update(initial)}>条件を解除</button>
        </div>
      </div>
      <p className="mt-4 text-sm text-[#4A5568]">掲載は予算の一部です。科目の合計や事業の内訳を含むため、各項目の金額は合算できません。</p>
      <div className="my-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <p role="status" className="font-bold text-[#1B3A6B]">{matches.length}件<span className="ml-1 text-sm font-normal text-[#4A5568]">／ 掲載{projects.length}件</span></p>
        <p className="text-sm text-[#4A5568]">項目を開くと、内容・出典・関連発言を確認できます。</p>
      </div>
      {!matches.length ? (
        <div className="rounded-xl border border-[#CBD5E0] bg-white p-5">
          <p>条件に合う項目はありません。別の言葉で調べるか、予算書の原本を検索してください。</p>
          <a className={link} href="#originals">原本を選ぶ ↓</a>
        </div>
      ) : (
        <div className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
          {matches.slice(0, limit).map(({ item }) => (
            <BudgetProjectsItem key={item.id} item={item} city={city} year={year} discussion={links[item.id]}
              fees={fees?.projectId === item.id ? fees : undefined} />
          ))}
        </div>
      )}
      {matches.length > limit && (
        <button type="button" className="theme-button mt-3 w-full text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]"
          onClick={() => setLimit(count => count + pageSize)}>
          さらに{Math.min(pageSize, matches.length - limit)}件を表示（残り{matches.length - limit}件）
        </button>
      )}
    </section>
  );
}
