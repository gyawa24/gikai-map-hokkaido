import fs from "fs";
import path from "path";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Suspense } from "react";
import type { Member, MemberActivity } from "@/types/member";
import CityThemesClient, { type CityThemeMemberRow } from "@/components/CityThemesClient";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { withPublicMemberPhotoUrls } from "@/lib/memberPhotos";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("themes");
}

// ---------- Data helpers ----------

function getMembers(city: string): Member[] {
  try {
    const fp = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "members.json");
    return withPublicMemberPhotoUrls(
      JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf-8")) as Member[]
    );
  } catch {
    return [];
  }
}

function getMemberActivity(city: string): Record<string, MemberActivity> | null {
  try {
    const fp = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "members_activity.json");
    const activity = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf-8")
    ) as Record<string, MemberActivity>;
    return Object.fromEntries(
      Object.entries(activity).filter(([, entry]) => entry.classification_status === "classified")
    );
  } catch {
    return null;
  }
}

// ---------- Metadata ----------

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (
    !municipality
    || municipality.minutes_access === "restricted"
    || !hasCityCapability(city, "themes")
  ) notFound();

  const name = municipality?.council_name ?? "市町村議会";
  const title = `テーマ別議員 - ${name}`;
  return buildPageMetadata({
    title,
    description: `${name}の質問記録を、政策テーマ別に整理して表示します。`,
    path: `/${city}/themes`,
  });
}

// ---------- Page ----------

export default async function CityThemesPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (
    !municipality
    || municipality.minutes_access === "restricted"
    || !hasCityCapability(city, "themes")
  ) notFound();

  const members = getMembers(city);
  const activity = getMemberActivity(city) ?? {};

  const rows: CityThemeMemberRow[] = members.map((member) => {
    const key = member.name.replace(/\s/g, "");
    const act = activity[key];

    return {
      name: member.name,
      seat_number: member.seat_number,
      faction: member.faction ?? "",
      photo_url: member.photo_url,
      generated_topics: act?.generated_topics ?? [],
      themes: [...new Set(act?.themes ?? [])],
    };
  });

  return (
    <div className="mx-auto max-w-4xl">
      <nav aria-label="パンくず" className="mb-2 text-sm text-[#2A5298]">
        <Link href={`/${city}`} className="inline-flex min-h-11 items-center hover:underline">← {municipality.council_name}</Link>
      </nav>
      <h1 className="text-2xl font-bold text-[#1B3A6B]">テーマ別の質問記録</h1>
      <p className="mt-2 mb-5 text-base text-[#4A5568]">
        テーマを選び、議員名から質問履歴と原文を確認できます。AIによる分類を含みます。
      </p>
      <Suspense fallback={<p role="status">議員一覧を読み込んでいます。</p>}>
        <CityThemesClient city={city} rows={rows} />
      </Suspense>
      <aside className="mt-6 border-t border-[#CBD5E0] pt-4 text-sm text-[#4A5568]">
        <p>役職や質問機会、収録範囲によって記録には差があります。テーマの有無は議員の活動全体を示すものではありません。正式な会議録と速報の区別は各議員の質問履歴に表示しています。</p>
        <div className="flex flex-wrap gap-x-5 font-semibold text-[#2A5298] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:underline">
          <Link href="/methodology">算出方法と中立性</Link>
          <Link href="/terms#correction-request">訂正の依頼</Link>
          <Link rel="nofollow" prefetch={false} href={`/search?city=${city}&cityName=${encodeURIComponent(municipality.name)}`}>この議会で検索</Link>
        </div>
      </aside>
    </div>
  );
}
