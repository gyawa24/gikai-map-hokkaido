"use client";

import { useState, useSyncExternalStore } from "react";
import MinutesSourceLink from "./MinutesSourceLink";
import { matchesNotice, noticeAnchor } from "@/lib/noticeSearch.mjs";
import type { NoticeSession } from "@/lib/questionNotices";
import { MAX_SEARCH_QUERY_INPUT_LENGTH } from "@/lib/searchQueryLimits.mjs";

const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4";
const change = "notice-query-change";

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener(change, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(change, listener);
  };
}

const initial = () => "";
const query = () => new URLSearchParams(window.location.search).get("q")?.trim() || "";

type Props = { sessions: NoticeSession[]; base: string };

// 検索前の本文と出典は静的HTMLで読めるようにし、絞り込みのたびにサーバーへ問い合わせない。
export default function QuestionNotices(props: Props) {
  const q = useSyncExternalStore(subscribe, query, initial);
  return <FilteredNotices key={q} {...props} q={q} />;
}

function FilteredNotices({ sessions, base, q }: Props & { q: string }) {
  const [draft, setDraft] = useState(q);
  const overLimit = q.length > MAX_SEARCH_QUERY_INPUT_LENGTH;
  const results = overLimit ? [] : sessions.map(session => ({
    ...session, rows: session.rows.filter(row => matchesNotice(row, q)),
  })).filter(session => session.rows.length);
  const count = results.reduce((sum, session) => sum + session.rows.length, 0);

  function submit(value: string) {
    const text = value.trim();
    setDraft(text);
    window.history.replaceState(null, "", base + (text ? "?" + new URLSearchParams({ q: text }) : ""));
    window.dispatchEvent(new Event(change));
  }

  return (
    <>
      <form role="search" aria-label="一般質問通告書の検索" className="theme-panel mb-4 p-4"
        onSubmit={event => { event.preventDefault(); submit(draft); }}>
        <label className="block text-sm font-bold text-[#1B3A6B]" htmlFor="notice-search">議員名・質問項目</label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input id="notice-search" type="search" name="q" placeholder="例　多文化共生" value={draft}
            className="theme-input min-w-0 flex-1 basis-52 px-3" maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH}
            onChange={event => setDraft(event.target.value)} />
          <button className="theme-button theme-button-accent min-h-12 px-5" type="submit">通告を検索</button>
          {(q || draft) && <button className={link} type="button" onClick={() => submit("")}>クリア</button>}
        </div>
        <p className="mt-1 text-sm text-[#4A5568]">複数の語を空白で区切ると、すべての語を含む通告を表示します。</p>
      </form>
      <p role="status" className="mb-4 text-sm leading-relaxed text-[#4A5568]">
        {overLimit ? MAX_SEARCH_QUERY_INPUT_LENGTH + "文字以内で入力してください。" :
          (q ? "「" + q + "」に一致する通告 " : "収録済みの通告 ") + count + "件"}
        {!overLimit && !count && "　議員名の一部や別の語句でもお試しください。"}
      </p>
      {results.map(session => (
        <section key={session.meeting} className="mb-6">
          <h2 className="mb-3 border-l-4 border-[#F7C948] pl-3 text-xl font-bold text-[#1B3A6B]">{session.meeting}</h2>
          <ul className="space-y-4">
            {session.rows.map(row => (
              <li key={noticeAnchor(row)} id={noticeAnchor(row)}
                className="scroll-mt-24 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 pb-1 target:ring-2 target:ring-[#2A5298] sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <h3 className="text-lg font-bold text-[#1B3A6B]">{row.name} 議員</h3>
                  <p className="text-sm text-[#4A5568]">通告上の質問日 <time dateTime={row.date}>{row.date}</time>　{row.order}番目</p>
                </div>
                <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed marker:text-[#2A5298]">
                  {row.items.map((item, i) => (
                    <li key={i}>
                      <p className="font-semibold text-[#1B3A6B]">{item.title}</p>
                      <ul className="list-disc pl-5 text-[#35455B] marker:text-[#718096]">
                        {item.details.map((detail, j) => <li key={j}>{detail}</li>)}
                      </ul>
                    </li>
                  ))}
                </ol>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 border-t border-[#E2E8F0]">
                  <MinutesSourceLink source={{ url: session.url + "#page=" + row.page, label: "通告書の原文（PDF " + row.page + "ページ）" }} />
                  <a className={link} href={base + "#" + noticeAnchor(row)}>この通告へのリンク</a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
