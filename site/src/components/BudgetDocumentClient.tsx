"use client";

import { useMemo, useState } from "react";
import type { BudgetPage } from "@/lib/budgets";

type MatchMode = "normal" | "fuzzy" | "exact";

const MATCH_MODE_OPTIONS: { value: MatchMode; label: string; description: string }[] = [
  {
    value: "normal",
    label: "標準",
    description: "空白・全角半角・カナ・数字のカンマを吸収",
  },
  {
    value: "fuzzy",
    label: "表記ゆれ",
    description: "標準検索にOCR誤認識の補正を追加",
  },
  {
    value: "exact",
    label: "完全一致",
    description: "入力した文字をそのまま検索",
  },
];

function applyOcrCorrections(text: string): string {
  return text
    .replace(/贄/g, "費")
    .replace(/士木|上木/g, "土木")
    .replace(/舟几又/g, "一般")
    .replace(/云/g, "会")
    .replace(/硲目理|応呂理|呂理/g, "管理")
    .replace(/冗士払/g, "売払");
}

function normalizeForSearch(text: string, mode: MatchMode): string {
  if (mode === "exact") return text;
  const normalized = text
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[,，]/g, "")
    .replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .toLowerCase();
  return mode === "fuzzy" ? applyOcrCorrections(normalized) : normalized;
}

function tokenize(query: string, mode: MatchMode): string[] {
  if (mode === "exact") return query.trim() ? [query] : [];
  return query
    .trim()
    .split(/\s+/)
    .map((token) => normalizeForSearch(token, mode))
    .filter(Boolean);
}

function lineMatches(line: string, tokens: string[], mode: MatchMode): boolean {
  const haystack = normalizeForSearch(line, mode);
  return tokens.every((token) => haystack.includes(token));
}

function buildSnippet(page: BudgetPage, tokens: string[], mode: MatchMode): string {
  if (tokens.length === 0) return page.preview;
  const lines = page.text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const hit = lines.find((line) => lineMatches(line, tokens, mode));
  return (hit ?? page.preview).replace(/\s+/g, " ").trim().slice(0, 180);
}

function Highlight({ text, tokens, mode }: { text: string; tokens: string[]; mode: MatchMode }) {
  if (tokens.length === 0) return <>{text}</>;
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // OCRの字間や桁区切りは、原文を保ったまま一致範囲に含める。
  const pattern = tokens.map((token) => {
    if (mode === "exact") return escape(token);
    return Array.from(token, (char) =>
      /[ぁ-ゖ]/.test(char) ? `[${char}${String.fromCharCode(char.charCodeAt(0) + 0x60)}]` : escape(char)
    ).join("[\\s,，]*");
  }).join("|");
  const parts = text.split(new RegExp(`(${pattern})`, mode === "exact" ? "g" : "gi"));
  return (
    <>
      {parts.map((part, index) =>
        index % 2 ? (
          <mark key={`${part}-${index}`} className="rounded bg-[#FFF3BF] px-0.5 text-[#1A202C]">
            {part}
          </mark>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        )
      )}
    </>
  );
}

const BUDGET_SECTION_LABELS = [
  "議会費",
  "総務費",
  "民生費",
  "衛生費",
  "労働費",
  "農林水産業費",
  "商工費",
  "土木費",
  "消防費",
  "教育費",
  "公債費",
  "諸支出金",
  "職員費",
  "予備費",
  "歳入",
  "歳出",
  "目次",
];

function normalizeBudgetLabelText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/贄/g, "費")
    .replace(/上木/g, "土木")
    .replace(/舟几又/g, "一般");
}

function getBudgetSectionLabel(page: BudgetPage): string | null {
  if (page.toc_label) return page.toc_label;

  const footer = normalizeBudgetLabelText(page.text.slice(-1600));
  const footerLabel = BUDGET_SECTION_LABELS.find((label) => footer.includes(label));
  if (footerLabel) return footerLabel;

  const summary = normalizeBudgetLabelText(`${page.title}${page.preview}`);
  return BUDGET_SECTION_LABELS.find((label) => summary.includes(label)) ?? null;
}

