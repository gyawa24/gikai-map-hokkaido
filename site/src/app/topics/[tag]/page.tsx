import Link from "next/link";
import { aliasesForTag, canonicalizeTag, isCitizenTopic, slugForTag, tagFromSlug } from "@/lib/topicAliases";
import { getMunicipalities } from "@/lib/municipalities";
import { hasCityCapability } from "@/lib/cityCapabilities";
import TopicRecordsClient from "@/components/TopicRecordsClient";
import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { buildPageMetadata } from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";

type Props = {
  params: Promise<{ tag: string }>;
};

function decodeTagParam(tag: string) {
  try {
    return tagFromSlug(decodeURIComponent(tag));
  } catch {
    return tagFromSlug(tag);
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tag } = await params;
  const decoded = decodeTagParam(tag);
  const canonical = canonicalizeTag(decoded);
  const metadata = buildPageMetadata({
    title: `${canonical} - テーマ別議事録`,
    description: `北海道内の市町村議会で「${canonical}」に関連する議事録の一覧です。自治体を横断して確認できます。`,
    path: `/topics/${slugForTag(canonical)}`,
  });
  return isCitizenTopic(canonical)
    ? metadata
    : { ...metadata, robots: { index: false, follow: true } };
}

export const dynamicParams = true;
export const dynamic = "force-dynamic";

export default async function TopicTagPage({ params }: Props) {
  const { tag } = await params;
  const decoded = decodeTagParam(tag);
  const canonical = canonicalizeTag(decoded);
  const aliases = aliasesForTag(canonical).filter((alias) => alias !== canonical);
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: "テーマ別議事録", path: "/topics" },
    { name: canonical, path: `/topics/${slugForTag(canonical)}` },
  ]);

  const availableCities = getMunicipalities()
    .filter((entry) => entry.active && entry.minutes_access !== "restricted" && hasCityCapability(entry.slug, "minutes"))
    .map((entry) => entry.slug);

  return (
    <div className="mx-auto max-w-4xl">
      <JsonLd data={breadcrumb} />
      <nav aria-label="パンくず" className="mb-2 text-sm text-[#2A5298]">
        <Link className="inline-flex min-h-11 items-center hover:underline" href="/topics">← テーマ一覧</Link>
      </nav>
      <h1 className="break-words text-2xl font-bold text-[#1B3A6B]">{canonical}</h1>
      {aliases.length > 0 && (
        <p className="mt-2 text-sm text-[#4A5568]">{aliases.join("、")} などを含むテーマです。</p>
      )}
      <p className="mt-2 text-sm text-[#4A5568]">
        テーマと要約はAIによる整理です。発言や数字は議事録の原文でご確認ください。
        <Link href="/terms#correction-request" className="text-[#2A5298] underline underline-offset-2">訂正の依頼</Link>
      </p>
      <TopicRecordsClient key={canonical} canonical={canonical} availableCities={availableCities} />
    </div>
  );
}
