import Link from "next/link";
import { useId, useState } from "react";
import type { BudgetCollection, BudgetDiscussion, BudgetProject } from "@/lib/budget-projects";
import MinutesSourceLink from "./MinutesSourceLink";
import { useToast } from "./Toast";

const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";

function yen(thousands: number) {
  const oku = Math.floor(thousands / 100_000);
  const man = Math.floor(thousands / 10) % 10_000;
  const remainder = (thousands % 10) * 1_000;
  return [
    oku ? oku.toLocaleString("ja-JP") + "億" : "",
    man ? man.toLocaleString("ja-JP") + "万" : "",
    remainder || !thousands ? remainder.toLocaleString("ja-JP") : "",
  ].join("") + "円";
}

function change(amount: number, previous: number | null) {
  if (previous === null) return "前年度額は未掲載";
  const diff = amount - previous;
  if (!diff) return "前年度と同額";
  const value = yen(Math.abs(diff)) + (diff > 0 ? "増" : "減");
  if (!previous) return value;
  const percent = Math.abs(diff) / previous * 100;
  return value + "（" + (percent < 0.05 ? "0.1%未満" : percent.toFixed(1) + "%") + "）";
}

function Fees({ fees }: { fees: NonNullable<BudgetCollection["fees"]> }) {
  const name = useId();
  const [selected, setSelected] = useState(0);
  const group = fees.groups[selected];
  return (
    <fieldset className="mt-4 min-w-0 rounded-lg border border-[#CBD5E0] p-3">
      <legend className="px-1 font-bold text-[#1B3A6B]">{fees.title}</legend>
      <p className="mb-2 text-sm text-[#4A5568]">{fees.year}年度の学年別の負担額</p>
      <div className="flex flex-wrap gap-1">
        {fees.groups.map((option, index) => (
          <label className="grow cursor-pointer" key={option.name}>
            <input type="radio" className="peer sr-only" name={name} checked={selected === index} onChange={() => setSelected(index)} />
            <span className="flex min-h-11 items-center justify-center rounded-lg border border-[#CBD5E0] px-1 text-sm font-semibold text-[#1B3A6B] hover:bg-[#E8EEF7] peer-checked:bg-[#1B3A6B] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-[#2A5298]">
              {option.name}
            </span>
          </label>
        ))}
      </div>
      <dl className="my-2 divide-y divide-[#E2E8F0] text-sm" aria-live="polite" aria-atomic="true">
        <div className="flex items-center justify-between gap-2 py-1 font-bold text-[#1B3A6B]"><dt>保護者負担</dt><dd className="text-xl">{group.parent}{fees.unit}</dd></div>
        <div className="flex justify-between gap-2 py-1"><dt>国・道の交付金</dt><dd>{group.grant.join("〜")}{fees.unit}</dd></div>
        <div className="flex justify-between gap-2 py-1"><dt>市の補てん</dt><dd>{group.municipal.join("〜")}{fees.unit}</dd></div>
        <div className="flex justify-between gap-2 py-1 font-semibold"><dt>食材費の合計</dt><dd>{group.total}{fees.unit}</dd></div>
      </dl>
      <p className="text-sm text-[#4A5568]">{fees.note}</p>
      <div className="flex flex-wrap gap-x-3">{fees.sources.map(source => <MinutesSourceLink key={source.url} source={source} />)}</div>
    </fieldset>
  );
}

