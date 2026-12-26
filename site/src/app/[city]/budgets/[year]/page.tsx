import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BudgetDocumentClient from "@/components/BudgetDocumentClient";
import { SourceLink } from "@/components/CouncilMaterials";
import JsonLd from "@/components/JsonLd";
import { getBudgetDocument, getBudgetSource, getBudgetStaticParams } from "@/lib/budgets";
import { getBudgetProjects } from "@/lib/budget-projects";
import { getBudgetPages } from "@/lib/budgetPages";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";

export const dynamicParams = false;

export function generateStaticParams() {
  return getBudgetStaticParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string; year: string }>;
}): Promise<Metadata> {
  const { city, year } = await params;
  const municipality = getMunicipality(city);
  const document = getBudgetDocument(city, year);
  const cityName = municipality?.name ?? city;
  return buildPageMetadata({
    title: document?.title ?? `${cityName}の予算書`,
    description: document
      ? `${document.title}をページ単位で検索・閲覧できます。`
      : `${cityName}の予算書をページ単位で検索・閲覧できます。`,
    path: `/${city}/budgets/${year}`,
  });
}

export default async function BudgetDocumentPage({
  params,
}: {
  params: Promise<{ city: string; year: string }>;
}) {
  const { city, year } = await params;
  const municipality = getMunicipality(city);
  const document = getBudgetDocument(city, year);
  if (!document) notFound();

  const source = getBudgetSource(city, year);
  const pages = getBudgetPages(city, year);
  const cityName = municipality?.name ?? city;
  const councilName = municipality?.council_name ?? `${cityName}議会`;
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: councilName, path: `/${city}` },
    { name: "予算書", path: `/${city}/budgets` },
    { name: document.title, path: `/${city}/budgets/${year}` },
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <JsonLd data={breadcrumb} />
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-5">
        <nav className="flex flex-wrap items-center gap-x-2 text-sm text-[#2A5298]" aria-label="パンくず">
          <Link href={`/${city}`} className="inline-flex min-h-11 items-center hover:underline">{councilName}</Link>
          <span aria-hidden="true">›</span>
          <Link href={`/${city}/budgets`} className="inline-flex min-h-11 items-center hover:underline">予算書一覧</Link>
          {getBudgetProjects(city)?.year === Number(year) && (
            <Link href={`/${city}/budgets#projects`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">事業から探す</Link>
          )}
        </nav>
        {source?.source_href && <SourceLink href={source.source_href}>公式資料で確認する</SourceLink>}
      </div>
      <h1 className="mb-2 text-2xl font-bold text-[#1B3A6B]">{document.title}</h1>
      <p className="mb-4 text-sm text-[#4A5568]">
        {document.year}年度 ・ 全{document.page_count}ページ。検索には自動読み取り（OCR）を使用しています。金額は原本画像でご確認ください。
      </p>
      <BudgetDocumentClient pages={pages} pageCount={document.page_count} sourceHref={source?.source_href} />
    </div>
  );
}
