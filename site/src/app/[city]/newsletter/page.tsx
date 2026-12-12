import { MaterialHeading, SourceLink } from "@/components/CouncilMaterials";
import { readCityJson } from "@/lib/cityData";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { Newsletter } from "@/types/newsletter";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("newsletter");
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
    title: `議会だより - ${cityName}`,
    description: `${cityName}議会だよりの発行号と公式PDFへのリンクを掲載しています。議会活動や審議内容の概要を確認できます。`,
    path: `/${city}/newsletter`,
  });
}

export default async function CityNewsletterPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "newsletter")) notFound();

  const issue = readCityJson<Newsletter>(city, "newsletter.json");
  const size = issue?.pdf_title.match(/PDF\s*([\d.]+\s*[KMG]B)/i)?.[1];

  const date = issue?.published_date.includes("月") ? issue.published_date : undefined;
  const title = issue?.title.replace("～最新号～", "").replace(`（${date}発行）`, "");

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title="議会だより" directory="newsletter" />
      {issue ? (
        <article className="rounded-xl border border-[#CBD5E0] bg-white p-5 sm:p-6">
          {date && <p className="mb-2 text-sm text-[#4A5568]">{date}発行</p>}
          <h2 className="text-xl font-bold text-[#1B3A6B]">{title}</h2>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
            <SourceLink href={issue.pdf_url} primary>PDFを読む{size && `（${size}）`}</SourceLink>
            <SourceLink href={issue.source_url}>公式の掲載ページ</SourceLink>
          </div>
        </article>
      ) : (
        <p className="text-[#4A5568]">現在、掲載されている議会だよりはありません。</p>
      )}
    </div>
  );
}
