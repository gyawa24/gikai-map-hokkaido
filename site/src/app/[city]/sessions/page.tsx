import { MaterialHeading } from "@/components/CouncilMaterials";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSessionSummaries } from "@/lib/cityData";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";
import SessionsClient from "@/components/SessionsClient";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("sessions");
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
    title: `動画・速報 - ${cityName}`,
    description: `${cityName}議会の会議録・速報版です。議会中継動画や録画配信の文字起こし、要約、発言ごとの話題を確認できます。`,
    path: `/${city}/sessions`,
  });
}

export default async function CitySessionsPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "sessions")) notFound();

  const sessions = getSessionSummaries(city);

  const allSpeakers = [...new Set(sessions.flatMap((session) => session.speakers ?? []))]
    .sort((a, b) => a.localeCompare(b, "ja"));

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title="動画・速報">
        録画配信と、文字起こし・要約のある会議を掲載しています。速報には誤変換が含まれる場合があります。
        {hasCityCapability(city, "minutes") && (
          <Link href={`/${city}/minutes`} className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4">
            公式議事録の一覧 →
          </Link>
        )}
      </MaterialHeading>
      {sessions.length > 0 ? (
        <SessionsClient sessions={sessions} city={city} allSpeakers={allSpeakers} />
      ) : (
        <p className="text-[#4A5568]">現在、掲載されている動画はありません。</p>
      )}
    </div>
  );
}
