import { MaterialHeading, SourceLink } from "@/components/CouncilMaterials";
import { readCityJson } from "@/lib/cityData";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { ScheduleEvent, ScheduleLinkIndex } from "@/types/schedule";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("schedule");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  return buildPageMetadata({
    title: `行事予定 - ${cityName}`,
    description: `${cityName}議会の行事予定を掲載しています。委員会、定例会、議会関連日程を確認できます。`,
    path: `/${city}/schedule`,
  });
}

function formatContent(content: string): string[] {
  if (content === "予定なし") return [];
  return content
    .split("...")
    .map((s) => s.trim())
    .filter(Boolean);
}

export default async function CitySchedulePage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "schedule")) notFound();

  const schedule = readCityJson<ScheduleEvent[] | ScheduleLinkIndex>(city, "schedule.json");
  const groups = new Map<string, ScheduleEvent[]>();
  if (Array.isArray(schedule)) {
    for (const event of schedule) {
      const group = groups.get(event.period_label) ?? [];
      group.push(event);
      groups.set(event.period_label, group);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title="行事予定" directory="schedule">
        {schedule && !Array.isArray(schedule) ? schedule.note : "収録時点の予定です。最新の日程は議会の公式サイトでご確認ください。"}
      </MaterialHeading>
      {schedule && !Array.isArray(schedule) ? (
        <section className="rounded-xl border border-[#CBD5E0] bg-white px-5 py-4">
          <SourceLink href={schedule.source_url} primary>公式の会議日程を見る</SourceLink>
          {schedule.pdf_schedules?.length > 0 && (
            <ul className="mt-4 divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
              {schedule.pdf_schedules.map((link) => (
                <li key={link.url} className="py-1"><SourceLink href={link.url}>{link.label}</SourceLink></li>
              ))}
            </ul>
          )}
        </section>
      ) : groups.size > 0 ? (
        [...groups].map(([label, events]) => (
          <section key={label} className="mb-5">
            <h2 className="mb-3 text-lg font-bold text-[#1B3A6B]">{label}</h2>
            <dl className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
              {events.map((event) => {
                const lines = formatContent(event.content);
                return (
                  <div key={event.date} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4 sm:px-5">
                    <dt className="font-semibold text-[#1B3A6B] tabular-nums">{event.date}</dt>
                    <dd>{lines.length ? lines.map((line, index) => <p key={index}>{line}</p>) : <span className="text-sm text-[#4A5568]">予定なし</span>}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))
      ) : (
        <p className="text-[#4A5568]">現在、掲載されている行事予定はありません。</p>
      )}
    </div>
  );
}
