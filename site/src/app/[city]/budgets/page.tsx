import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { MaterialHeading } from "@/components/CouncilMaterials";
import BudgetProjects from "@/components/BudgetProjects";
import JsonLd from "@/components/JsonLd";
import { getBudgetDocuments } from "@/lib/budgets";
import { getBudgetProjects } from "@/lib/budget-projects";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";
import { buildBreadcrumbList } from "@/lib/structuredData";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("budgets");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "budgets")) notFound();

  const cityName = municipality?.name ?? city;
  return buildPageMetadata({
    title: `${cityName}の予算書`,
    description: getBudgetProjects(city)
      ? `${cityName}の主な事業について、当初予算、補正による増減、決算額、前年度比や議会の質問と答弁を確認できます。予算書の原本も検索できます。`
      : `${cityName}の予算書をページ単位で検索・閲覧できます。`,
    path: `/${city}/budgets`,
  });
}

export default async function BudgetsPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  const councilName = municipality?.council_name ?? `${cityName}議会`;
  if (!municipality || !hasCityCapability(city, "budgets")) notFound();
  const documents = getBudgetDocuments(city).sort((a, b) => Number(b.year) - Number(a.year));
  const collection = getBudgetProjects(city);
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: councilName, path: `/${city}` },
    { name: "予算書", path: `/${city}/budgets` },
  ]);

  return (
    <div className={collection ? "mx-auto max-w-5xl" : "mx-auto max-w-3xl"}>
      <JsonLd data={breadcrumb} />
      <MaterialHeading municipality={municipality} title={`${cityName}の予算書`}>
        {collection ? "事業ごとに当初予算・補正予算・決算を年度別にたどれます。前年度比や、関連する議会の質問・答弁も確認できます。" : "年度を選ぶと、予算書の中を検索し、原本画像を読めます。"}
      </MaterialHeading>
      {collection && (
        <>
          <BudgetProjects collection={collection} />
          <h2 id="originals" className="mb-3 scroll-mt-4 text-xl font-bold text-[#1B3A6B]">予算書の原本を読む</h2>
        </>
      )}
      {documents.length === 0 ? (
        <p className="text-[#4A5568]">予算書を準備しています。</p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {documents.map((document) => (
            <li key={document.year}>
              <Link
                href={`/${city}/budgets/${document.year}`}
                prefetch={false}
                className="flex items-center justify-between gap-4 px-5 py-5 transition-colors hover:bg-[#E8EEF7] focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              >
                <div>
                  <p className="mb-1 text-sm text-[#4A5568] tabular-nums">
                    {document.year}年度 ・ 全{document.page_count.toLocaleString("ja-JP")}ページ
                  </p>
                  <h2 className="text-lg font-bold text-[#1B3A6B]">{document.title}</h2>
                </div>
                <span className="shrink-0 text-sm font-semibold text-[#2A5298]">開く →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
