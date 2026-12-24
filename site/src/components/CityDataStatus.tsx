import { getDecisions, getMinutesIndex } from "@/lib/cityData";
import { latestKnownMeetingDate } from "@/lib/minutesIndexPresentation";
import Link from "next/link";
import { formatJaDate, getSearchIndexGeneratedAt } from "@/lib/dataFreshness";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMinutesCatalogSource, getMinutesStatusSource } from "@/lib/minutesSource";
import type { Municipality } from "@/lib/municipalities";
import MinutesSourceLink from "./MinutesSourceLink";

export default function CityDataStatus({ municipality }: { municipality: Municipality }) {
  const searchDate = formatJaDate(getSearchIndexGeneratedAt());
  const restricted = municipality.minutes_access === "restricted";
  const missing = !hasCityCapability(municipality.slug, "minutes");
  const last = missing || restricted ? null : latestKnownMeetingDate(getMinutesIndex(municipality.slug));
  const decision = hasCityCapability(municipality.slug, "decisions") ? getDecisions(municipality.slug)[0]?.session : null;
  const source = getMinutesCatalogSource(municipality) ?? (missing ? getMinutesStatusSource(municipality) : null);
  return (
    <div className="mt-2 border-t border-[#E2E8F0] pt-1 text-sm text-[#4A5568]">
      {(last || decision) && <div className="flex flex-wrap gap-x-5 pt-2">
        {last && <span>議事録の直近開催日　{last}</span>}
        {decision && <a className="font-medium text-[#2A5298] underline underline-offset-4" href={"/"+municipality.slug+"/decisions"}>掲載中の議決結果　{decision}</a>}
      </div>}
      {(restricted || missing) && (
        <p className="pt-2">
          {restricted
            ? "会議録本文の掲載条件を確認中です。本文は公式サイトでご覧ください。"
            : "このサイトにはまだ議事録の収録がありません。"}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <details className="min-w-0 grow basis-36">
          <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-[#2A5298] hover:text-[#1B3A6B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">収録状況と確認日</summary>
          <div className="space-y-1 pb-3 tabular-nums">
            {searchDate && <p>検索データ生成日（全議会共通）　{searchDate}</p>}
            {municipality.minutes_verified_at && <p>議事録の公開状況の確認日　{municipality.minutes_verified_at}</p>}
            {missing && municipality.minutes_status_note && <p>{municipality.minutes_status_note}</p>}
            {restricted && municipality.minutes_access_note && <p>{municipality.minutes_access_note}</p>}
            {!missing && <p>掲載件数は当サイトの収録分です。期間内のすべての会議を含むとは限りません。</p>}
            <div className="flex flex-wrap gap-x-4">
            <Link href={`/sources?city=${municipality.slug}`} prefetch={false}
              className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
              この議会の掲載資料と出典
            </Link>
            <a target="_blank" rel="noopener noreferrer" href="https://github.com/gyawa24/gikai-map-hokkaido/issues"
              className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
              掲載漏れを知らせる（GitHub） ↗
            </a>
            </div>
          </div>
        </details>
        {source && <MinutesSourceLink source={source} />}
      </div>
    </div>
  );
}
