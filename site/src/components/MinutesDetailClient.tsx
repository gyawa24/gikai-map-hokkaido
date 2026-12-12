"use client";

import { useSearchParams } from "next/navigation";
import type { MinutesSession, MinutesEnriched } from "@/types/minutes";
import type { MinutesSource } from "@/lib/minutesSource";
import { MAX_SEARCH_QUERY_INPUT_LENGTH } from "@/lib/searchQueryLimits.mjs";
import AIDisclaimer from "./AIDisclaimer";
import MinutesReader from "./MinutesReader";

type Props = {
  session: MinutesSession;
  enriched: MinutesEnriched | null;
  cityName: string;
  officialSource?: MinutesSource | null;
};

export default function MinutesDetailClient({ session, enriched, cityName, officialSource }: Props) {
  const params = useSearchParams();
  const query = (params.get("q") ?? "").trim().slice(0, MAX_SEARCH_QUERY_INPUT_LENGTH);

  return (
    <>
      {enriched && (
        <details className="mb-4 rounded-lg border border-[#CBD5E0] bg-white">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[#1B3A6B] hover:bg-[#F4F6F9]">
            AI要約と主な話題を見る
          </summary>
          <div className="space-y-4 border-t border-[#E2E8F0] p-4">
            <AIDisclaimer sourceLabel="公式会議録" />
            <p>{enriched.summary}</p>
            {enriched.highlights.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-[#4A5568]">
                {enriched.highlights.map((text, index) => <li key={index}>{text}</li>)}
              </ul>
            )}
            {enriched.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 text-sm">
                <span className="font-semibold text-[#1B3A6B]">本文で探す</span>
                {enriched.tags.map(tag => <a key={tag} href={`?q=${encodeURIComponent(tag)}`}
                  className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4">{tag}</a>)}
              </div>
            )}
            {enriched.questioners.length > 0 && (
              <section>
                <h2 className="font-bold text-[#1B3A6B]">質問者と話題の候補</h2>
                <p className="my-2 text-sm text-[#4A5568]">名前から本文を探すと、ほかの人が名前に触れた箇所も含まれます。</p>
                <dl className="divide-y divide-[#E2E8F0] text-sm">
                  {enriched.questioners.map((person, i) => (
                    <div key={i} className="flex flex-wrap items-baseline gap-x-4 py-1">
                      <dt><a className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline"
                        href={`?q=${encodeURIComponent(person.name)}`}>{person.name}</a></dt>
                      <dd className="min-w-40 flex-1">{person.topics.join("、")}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            <p className="text-sm text-[#4A5568]">要約の作成日　{enriched.generated_at}</p>
          </div>
        </details>
      )}
      <MinutesReader session={session} cityName={cityName} query={query} officialSource={officialSource}
        op={params.get("op") === "or" ? "or" : "and"} scheduleId={params.get("schedule")} />
    </>
  );
}
