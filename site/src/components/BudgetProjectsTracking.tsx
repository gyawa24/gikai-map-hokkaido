import type { BudgetRecord, BudgetYear } from "@/lib/budget-projects";
import MinutesSourceLink from "./MinutesSourceLink";

export function yen(value: number) {
  const oku = Math.floor(value / 100_000_000);
  const man = Math.floor(value / 10_000) % 10_000;
  const remainder = value % 10_000;
  return [
    oku ? oku.toLocaleString("ja-JP") + "億" : "",
    man ? man.toLocaleString("ja-JP") + "万" : "",
    remainder || !value ? remainder.toLocaleString("ja-JP") : "",
  ].join("") + "円";
}

function hasAmount(row: BudgetRecord) {
  return (row.settlement?.year === row.year && row.settlement.amendmentTotalYen != null)
    || row.amendments.some(item => item.kind === "amount" && item.deltaYen != null);
}

function hasSettlement(row: BudgetRecord) {
  return row.settlement?.year === row.year && row.settlement.spentYen != null;
}

export function coverage(rows: BudgetRecord[] = []) {
  return {
    all: true,
    amended: rows.some(hasAmount),
    settled: rows.some(hasSettlement),
    // 別の年度で見つかった補正と決算はひと続きの記録に数えない。
    complete: rows.some(row => row.initialYen != null && hasAmount(row) && hasSettlement(row)),
  };
}

function changeText(value: number) {
  return value === 0 ? "0円（増減なし）" : yen(Math.abs(value)) + (value > 0 ? "増" : "減");
}

function Amendment({ item }: { item: BudgetRecord["amendments"][number] }) {
  const { deltaYen, beforeYen, afterYen } = item;
  const change = item.kind === "funding" ? "財源内訳のみ変更"
    : item.kind === "listed" && item.listedYen != null ? "掲載額 " + yen(item.listedYen)
    : deltaYen == null ? "増減額は未確認"
    : changeText(deltaYen);
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <p className="flex flex-wrap justify-between gap-x-2">
        <span>第{item.number}回（議案第{item.bill}号）</span>
        <strong className="text-[#1B3A6B]">{change}</strong>
      </p>
      {item.kind === "amount" && (beforeYen != null || afterYen != null) && (
        <p className="flex flex-wrap gap-x-3 text-[#4A5568]">
          {beforeYen != null && <span>補正前 {yen(beforeYen)}</span>}
          {afterYen != null && <span>補正後 {yen(afterYen)}</span>}
        </p>
      )}
      {item.note && <p>{item.note}</p>}
      <div className="flex flex-wrap gap-x-3">
        {item.sources.map(source => <MinutesSourceLink key={source.url} source={source} />)}
        {item.vote && <MinutesSourceLink source={item.vote} />}
      </div>
    </li>
  );
}

function Year({ year, row }: { year: BudgetYear; row: BudgetRecord }) {
  const settlement = hasSettlement(row) ? row.settlement : undefined;
  return (
    <section className="min-w-0 rounded-lg border border-[#CBD5E0] text-sm">
      <h4 className="rounded-t-lg bg-[#E8EEF7] px-3 py-2 text-base font-bold text-[#1B3A6B]">{year.year}年度</h4>
      <dl className="divide-y divide-[#E2E8F0] px-3">
        <div className="flex flex-wrap justify-between gap-x-2 pt-3">
          <dt className="font-bold">当初予算</dt>
          <dd className="font-semibold text-[#1B3A6B]">{row.initialYen == null ? "事業額は未確認" : yen(row.initialYen)}</dd>
          <dd className="flex w-full flex-wrap gap-x-3">
            <MinutesSourceLink source={{ url: year.budgetUrl, label: "市の予算資料一覧" }} />
            {year.vote && <MinutesSourceLink source={year.vote} />}
          </dd>
        </div>
        <div className="py-3">
          <dt className="font-bold">補正予算</dt>
          <dd className="mt-1">
            {settlement?.amendmentTotalYen != null && (
              <p className="flex flex-wrap justify-between gap-x-2">
                年間の補正額（決算書）
                <strong className="text-[#1B3A6B]">{changeText(settlement.amendmentTotalYen)}</strong>
              </p>
            )}
            {row.amendments.length > 0 && (
              <>
                {settlement?.amendmentTotalYen != null && <p className="my-1 text-[#4A5568]">年間額のうち、資料で確認できた内訳</p>}
                <ul className="divide-y divide-[#E2E8F0]">
                  {row.amendments.map(item => <Amendment key={item.number} item={item} />)}
                </ul>
              </>
            )}
            {!hasAmount(row) && !row.amendments.some(item => item.kind === "listed") && <p className="text-[#4A5568]">
              {row.amendments.some(item => item.kind === "funding")
                ? "財源内訳の変更は事業費の増減に含めていません。"
                : "この項目の補正額は未確認です。"}
            </p>}
          </dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2 py-3">
          <dt className="font-bold">決算額</dt>
          {settlement ? (
            <>
              <dd className="font-bold text-[#1B3A6B]">{yen(settlement.spentYen)}</dd>
              <dd className="w-full">
                <p className="text-[#4A5568]">{settlement.sourceType === "evaluation" ? "事後評価表の決算額（千円単位）" : "決算書の支出済額"}</p>
                {settlement.finalBudgetYen != null && <p>予算現額 {yen(settlement.finalBudgetYen)}</p>}
                {settlement.incomingYen != null && <p>前年度からの繰越額 {yen(settlement.incomingYen)}</p>}
                {settlement.carryoverYen != null && <p>翌年度繰越額 {yen(settlement.carryoverYen)}</p>}
                {settlement.note && <p>{settlement.note}</p>}
                <div className="flex flex-wrap gap-x-3">
                  {settlement.sources.map(source => <MinutesSourceLink key={source.url} source={source} />)}
                  {year.settlementVote && <MinutesSourceLink source={year.settlementVote} />}
                </div>
              </dd>
            </>
          ) : (
            <dd className="text-[#4A5568]">
              {year.settlementUrl ? (
                <>
                  <p>この項目の決算額は未確認です。</p>
                  <div className="flex flex-wrap gap-x-3">
                    <MinutesSourceLink source={{ url: year.settlementUrl, label: "市の決算資料を見る" }} />
                    {year.settlementVote && <MinutesSourceLink source={year.settlementVote} />}
                  </div>
                </>
              ) : "決算資料の掲載待ち"}
            </dd>
          )}
        </div>
      </dl>
    </section>
  );
}

export default function BudgetProjectsTracking({ years, rows }: { years: BudgetYear[]; rows: BudgetRecord[] }) {
  return (
    <section className="min-w-0 sm:col-span-2">
      <h3 className="font-bold text-[#1B3A6B]">当初予算から決算まで</h3>
      <p className="mb-3 mt-1 text-sm text-[#4A5568]">
        事業別に確認できた補正を掲載しています。未確認は0円を意味しません。繰越や流用により、当初予算と補正額の合計が予算現額と異なる場合があります。
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {years.map(year => {
          const row = rows.find(entry => entry.year === year.year);
          return row && <Year key={row.year} year={year} row={row} />;
        })}
      </div>
    </section>
  );
}
