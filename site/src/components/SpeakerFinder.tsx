"use client";

import { useEffect, useState } from "react";
import { findSpeeches } from "@/lib/findSpeeches.mjs";
import { minutesDateLabel } from "@/lib/minutesIndexPresentation";
import { safeMinutesSourceUrl } from "@/lib/minutesSource";
import { MAX_SEARCH_QUERY_INPUT_LENGTH } from "@/lib/searchQueryLimits.mjs";
import MinutesSourceLink from "./MinutesSourceLink";

type Filters = { speaker: string; q: string; meeting: string; schedule: string; op: "and" | "or" };
type Props = { city: string; rawBase: string; sourceLabel: string; scopeLabel: string; initial: Filters };
type Results = {
  rows: Array<{
    title: string; date: string; meeting: string; url: string;
    id: number; schedule: number; start: number; excerpt: string;
  }>;
  failed: number;
};

const PAGE_SIZE = 16;
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]";
const modes = { and: "すべての語を含む", or: "いずれかの語を含む" };

function trimmed(filters: Filters): Filters {
  return { ...filters, speaker: filters.speaker.trim(), q: filters.q.trim() };
}

function tooLong({ q, speaker }: Filters) {
  return Math.max(q.length, speaker.length) > MAX_SEARCH_QUERY_INPUT_LENGTH;
}

function highlight(text: string, query: string) {
  if (!query) return text;
  const pattern = query.split(/\s+/u).sort((a, b) => b.length - a.length)
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp("(" + pattern + ")", "giu")).map((part, i) =>
    i % 2 ? <mark key={i} className="bg-[#FFEC9E] text-inherit">{part}</mark> : part
  );
}

