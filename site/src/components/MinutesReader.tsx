"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useToast } from "./Toast";
import type { MinutesSession, MinuteItem } from "@/types/minutes";
import { buildMinutesCitation, getMinutesSource, type MinutesSource } from "@/lib/minutesSource";
import { minutesScheduleUnit } from "@/lib/minutesPresentation";
import { buildSearchExcerpts } from "@/lib/searchExcerpts.mjs";
import { appendSearchQueryToHref, MAX_SEARCH_QUERY_INPUT_LENGTH } from "@/lib/searchQueryLimits.mjs";
import { findMinutes, hasFollowingReply, locateMinute, minuteAnchor, readingRange, searchTerms } from "./MinutesNavigation";
import MinutesSourceLink from "./MinutesSourceLink";

type CitationContext = {
  cityName: string;
  councilName: string;
  scheduleName: string;
  source: MinutesSource | null;
};

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

const readHash = () => window.location.hash;
const emptyHash = () => "";
const textLink = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B] focus-visible:outline-2 focus-visible:outline-[#2A5298]";
const inputStyle = "min-h-11 w-full min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-3 py-2 text-base text-[#1A202C] focus-visible:outline-2 focus-visible:outline-[#2A5298]";

function returnToControls() {
  const heading = document.getElementById("minutes-search-heading");
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "start" });
}

function scheduleLabel(name: string) {
  const match = name.match(/^(\d+)月(\d+)日[－\-](\d+)号$/);
  return match ? `${Number(match[1])}月${Number(match[2])}日（第${Number(match[3])}号）` : name;
}

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return text;
  const pattern = terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp(`(${pattern})`, "gi")).map((part, index) => index % 2
    ? <mark key={index} className="bg-[#FFF1B3] text-[#1A202C]">{part}</mark>
    : part);
}

function OriginalText({ item, terms, selected }: { item: MinuteItem; terms: string[]; selected: boolean }) {
  const longDocument = item.text.length > 6000;
  const showExcerpt = longDocument && terms.length > 0 && typeof Intl.Segmenter === "function";
  const body = <p className="whitespace-pre-wrap text-base leading-[1.95] text-[#1A202C] [overflow-wrap:anywhere]">
    <Highlight text={item.text} terms={terms} />
  </p>;
  if (item.minute_type === "名簿" && !selected) {
    return <details><summary className={`cursor-pointer ${textLink}`}>名簿を開く</summary>{body}</details>;
  }
  if (!showExcerpt) return body;
  const excerpt = buildSearchExcerpts(item.text, terms);
  return (
    <>
      <p className="mb-2 text-sm font-semibold text-[#4A5568]">本文の抜粋</p>
      {excerpt.snippetSegments.map(segment => (
        <p key={segment.start} className="my-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {segment.start > 0 && "…"}<Highlight text={segment.text} terms={terms} />{segment.end < item.text.length && "…"}
        </p>
      ))}
      {excerpt.separated && <p className="text-sm text-[#4A5568]">検索語が離れた箇所にあります。同じ話題とは限りません。</p>}
      <details>
        <summary className={`cursor-pointer ${textLink}`}>この記録の全文を読む</summary>
        {body}
      </details>
    </>
  );
}

function RecordActions({ item, context, id, selected }: {
  item: MinuteItem; context: CitationContext; id: string; selected: boolean;
}) {
  const source = getMinutesSource({ item, fallback: context.source });
  const toast = useToast();
  async function copy(citation: boolean) {
    const permalink = `${window.location.origin}${window.location.pathname}#${id}`;
    try {
      await navigator.clipboard.writeText(citation
        ? buildMinutesCitation({ ...context, item, source, permalink })
        : permalink);
      toast.show(citation ? "出典つきの本文をコピーしました" : "この記録のリンクをコピーしました");
    } catch {
      toast.show("コピーに失敗しました", "info");
    }
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 text-sm" data-no-print="true">
      <button type="button" onClick={() => copy(false)} className={textLink}>リンクをコピー</button>
      <button type="button" onClick={() => copy(true)} className={textLink}>出典付きで引用</button>
      {(selected || source?.url !== context.source?.url) && <MinutesSourceLink source={source} />}
    </div>
  );
}

type Props = {
  session: MinutesSession;
  cityName: string;
  query: string;
  op: "and" | "or";
  scheduleId: string | null;
  officialSource?: MinutesSource | null;
};

