import NoticeLinks from "@/components/NoticeLinks";
import { directory } from "@/lib/memberEvidence";
import { DirectoryNotice } from "@/components/MemberEvidence";
import { ProgressLinks } from "@/components/PolicyProgress";
import fs from "node:fs";
import path from "node:path";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { Member, MemberActivity } from "@/types/member";
import MemberList from "@/components/MemberList";
import CitySummaryCards from "@/components/CitySummaryCards";
import CityDataStatus from "@/components/CityDataStatus";
import JsonLd from "@/components/JsonLd";
import { getCityCapability } from "@/lib/cityCapabilities";
import { withPublicMemberPhotoUrls } from "@/lib/memberPhotos";
import { getMunicipality } from "@/lib/municipalities";
import { absoluteUrl, buildPageMetadata } from "@/lib/metadata";
import { MAX_SEARCH_QUERY_INPUT_LENGTH, MIN_SEARCH_QUERY_COMPACT_LENGTH } from "@/lib/searchQueryLimits.mjs";
import { getActiveCityStaticParams } from "@/lib/staticCityParams";
import { buildBreadcrumbList } from "@/lib/structuredData";

export function generateStaticParams() {
  return getActiveCityStaticParams();
}

type Props = { params: Promise<{ city: string }> };

function cityDescription(name: string, city: string) {
  const { capabilities } = getCityCapability(city);
  const labels = [
    capabilities.members && "議員一覧",
    capabilities.minutes && "議事録",
    capabilities.decisions && "議決結果",
    capabilities.budgets && "予算書",
  ].filter(Boolean);
  return `${name}の${labels.join("、") || "公開資料"}を調べられます。`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality) notFound();
  const name = municipality.council_name;
  return buildPageMetadata({
    title: name,
    description: cityDescription(name, city),
    path: `/${city}`,
  });
}

function getMembers(city: string): Member[] {
  try {
    const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "members.json");
    return withPublicMemberPhotoUrls(JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")));
  } catch {
    return [];
  }
}

function classifiedMembers(city: string): string[] {
  try {
    const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "members_activity.json");
    const data: Record<string, MemberActivity> = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
    return Object.keys(data).filter(name => data[name].classification_status === "classified");
  } catch {
    return [];
  }
}

export default async function CityMembersPage({ params }: Props) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality) notFound();
  const { council_name: councilName, name: cityName } = municipality;
  const { capabilities } = getCityCapability(city);
  const members = capabilities.members ? getMembers(city) : [];
  const fullText = capabilities.minutes && municipality.minutes_access !== "restricted";
  const activity = fullText && capabilities.themes ? classifiedMembers(city) : [];
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: councilName, path: `/${city}` },
  ]);
  const collectionPage = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: councilName,
    description: cityDescription(councilName, city),
    url: absoluteUrl(`/${city}`),
    isPartOf: { "@type": "WebSite", name: "地方議会ドットコム", url: absoluteUrl("/") },
    about: { "@type": "GovernmentOrganization", name: councilName },
  };

  return (
    <div className="mx-auto max-w-5xl">
      <JsonLd data={[breadcrumb, collectionPage]} />
      <section aria-labelledby="council-name" className="rounded-xl border border-[#CBD5E0] bg-white px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 id="council-name" className="border-l-4 border-[#F7C948] pl-3 text-2xl font-bold text-[#1B3A6B]">{councilName}</h1>
          {municipality.furigana && <span className="text-sm text-[#4A5568]">{municipality.furigana}</span>}
        </div>
        <form action="/search" method="get" role="search" aria-label={`${councilName}内の検索`} className="my-4 flex gap-2">
          <label className="sr-only" htmlFor="council-query">{councilName}から探す</label>
          <input type="search" name="q" id="council-query" required
            minLength={MIN_SEARCH_QUERY_COMPACT_LENGTH} maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH}
            placeholder={fullText ? "議題、キーワード、議員名" : "議員名や会派名"}
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-[#9EADC2] px-3 text-base text-[#1A202C] placeholder:text-[#576980] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]" />
          <input type="hidden" name="city" value={city} />
          <input type="hidden" name="cityName" value={cityName} />
          {!fullText && !capabilities.sessions && !capabilities.decisions && <input type="hidden" name="tab" value="members" />}
          <button type="submit" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#1B3A6B] px-4 font-bold text-white transition-colors hover:bg-[#2A5298] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298] sm:px-6">
            <svg className="hidden h-5 w-5 sm:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
            </svg>
            検索
          </button>
        </form>
        <CitySummaryCards municipality={municipality} memberCount={members.length} />
        <CityDataStatus municipality={municipality} />
      </section>
      <NoticeLinks city={city} />
      <ProgressLinks city={city} />
      <section id="members" aria-labelledby="roster-title" className="mt-6 scroll-mt-24">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
          <h2 id="roster-title" className="text-xl font-bold text-[#1B3A6B]">議員一覧</h2>
          {members.length > 0 && (
            <a href={`/generated/open-data/members/${city}.csv`} download data-no-print="true"
              className="inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-[#2A5298] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>
              </svg>
              名簿をダウンロード（CSV）
            </a>
          )}
        </div>
        <DirectoryNotice city={city} />
        {members.length > 0 ? (
          <MemberList key={city} pending={directory(city).notices} members={members} activity={activity} memberHrefBase={`/${city}/members`} />
        ) : (
          <p className="rounded-lg border border-[#CBD5E0] bg-white p-5 text-[#4A5568]">この議会の名簿は準備中です。</p>
        )}
      </section>
    </div>
  );
}
