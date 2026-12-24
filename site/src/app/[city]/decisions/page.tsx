import { ProgressLinks } from "@/components/PolicyProgress";
import { MaterialHeading, SourceLink } from "@/components/CouncilMaterials";
import { getDecisions } from "@/lib/cityData";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("decisions");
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
    title: `議決結果 - ${cityName}`,
    description: `${cityName}議会の議決結果を掲載しています。定例会ごとの議案・採決結果・公式PDFへのリンクを確認できます。`,
    path: `/${city}/decisions`,
  });
}

function extractPeriod(description: string): string {
  const m = description.match(/（(.{1,4}月)）|\((.{1,4}月)\)/);
  if (m) return m[1] ?? m[2];
  return "";
}

function shortTitle(title: string): string {
  return title
    .replace(/\s*（PDF.+?）/, "")
    .replace(/\s*\(PDF.+?\)/, "")
    .trim();
}

export default async function CityDecisionsPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "decisions")) notFound();

  const decisions = getDecisions(city);

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title="議決結果" directory="decisions">
        {decisions.length ? `掲載中の${decisions.length}会議。議案ごとの採決結果は公式資料で確認できます。` : "議決結果を準備しています。"}
      </MaterialHeading>
      <ProgressLinks city={city} />
      {decisions.length > 0 && (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {decisions.map((decision) => {
            const period = extractPeriod(decision.description);
            return (
              <li key={decision.session} className="px-4 py-4 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-x-4">
                  <h2 className="text-lg font-bold text-[#1B3A6B]">
                    {decision.session}
                    {period && !decision.session.includes(period) && (
                      <span className="ml-2 text-sm font-normal text-[#4A5568]">{period}</span>
                    )}
                  </h2>
                  <SourceLink href={decision.source_url}>公式ページ</SourceLink>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {decision.pdf_links.map((link) => (
                    <SourceLink key={link.url} href={link.url}>
                      {shortTitle(link.title)}（PDF）
                    </SourceLink>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