export default function MinutesReader({ session, cityName, query, op, scheduleId, officialSource }: Props) {
  const pathname = usePathname();
  const hash = useSyncExternalStore(subscribeToHash, readHash, emptyHash);
  const unit = minutesScheduleUnit(session);
  const terms = useMemo(() => searchTerms(query), [query]);
  const matches = useMemo(() => findMinutes(session.schedules, terms, op), [session.schedules, terms, op]);
  const { day, position, missing } = locateMinute(session.schedules, hash, matches, scheduleId);
  const condition = terms.length > 1 ? (op === "or" ? "いずれかの語" : "すべての語") : "検索語";
  const schedule = session.schedules[day];
  const target = schedule?.minutes[position];
  const currentId = target ? minuteAnchor(schedule, target) : "";
  const currentMatch = matches.findIndex(match => match.id === currentId);
  const dayMatches = matches.filter(match => match.day === day);
  const previous = matches.findLast(match => match.day < day || (match.day === day && match.position < position));
  const next = matches.find(match => match.day > day || (match.day === day && match.position > position));

  useEffect(() => {
    if (missing || (!hash && !currentId)) return;
    if (hash && !hash.startsWith("#minute-") && !hash.startsWith("#schedule-")) return;
    const id = currentId || "minutes-day-heading";
    const request = requestAnimationFrame(() => {
      const element = document.getElementById(id);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(request);
  }, [hash, currentId, missing, query, op]);

  if (!schedule) {
    return <p className="rounded-lg border border-[#CBD5E0] bg-white p-5 text-[#4A5568]">収録済みの日程・資料はありません。</p>;
  }

  const context: CitationContext = {
    cityName,
    councilName: session.name,
    scheduleName: scheduleLabel(schedule.name),
    source: getMinutesSource({ schedule, session, fallback: officialSource }),
  };
  const agendas = schedule.minutes.filter(item => item.minute_type === "△議題");
  const agenda = schedule.minutes.slice(0, position + 1).findLast(item => item.minute_type === "△議題");
  const { start, end } = readingRange(position, schedule.minutes.length);

  // 検索語が一致しない前後の発言も、同じ原順序で読めるようにする。
  return (
    <section aria-label="議事録本文">
      <div className="rounded-xl border border-[#CBD5E0] bg-white p-4 sm:p-5" data-no-print="true">
        <h2 id="minutes-search-heading" tabIndex={-1} className="mb-2 scroll-mt-6 font-bold text-[#1B3A6B]">この会議の本文を探す</h2>
        <form action={pathname} method="get" role="search" aria-labelledby="minutes-search-heading" onSubmit={event => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const q = String(fields.get("q") ?? "").trim();
          const url = q ? appendSearchQueryToHref(pathname, q, { op: String(fields.get("op")) }) : pathname;
          window.history.pushState(null, "", url);
          window.dispatchEvent(new Event("hashchange"));
        }}>
          <label className="sr-only" htmlFor="minutes-body-search">議題・発言者・キーワード</label>
          <div className="flex gap-2">
            <input id="minutes-body-search" key={query} type="search" name="q" placeholder="議題・発言者・キーワード"
              defaultValue={query} maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH} className={inputStyle} />
            <button type="submit" className="min-h-11 shrink-0 rounded-lg bg-[#1B3A6B] px-5 text-base font-semibold text-white hover:bg-[#2A5298]">検索</button>
          </div>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm text-[#4A5568]">
            <input key={op} name="op" type="checkbox" value="or" defaultChecked={op === "or"} className="size-4" />
            複数の語のうち、どれか一つを含む
          </label>
        </form>
        {query && (
          <div className="mt-1 flex flex-wrap items-center gap-x-5 text-sm text-[#4A5568]" role="status">
            <span className="tabular-nums">{condition}を含む記録　{matches.length}件</span>
            {currentMatch >= 0 && <span>{currentMatch + 1}件目</span>}
            {previous && <a className={textLink} href={`#${previous.id}`}>前の一致</a>}
            {next && <a className={textLink} href={`#${next.id}`}>次の一致</a>}
            <a href={pathname} className={textLink}>検索を解除</a>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {session.schedules.length > 1 && <label className="min-w-0 flex-[1_1_13rem] text-sm font-semibold text-[#4A5568]">
            {unit}を選ぶ
            <select aria-controls="minutes-day-content" className={`${inputStyle} mt-1 font-normal`} value={schedule.schedule_id}
              onChange={event => { window.location.hash = `schedule-${event.target.value}`; }}>
              {session.schedules.map((entry, index) => (
                <option key={entry.schedule_id} value={entry.schedule_id}>{scheduleLabel(entry.name)}
                  {query && `（${matches.filter(match => match.day === index).length}件一致）`}
                </option>
              ))}
            </select>
          </label>}
          {!!agendas.length && <label className="min-w-0 flex-[2_1_16rem] text-sm font-semibold text-[#4A5568]">
            議題から移動
            <select aria-controls="minutes-day-content" className={`${inputStyle} mt-1 font-normal`} value={target?.minute_type === "△議題" ? currentId : ""}
              onChange={event => { window.location.hash = event.target.value || `schedule-${schedule.schedule_id}`; }}>
              <option value="">{agenda?.title || "議題を選ぶ"}</option>
              {agendas.map(item => <option key={item.minute_id} value={minuteAnchor(schedule, item)}>{item.title || item.text}</option>)}
            </select>
          </label>}
        </div>
      </div>
      {missing && <div role="alert" className="mt-4 rounded-lg border border-[#F7C948] bg-[#FFF7E6] p-4 text-[#78451F]">
        指定された引用箇所を確認できませんでした。日程・資料の冒頭を表示しています。出典をご確認ください。
      </div>}
      {!missing && !hash && scheduleId && query && dayMatches.length === 0 && (
        <p role="status" className="mt-4 rounded-lg bg-[#FFF7E6] p-4 text-sm text-[#78451F]">
          検索結果と同じ日程を開いています。この日程では{condition}を含む記録が見つかりません。会議名に含まれる場合や、複数の発言に分かれている場合があります。
        </p>
      )}
      <div className="my-4 flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="minutes-day-heading" tabIndex={-1} className="scroll-mt-24 text-lg font-bold text-[#1B3A6B] focus:outline-none">
          {context.scheduleName}
          {query && <span className="ml-2 text-sm font-normal text-[#4A5568]">{dayMatches.length}件一致</span>}
        </h2>
        <MinutesSourceLink source={context.source} />
      </div>
      <div id="minutes-day-content" aria-labelledby="minutes-day-heading" className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
        {!schedule.minutes.length && <p className="p-5">この{unit}の本文は未収録です。</p>}
        {start > 0 && (
          <a className={`${textLink} w-full justify-center py-2`} href={`#${minuteAnchor(schedule, schedule.minutes[Math.max(0, start - 6)])}`}>ここより前の記録を読む</a>
        )}
        {schedule.minutes.slice(start, end).map((item, offset) => {
          const index = start + offset;
          const before = schedule.minutes[index - 1];
          const after = schedule.minutes[index + 1];
          const selected = index === position;
          const heading = item.minute_type === "△議題";
          const id = minuteAnchor(schedule, item);
          const nextReply = hasFollowingReply(item, after);
          const previousQuestion = hasFollowingReply(before, item);
          const sourceName = heading ? (item.text || item.title) : item.title;
          return (
            <article key={id} id={id} tabIndex={-1} aria-current={selected ? "location" : undefined}
              className={`scroll-mt-20 px-4 py-4 focus:outline-none sm:px-6 ${selected ? "border-l-4 border-l-[#F7C948] bg-[#FFFCF2]" : heading ? "bg-[#F4F6F9]" : ""}`}>
              {selected && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 text-sm text-[#4A5568]">
                  <span className="[overflow-wrap:anywhere]">{cityName}議会 · {context.scheduleName}{!heading && agenda && ` · ${agenda.title}`}</span>
                  <div className="flex flex-wrap gap-x-4">
                    {previous && <a className={textLink} href={`#${previous.id}`}>前の一致</a>}
                    {next && <a className={textLink} href={`#${next.id}`}>次の一致</a>}
                    <button type="button" onClick={returnToControls} className={textLink}>検索・日程に戻る</button>
                  </div>
                </div>
              )}
              {selected && query && currentMatch < 0 && hash.startsWith("#minute-") && (
                <p className="mb-2 text-sm text-[#78451F]">リンク先の記録を表示しています。この記録は検索条件に一致しません。</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <h3 className="text-lg font-bold leading-relaxed text-[#1B3A6B] [overflow-wrap:anywhere]">
                  <Highlight text={sourceName || "記録"} terms={terms} />
                </h3>
                {nextReply && <a href={`#${minuteAnchor(schedule, after)}`} className={textLink}>続く答弁へ ↓</a>}
                {previousQuestion && <a href={`#${minuteAnchor(schedule, before)}`} className={textLink}>直前の質問へ ↑</a>}
              </div>
              {!heading && <OriginalText item={item} terms={terms} selected={selected} />}
              {(!heading || selected) && <RecordActions item={item} context={context} id={id} selected={selected} />}
            </article>
          );
        })}
        {end < schedule.minutes.length && (
          <a className={`${textLink} w-full justify-center py-2`} href={`#${minuteAnchor(schedule, schedule.minutes[end])}`}>続きの記録を読む</a>
        )}
      </div>
      <nav className="mt-3 flex flex-wrap justify-between gap-x-4" aria-label={`${unit}の移動`}>
        {day > 0 && <a className={textLink} href={`#schedule-${session.schedules[day - 1].schedule_id}`}>← 前の{unit}</a>}
        <button type="button" onClick={returnToControls} className={textLink}>会議内検索へ戻る</button>
        {day + 1 < session.schedules.length && <a className={textLink} href={`#schedule-${session.schedules[day + 1].schedule_id}`}>次の{unit} →</a>}
      </nav>
    </section>
  );
}