export default function SpeakerFinder({ city, rawBase, sourceLabel, scopeLabel, initial }: Props) {
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(() => trimmed(initial));
  const [response, setResponse] = useState<{ filters: Filters; result: Results | null }>();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const active = Boolean(filters.speaker || filters.q) && !tooLong(filters);
  const result = response?.filters === filters ? response.result : undefined;
  const loading = active && result === undefined;
  const count = result?.rows.length ?? 0;
  const scoped = Boolean(filters.meeting || filters.schedule);

  // 入力途中の文字は検索にも強調表示にも使わず、確定した条件の結果だけを表示する。
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const data = await findSpeeches({ city, rawBase, ...filters }, signal);
        if (!signal.aborted) setResponse({ filters, result: data });
      } catch {
        if (!signal.aborted) setResponse({ filters, result: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [active, city, filters, rawBase]);

  function submit(values: Filters) {
    const next = trimmed(values);
    setDraft(next);
    setFilters(next);
    setLimit(PAGE_SIZE);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (value && !(key === "op" && value === "and")) params.set(key, value);
    }
    window.history.replaceState(null, "", `/${city}/minutes/speakers${params.size ? "?" + params.toString() : ""}`);
  }

  return (
    <div className="[overflow-wrap:anywhere]">
      <form role="search" aria-label="発言の検索" className="theme-panel mb-5 p-4 sm:p-5"
        onSubmit={event => { event.preventDefault(); submit(draft); }}>
        {scoped && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 rounded-lg bg-[#E8EEF7] px-3 text-sm text-[#1B3A6B]">
            <span className="py-2 font-semibold">{scopeLabel} に絞り込み中</span>
            <button type="button" className={link} onClick={() => submit({ ...draft, meeting: "", schedule: "" })}>
              収録した全日程から探す
            </button>
          </div>
        )}
        <p className="mb-3 text-sm text-[#4A5568]">どちらか一方でも検索できます。議長などの議事進行は対象外です。</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm font-bold text-[#1B3A6B]">
            発言者名・役職
            <input type="search" name="speaker" className="theme-input mt-1 block px-3 font-normal"
              placeholder="名前の一部や教育長など" value={draft.speaker} maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH}
              onChange={event => setDraft({ ...draft, speaker: event.target.value })} />
          </label>
          <label className="min-w-0 text-sm font-bold text-[#1B3A6B]">
            発言に含む語句
            <input type="search" name="q" className="theme-input mt-1 block px-3 font-normal"
              placeholder="学校給食 無償化" value={draft.q} maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH}
              onChange={event => setDraft({ ...draft, q: event.target.value })} />
          </label>
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <fieldset className="min-w-0 text-sm text-[#4A5568]">
            <legend>語句をスペースで区切ったとき</legend>
            <div className="flex flex-wrap gap-x-4">
              {(["and", "or"] as const).map(op => (
                <label key={op} className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="radio" name="op" className="size-4 accent-[#1B3A6B]" value={op}
                    checked={draft.op === op} onChange={() => setDraft({ ...draft, op })} />
                  {modes[op]}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="theme-button theme-button-accent min-h-12 px-7 disabled:opacity-50"
            disabled={!(draft.speaker.trim() || draft.q.trim()) || tooLong(draft)}>発言を検索</button>
        </div>
        {tooLong(draft) && <p role="alert">各欄は{MAX_SEARCH_QUERY_INPUT_LENGTH}文字以内で入力してください。</p>}
      </form>
      {active && (
        <section aria-label="発言の検索結果">
          <p className="text-sm text-[#4A5568]">
            {filters.speaker && <>発言者「{filters.speaker}」 </>}
            {filters.q && <>本文「{filters.q}」{(filters.op === "or" || /\s/u.test(filters.q)) && `（${modes[filters.op]}）`}</>}
          </p>
          <div role="status" className="mt-1 mb-3 text-[#1B3A6B] tabular-nums">
            {loading && "発言を検索しています…"}
            {result && count > 0 && <h2 className="text-lg font-bold">
              {result.failed ? "確認できた" : "該当する"}発言 {count.toLocaleString("ja-JP")}件
              <span className="ml-3 text-sm font-normal text-[#4A5568]">新しい順に{Math.min(limit, count)}件を表示</span>
            </h2>}
            {result && !count && !result.failed && "該当する発言がありません。名前の一部や別の語句でお試しください。"}
          </div>
          {(result === null || (!!result && result.failed > 0)) && (
            <div role="alert" className="theme-alert mb-4 flex flex-wrap items-center justify-between gap-x-3 px-4 py-2">
              <p>{result ? `${result.failed}会議の読み込みに失敗しました。` : "議事録を読み込めませんでした。"}</p>
              <button type="button" className={link} onClick={() => submit(filters)}>同じ条件で再試行</button>
            </div>
          )}
          {result && count > 0 && (
            <>
              <p className="mb-3 text-sm text-[#4A5568]">発言の一部を抜粋しています。検索語が離れていると、すべての語が抜粋に収まらないことがあります。</p>
              <ul className="divide-y divide-[#CBD5E0] rounded-xl border border-[#CBD5E0] bg-white">
                {result.rows.slice(0, limit).map(row => {
                  const source = safeMinutesSourceUrl(row.url);
                  const date = minutesDateLabel({ start_date: row.date, end_date: row.date, date_precision: "day" });
                  return (
                    <li key={`${row.id}/${row.schedule}/${row.start}`} className="px-4 pt-4 pb-2 sm:px-5">
                      <p className="flex flex-wrap gap-x-3 text-sm text-[#4A5568]">
                        <time className="tabular-nums" dateTime={row.date}>{date}</time>{row.meeting}
                      </p>
                      <h3 className="my-2 text-lg font-bold text-[#1B3A6B]">{highlight(row.title, filters.speaker)}</h3>
                      <blockquote cite={source ?? undefined} className="whitespace-pre-wrap text-base leading-[1.85]">
                        {highlight(row.excerpt, filters.q)}
                      </blockquote>
                      <div className="mt-1 flex flex-wrap items-center gap-x-5">
                        {source && <MinutesSourceLink source={{ url: source, label: sourceLabel }} />}
                        <a className={link} href={`/${city}/minutes/${row.id}#schedule-${row.schedule}`}>この日の議事録を読む</a>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {count > limit && (
                <button type="button" className="theme-button mt-4 w-full px-4" onClick={() => setLimit(limit + PAGE_SIZE)}>
                  次の{Math.min(count - limit, PAGE_SIZE)}件を表示
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