export default function BudgetDocumentClient({
  pages, pageCount, sourceHref,
}: {
  pages: BudgetPage[];
  pageCount: number;
  sourceHref?: string;
}) {
  const [query, setQuery] = useState("");
  const [matchMode, setMatchMode] = useState<MatchMode>("normal");
  const [manualPage, setManualPage] = useState<number | null>(null);
  const [zoom, setZoom] = useState(100);
  const [imageError, setImageError] = useState<string>();
  const tokens = useMemo(() => tokenize(query, matchMode), [query, matchMode]);
  const sections = useMemo(() => pages.filter((page, i) =>
    page.toc_label && page.toc_label !== pages[i - 1]?.toc_label
  ), [pages]);

  const searchText = useMemo(() => pages.map((page) =>
    normalizeForSearch(`${page.title}\n${page.preview}\n${page.text}`, matchMode)
  ), [pages, matchMode]);

  const examples = useMemo(() =>
    ["給食", "除雪", "家庭ごみ", "保育", "公園", "道路", "消防"]
      .filter((term) => searchText.some((text) => text.includes(term))).slice(0, 5),
  [searchText]);

  const results = useMemo(() => {
    if (!tokens.length) return [];
    return pages.filter((_, i) => tokens.every((token) => searchText[i].includes(token)));
  }, [pages, tokens, searchText]);

  const selected = pages.find((page) => page.page === manualPage) ?? results[0] ?? pages[0];
  if (!selected) return <p className="text-[#4A5568]">ページを読み込めませんでした。</p>;
  const resultIndex = results.findIndex((page) => page.page === selected.page);
  const sectionLabel = getBudgetSectionLabel(selected);
  const matchModeDescription = MATCH_MODE_OPTIONS.find((option) => option.value === matchMode)?.description;

  function updateQuery(value: string) {
    setQuery(value);
    setManualPage(null);
  }

  function goToPage(value: number) {
    if (Number.isInteger(value) && value >= 1 && value <= pageCount) setManualPage(value);
  }

  const control = "min-h-11 min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-3 text-base text-[#1B3A6B] focus-visible:ring-2 focus-visible:ring-[#2A5298]";
  const action = "min-h-11 rounded-lg border border-[#CBD5E0] bg-white px-3 text-sm font-semibold text-[#1B3A6B] hover:bg-[#E8EEF7] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[#2A5298]";

  return (
    <div className="min-w-0 space-y-4">
      <section className="rounded-xl border border-[#CBD5E0] bg-white p-4" aria-label="予算書の検索と目次">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1 text-sm font-semibold text-[#1B3A6B]">
            予算書内を検索
            <input
              id="budget-search"
              type="search"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="探したい言葉を入力"
              maxLength={128}
              className={`${control} w-full font-normal`}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-[#1B3A6B]">
            検索方法
            <select
              className={`${control} font-normal`}
              aria-describedby="mode-hint"
              value={matchMode}
              onChange={(event) => { setMatchMode(event.target.value as MatchMode); setManualPage(null); }}
            >
              {MATCH_MODE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {sections.length > 0 && (
            <label className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1 text-sm font-semibold text-[#1B3A6B]">
              目次
              <select value="" className={`${control} w-full font-normal`} onChange={(event) => goToPage(Number(event.target.value))}>
                <option value="" disabled>項目へ移動</option>
                {sections.map((page) => <option key={page.page} value={page.page}>{page.page}　{page.toc_label}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className="mt-2 text-sm text-[#4A5568]" id="mode-hint">{matchModeDescription}</p>
        {tokens.length ? (
          <div className="mt-3 border-t border-[#E2E8F0] pt-3">
            <p role="status" className="mb-1 text-sm font-semibold text-[#1B3A6B] tabular-nums">
              {results.length
                ? `${results.length}ページに一致${resultIndex < 0 ? "（表示中のページは対象外）" : ""}`
                : "一致するページがありません。別の語句や「表記ゆれ」をお試しください。"}
            </p>
            {results.length > 0 && (
              <select
                className={`${control} w-full`}
                aria-label="一致したページに移動"
                value={resultIndex < 0 ? "" : selected.page}
                onChange={(event) => goToPage(Number(event.target.value))}
              >
                <option value="" disabled>一致したページに移動</option>
                {results.map((page) => (
                  <option key={page.page} value={page.page}>
                    {page.page}ページ　{getBudgetSectionLabel(page) ?? page.title.slice(0, 30)}
                  </option>
                ))}
              </select>
            )}
            {resultIndex >= 0 && (
              <p className="mt-2 text-sm text-[#4A5568] [overflow-wrap:anywhere]">
                <Highlight text={buildSnippet(selected, tokens, matchMode)} tokens={tokens} mode={matchMode} />
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-4">
            {examples.map((example) => (
              <button type="button" className="min-h-11 min-w-11 text-sm text-[#2A5298] underline underline-offset-4" key={example} onClick={() => updateQuery(example)}>
                {example}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-[#CBD5E0] bg-white" aria-label="予算書の原本">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
          <h2 className="text-base font-semibold text-[#1B3A6B] tabular-nums" aria-live="polite">
            {selected.page} / {pageCount} ページ{sectionLabel && ` ・ ${sectionLabel}`}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button className={action} type="button" disabled={selected.page <= 1} onClick={() => goToPage(selected.page - 1)}>前へ</button>
            <form className="flex items-center gap-2" onSubmit={(event) => {
              event.preventDefault();
              goToPage(Number(new FormData(event.currentTarget).get("page")));
            }}>
              <input key={selected.page} name="page" aria-label="移動先のページ番号" type="number" min={1} max={pageCount} required defaultValue={selected.page} className="min-h-11 w-16 rounded-lg border border-[#CBD5E0] bg-white px-1 text-center text-base tabular-nums text-[#1B3A6B] focus-visible:ring-2 focus-visible:ring-[#2A5298]" />
              <button className={action} type="submit">移動</button>
            </form>
            <button className={action} type="button" disabled={selected.page >= pageCount} onClick={() => goToPage(selected.page + 1)}>次へ</button>
            <label className="inline-flex items-center gap-2 text-sm text-[#4A5568]">
              倍率
              <select value={zoom} className={control} onChange={(event) => setZoom(Number(event.target.value))}>
                {[90, 100, 110, 130, 150, 200, 300].map((value) => <option key={value} value={value}>{value}%</option>)}
              </select>
            </label>
          </div>
        </div>
        <div key={selected.page} className="max-h-[56rem] overflow-auto bg-[#E8EEF7] p-2 sm:p-4">
          {selected.image && imageError !== selected.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- 原本の事前生成画像をそのまま表示する。
            <img src={selected.image} alt={`${selected.page}ページの原本画像`} className="mx-auto h-auto max-w-none bg-white" style={{ width: `${zoom}%` }} onError={() => setImageError(selected.image)} />
          ) : (
            <div className="rounded-lg bg-white p-5 text-[#4A5568]">
              {selected.image ? "原本画像を読み込めませんでした。" : "原本画像は準備中です。"}
              {selected.image && <button type="button" className="ml-2 min-h-11 text-[#2A5298] underline" onClick={() => setImageError(undefined)}>再読み込み</button>}
              {sourceHref && <a className="ml-2 inline-flex min-h-11 items-center text-[#2A5298] underline" href={sourceHref} target="_blank" rel="noopener noreferrer">公式資料を開く ↗</a>}
            </div>
          )}
        </div>
        <details className="px-4 py-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-[#2A5298]">OCRテキストを見る</summary>
          <pre className="mb-2 max-h-[26rem] overflow-auto whitespace-pre rounded-lg bg-[#F4F6F9] p-4 text-sm leading-relaxed text-[#1A202C]">
            <Highlight text={selected.text || "このページには読み取りテキストがありません。"} tokens={tokens} mode={matchMode} />
          </pre>
        </details>
      </section>
    </div>
  );
}