function Discussion({ city, year, discussion }: { city: string; year: number; discussion: BudgetDiscussion }) {
  const { items, query } = discussion;
  const search = "/search?" + new URLSearchParams({ q: query, city, source: "minutes" });
  return (
    <div className="min-w-0">
      <h3 className="mb-2 font-bold text-[#1B3A6B]">議会の質問・答弁</h3>
      {items.length ? (
        <>
          <p className="text-sm text-[#4A5568]">
            {year}年の収録分から「{query}」を含む質問と答弁を新しい順に各2件まで自動抽出。質問と答弁の対応や、予算との因果関係は示していません。
          </p>
          <ul className="mt-2 divide-y divide-[#E2E8F0]">
            {items.map(item => (
              <li key={item.href}>
                <Link href={item.href} prefetch={false} className="block rounded py-2 text-sm text-[#2A5298] hover:bg-[#E8EEF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                    <span className="rounded bg-[#E8EEF7] px-2 py-0.5 text-xs">{item.role}</span>
                    {item.speaker}<span aria-hidden="true">→</span>
                  </span>
                  <span className="mt-1 block text-[#4A5568]"><time dateTime={item.date}>{item.date.replaceAll("-", "/")}</time>　{item.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-[#4A5568]">{year}年の収録分から発言を特定できませんでした。別の年も含めて検索できます。</p>
      )}
      <Link className={link} href={search} prefetch={false}>「{query}」を議事録で検索 →</Link>
    </div>
  );
}

type Props = {
  city: string;
  year: number;
  item: BudgetProject;
  discussion?: BudgetDiscussion;
  fees?: BudgetCollection["fees"];
};

export default function BudgetProjectsItem({ city, year, item, discussion, fees }: Props) {
  const toast = useToast();
  const id = `project-${year}-${item.id}`;
  const changeLabel = change(item.amount, item.previous);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin + window.location.pathname + "#" + id);
      toast.show("この項目のリンクをコピーしました");
    } catch {
      window.location.hash = id;
      toast.show("アドレス欄のリンクをコピーしてください", "info");
    }
  }

  return (
    <details id={id} className="group scroll-mt-4 open:border-l-4 open:border-l-[#F7C948]">
      <summary className="flex list-none items-center gap-3 px-4 py-4 transition-colors group-open:bg-[#E8EEF7] hover:bg-[#E8EEF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2A5298] sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-2 sm:grid-cols-[1fr_auto]">
          <span className="min-w-0">
            <span className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#4A5568]">
              <span className="rounded border border-[#CBD5E0] bg-[#F4F6F9] px-2 py-0.5 text-xs font-medium">{item.category}</span>
              {item.scope === "目" ? "予算科目の合計" : item.scope}
              {fees && <span className="font-semibold text-[#2A5298]">学年別の負担額あり</span>}
              {!!discussion?.items.length && <span className="text-[#2A5298]">関連発言あり</span>}
            </span>
            <span className="block text-lg font-bold leading-snug text-[#1A202C]">{item.name}</span>
          </span>
          <span className="sm:text-right">
            <span className="block text-lg font-bold leading-snug text-[#1B3A6B]">{yen(item.amount)}</span>
            <span className="block text-sm text-[#4A5568]">{changeLabel}</span>
          </span>
        </span>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="h-5 w-5 shrink-0 text-[#2A5298] group-open:rotate-180"><path d="M4 7l6 6 6-6"/></svg>
      </summary>
      <div className="grid gap-4 p-4 [overflow-wrap:anywhere] sm:grid-cols-2 sm:gap-6 sm:p-5">
        <div className="min-w-0">
          <h3 className="mb-2 font-bold text-[#1B3A6B]">予算の内容</h3>
          <p className="leading-relaxed">{item.description}</p>
          <dl className="my-3 rounded-lg bg-[#F4F6F9] px-3 py-2 text-sm">
            <div className="flex flex-wrap justify-between gap-x-2 py-1"><dt>{year}年度当初</dt><dd className="font-semibold">{yen(item.amount)}</dd></div>
            <div className="flex flex-wrap justify-between gap-x-2 py-1"><dt>{year - 1}年度当初</dt><dd>{item.previous === null ? "未掲載" : yen(item.previous)}</dd></div>
            {item.previous !== null && <div className="flex flex-wrap justify-between gap-x-2 border-t border-[#CBD5E0] py-1"><dt>前年度比</dt><dd>{changeLabel}</dd></div>}
          </dl>
          {item.reason && <><h3 className="mb-1 font-bold text-[#1B3A6B]">増減の理由</h3><p className="leading-relaxed">{item.reason}</p></>}
          {!item.reason && item.previous !== null && item.previous !== item.amount && (
            <p className="text-sm text-[#4A5568]">この項目の増減理由は未掲載です。</p>
          )}
          <h3 className="mt-3 font-bold text-[#1B3A6B]">公式資料で確認</h3>
          <ul>{item.sources.map(source => <li key={source.url + source.label}><MinutesSourceLink source={source} /></li>)}</ul>
          {fees && <Fees fees={fees} />}
        </div>
        {discussion && <Discussion discussion={discussion} year={year} city={city} />}
        <div className="border-t border-[#E2E8F0] sm:col-span-2">
          <button type="button" className={link} onClick={copyLink}>この項目のリンクをコピー</button>
        </div>
      </div>
    </details>
  );
}
