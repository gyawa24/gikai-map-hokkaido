"use client";

import { useState } from "react";
import Link from "next/link";
import type { SessionSummary } from "@/types/session";
import { getSessionSourceLabel, getSessionThumbnailUrl } from "@/lib/sessionSources";

type Props = {
  sessions: SessionSummary[];
  city: string;
  allSpeakers: string[];
};

export default function SessionsClient({ sessions, city, allSpeakers }: Props) {
  const [speaker, setSpeaker] = useState("");
  const [year, setYear] = useState("");
  const [query, setQuery] = useState("");
  const years = [...new Set(sessions.map((session) => session.date.slice(0, 4)))].sort().reverse();
  const terms = query.normalize("NFKC").trim().split(/\s+/).filter(Boolean);
  const filtered = sessions.filter((session) => {
    if (speaker && !session.speakers?.includes(speaker)) return false;
    if (year && !session.date.startsWith(year)) return false;
    const text = [session.title, session.committee, session.date, ...(session.speakers ?? [])].join(" ").normalize("NFKC");
    return terms.every((term) => text.includes(term));
  });
  const field = "min-h-11 min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-3 text-base font-normal text-[#1A202C] focus-visible:ring-2 focus-visible:ring-[#2A5298]";

  return (
    <section aria-label="録画配信の一覧">
      <div className="flex flex-wrap items-end gap-3 text-sm font-semibold text-[#1B3A6B]">
        <label className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
          会議名・開催日で探す
          <input type="search" className={field} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例　定例会" />
        </label>
        {years.length > 1 && (
          <label className="flex min-w-0 flex-col gap-1">
            開催年
            <select className={field} value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">すべての年</option>
              {years.map((value) => <option key={value} value={value}>{value}年</option>)}
            </select>
          </label>
        )}
        {allSpeakers.length > 0 && (
          <label className="flex min-w-0 flex-col gap-1">
            発言者
            <select className={field} value={speaker} onChange={(event) => setSpeaker(event.target.value)}>
              <option value="">すべて</option>
              {allSpeakers.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="my-2 flex min-h-11 items-center justify-between text-sm">
        <p role="status" className="tabular-nums text-[#4A5568]">{filtered.length}件の動画</p>
        {(speaker || year || query) && (
          <button type="button" className="min-h-11 text-[#2A5298] underline underline-offset-4" onClick={() => { setSpeaker(""); setYear(""); setQuery(""); }}>条件を解除</button>
        )}
      </div>
      {filtered.length ? (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {filtered.map((session) => {
            const thumbnail = getSessionThumbnailUrl(session);
            return (
              <li key={session.id}>
                <Link
                  prefetch={false}
                  href={`/${city}/sessions/${session.id}`}
                  className="flex items-center gap-3 p-4 transition-colors hover:bg-[#F4F6F9] focus-visible:ring-2 focus-visible:ring-[#2A5298] sm:gap-5"
                >
                  {thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element -- 配信元で生成された画像を使用する。
                    <img src={thumbnail} alt="" width={112} height={63} loading="lazy" decoding="async" className="hidden aspect-video w-28 rounded-md bg-[#E8EEF7] object-cover sm:block" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="mb-1 text-sm tabular-nums text-[#4A5568]">
                      {session.date.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, "$1年$2月$3日")}{session.committee && ` ・ ${session.committee}`}
                    </p>
                    <h2 className="text-base font-bold text-[#1B3A6B]">{session.title}</h2>
                    <p className="mt-1 text-sm text-[#4A5568]">
                      {getSessionSourceLabel(session).replace("で視聴", "")}
                      {session.has_transcript && " ・ 文字起こし"}
                      {session.has_summary && " ・ AI要約"}
                      {session.segment_count > 0 && ` ・ ${session.segment_count}部`}
                    </p>
                  </div>
                  <span aria-hidden="true" className="text-[#2A5298]">→</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-[#CBD5E0] bg-white p-5 text-[#4A5568]">該当する動画がありません。検索条件を変更してください。</p>
      )}
    </section>
  );
}
