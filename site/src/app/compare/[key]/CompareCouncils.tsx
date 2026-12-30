"use client";

import { useSyncExternalStore } from "react";
import MinutesSourceLink from "@/components/MinutesSourceLink";
import type { summarizeComparison } from "@/lib/comparison.mjs";

type Council = {
  slug:string; name:string;
  source:{label:string; notice:string} | null;
  periods:ReturnType<typeof summarizeComparison>;
};

const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4";
const subscribe = (onChange:()=>void) => {
  window.addEventListener("hashchange",onChange);
  return () => window.removeEventListener("hashchange",onChange);
};
const hash = () => location.hash;
const empty = () => "";

// 比較条件は共有できるようフラグメントに保存。絞り込み時の再取得は不要。
export default function CompareCouncils({items, topicKey, forms}:{items:Council[]; topicKey:string; forms:string[]}) {
  const params = new URLSearchParams(useSyncExternalStore(subscribe,hash,empty).slice(1));
  const years = Array.from(new Set<string>(items.flatMap(c => c.periods.map(p => p.year)))).filter(y => y !== "all").sort().reverse();
  const rawYear = params.get("year");
  const year = rawYear && years.includes(rawYear) ? rawYear : "all";
  const selected = items.map(c => c.slug).filter(slug => params.has(slug));
  const shown = selected.length ? items.filter(c => selected.includes(c.slug)) : items;
  function change(nextYear:string, next:string[]) {
    const updated = new URLSearchParams();
    if (nextYear !== "all") updated.set("year", nextYear);
    next.forEach(slug => updated.set(slug,"1"));
    const value = updated.toString();
    history.replaceState(history.state,"",location.pathname + location.search + (value ? "#" + value : ""));
    window.dispatchEvent(new Event("hashchange"));
  }
  const highlight = new RegExp("(" + forms.join("|") + ")", "gu");
  return <>
    <section className="my-5 rounded-xl bg-[#E8EEF7] p-4 text-[#1B3A6B]" aria-label="比較条件">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label className="flex items-center gap-3 font-bold">開催年
          <select value={year} onChange={e => change(e.target.value,selected)} className="min-h-11 rounded-lg border border-[#718096] bg-white px-3">
            <option value="all">全期間</option>
            {years.map(y => <option key={y} value={y}>{y}年</option>)}
          </select>
        </label>
        <button type="button" className={link} onClick={() => change("all",[])}>条件をリセット</button>
      </div>
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer py-2 font-bold">議会を選ぶ（複数選択可）</summary>
        <fieldset className="grid grid-cols-2 gap-x-3 sm:grid-cols-3 lg:grid-cols-4">
          <legend className="sr-only">比較する議会</legend>
          {items.map(c => <label key={c.slug} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-[#1B3A6B]" checked={selected.includes(c.slug)}
              onChange={e => change(year,e.target.checked ? [...selected,c.slug] : selected.filter(s => s !== c.slug))}/>
            {c.name}
          </label>)}
        </fieldset>
        <button type="button" className={link} onClick={() => change(year,[])}>全議会を表示</button>
      </details>
      <p aria-live="polite" className="text-sm leading-6">
        {year === "all" ? "全期間" : year + "年"}　{selected.length ? shown.map(c => c.name).join("・") : "全" + items.length + "議会"}
        <span className="block text-[#4A5568]">条件を選んだ後のURLで同じ比較を共有できます。</span>
      </p>
    </section>
    <div className="grid items-start gap-4 md:grid-cols-2">
      {shown.map(c => {
        const p = c.periods.find(x => x.year === year);
        const r = p?.example;
        const base = "/" + c.slug + "/minutes";
        return <article className="rounded-xl border border-[#CBD5E0] bg-white p-4" key={c.slug}>
          <h2 className="border-l-4 border-[#F7C948] pl-3 text-lg font-bold text-[#1B3A6B]">{c.name}</h2>
          {p && r ? <>
            <p className="mt-3 text-sm text-[#4A5568]"><strong className="text-[#1B3A6B]">{p.count.toLocaleString("ja-JP")}件・{p.days}日分</strong>
              <span className="block text-xs leading-6 tabular-nums">{p.first}{p.last !== p.first && " 〜 " + p.last}</span>
            </p>
            <p className="mt-2 text-sm leading-6 text-[#4A5568]"><time dateTime={r.date}>{r.date}</time>　{r.meeting}</p>
            <p className="mt-1 font-bold text-[#1B3A6B]">{r.kind}　{r.speaker}</p>
            <blockquote className="my-2 leading-7 text-[#2D3748]">
              {r.quote.split(highlight).map((s:string,i:number) => i%2 ? <mark key={i} className="bg-[#FFF1B8]">{s}</mark> : s)}
            </blockquote>
            {c.source && <p className="mt-2 text-xs leading-5 text-[#4A5568]">{c.source.notice}</p>}
            {r.sourceUrl && c.source ? <MinutesSourceLink source={{url:r.sourceUrl,label:c.source.label}}/> :
              <a className={link} href={base + "/" + r.id + "/records/" + r.part + "#minute-" + r.schedule + "-" + r.minute}>この発言の前後を原文で読む →</a>}
          </> : <p className="my-4 text-[#4A5568]">{year}年の収録分には該当する発言がありません。</p>}
          <div className="mt-1 border-t border-[#E2E8F0]">
            <a className={link} href={base + "/topics/" + topicKey}>{c.name}の該当発言を全期間で見る →</a>
          </div>
        </article>;
      })}
    </div>
  </>;
}
