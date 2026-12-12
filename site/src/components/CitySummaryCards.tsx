import Link from "next/link";
import { getCityCapability, type CityCapabilityKey } from "@/lib/cityCapabilities";
import { getMinutesSummary } from "@/lib/cityStats";
import type { Municipality } from "@/lib/municipalities";

const resources: Array<[CityCapabilityKey, string]> = [
  ["sessions", "動画速報"], ["themes", "テーマ"], ["decisions", "議決結果"],
  ["budgets", "予算書"], ["newsletter", "議会だより"], ["schedule", "行事予定"],
  ["election", "選挙結果"], ["plan", "総合計画"],
];

export default function CitySummaryCards({
  municipality, memberCount,
}: {
  municipality: Municipality;
  memberCount: number;
}) {
  const city = municipality.slug;
  const capability = getCityCapability(city);
  const { capabilities } = capability;
  const minutes = getMinutesSummary(capability);
  const restricted = municipality.minutes_access === "restricted";
  const available = resources.filter(([key]) => capabilities[key] && !(key === "themes" && restricted));
  const primary = "flex min-h-11 flex-wrap items-baseline gap-x-2 rounded-lg bg-[#F4F6F9] px-3 py-2 text-[#1B3A6B] transition-colors hover:bg-[#E8EEF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";
  return (
    <nav aria-label="この議会で調べられること">
      <div className="grid gap-2 sm:grid-cols-2">
        {memberCount > 0 && (
          <a className={primary} href="#members">
            <span className="font-bold">議員一覧</span>
            <span className="text-sm tabular-nums text-[#4A5568]">{memberCount}名</span>
            <span aria-hidden="true" className="ml-auto">↓</span>
          </a>
        )}
        {capabilities.minutes && (
          <Link prefetch={false} href={`/${city}/minutes`} className={primary}>
            <span className="font-bold">{restricted ? "会議一覧" : "議事録"}</span>
            {minutes && (
              <span className="text-sm tabular-nums text-[#4A5568]">
                {minutes.count}件{minutes.years && `（${minutes.years}）`}
              </span>
            )}
            <span aria-hidden="true" className="ml-auto">→</span>
          </Link>
        )}
      </div>
      {available.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-5">
          {available.map(([key, label]) => (
            <Link key={key} prefetch={false} href={`/${city}/${key}`}
              className="inline-flex min-h-11 items-center rounded text-sm font-semibold text-[#2A5298] underline decoration-[#CBD5E0] underline-offset-4 transition-colors hover:text-[#1B3A6B] hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
              {label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
