import NoticeLinks from "@/components/NoticeLinks";
import { speakerDirectory } from "@/lib/speakerDirectory";
import fs from "fs";
import path from "path";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import type { MinutesIndexItem, MinutesEnriched } from "@/types/minutes";
import MinutesIndexClient from "@/components/MinutesIndexClient";
import MinutesSourceLink from "@/components/MinutesSourceLink";
import { MeetingFacts, additionalMeetings } from "@/components/MeetingFacts";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { getCityTopics } from "@/lib/cityTopics";
import { absoluteUrl, buildPageMetadata } from "@/lib/metadata";
import { claimsMinutesBodyIsMissing } from "@/lib/minutesPresentation";
import { latestKnownMeetingDate } from "@/lib/minutesIndexPresentation";
import { getMinutesCatalogSource } from "@/lib/minutesSource";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";
import { buildBreadcrumbList } from "@/lib/structuredData";
import { hasStructuredMinutes } from "@/lib/structured-minutes/loadStructuredMinutes";

export const dynamicParams = true;
export const dynamic = "force-dynamic";

const REPO_OWNER = process.env.GIKAI_REPO_OWNER ?? "gyawa24";
const REPO_NAME = process.env.GIKAI_REPO_NAME ?? "gikai-map-hokkaido";
const REPO_BRANCH = process.env.GIKAI_REPO_BRANCH ?? "main";
const RAW_BASE = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${REPO_BRANCH}`;

function rawUrl(remotePath: string): string {
  return `${RAW_BASE}/${remotePath}`;
}

type MinutesIndexResult = {
  items: MinutesIndexItem[];
  source: "local" | "remote" | "empty" | "error";
};

export function generateStaticParams() {
  return getCapabilityCityStaticParams("minutes");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  const title = `議事録 - ${cityName}`;
  const description = `${cityName}議会の公式議事録一覧です。本会議や委員会の会議録を開催年や会議名から探せます。`;
  return buildPageMetadata({
    title,
    description,
    path: `/${city}/minutes`,
  });
}

async function getMinutesIndex(city: string): Promise<MinutesIndexResult> {
  // 自治体によって data/{city}/minutes/index.json または data/{city}/index.json
  const candidates = [
    path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "minutes", "index.json"),
    path.join(/*turbopackIgnore: true*/ process.cwd(), "data", city, "index.json"),
  ];
  for (const fp of candidates) {
    if (!fs.existsSync(/*turbopackIgnore: true*/ fp)) continue;
    try {
      const data = JSON.parse(
        fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf-8")
      ) as MinutesIndexItem[];
      if (Array.isArray(data)) return { items: data, source: "local" };
      return { items: [], source: "error" };
    } catch {
      return { items: [], source: "error" };
    }
  }

  const remoteCandidates = [
    `site/data/${city}/minutes/index.json`,
    `site/data/${city}/index.json`,
  ];
  for (const remotePath of remoteCandidates) {
    try {
      const response = await fetch(rawUrl(remotePath), { cache: "no-store" });
      if (response.status === 404) continue;
      if (!response.ok) return { items: [], source: "error" };
      const data = (await response.json()) as MinutesIndexItem[];
      return Array.isArray(data)
        ? { items: data, source: "remote" }
        : { items: [], source: "error" };
    } catch {
      return { items: [], source: "error" };
    }
  }

  return { items: [], source: "empty" };
}

function getEnriched(city: string, councilId: number): MinutesEnriched | null {
  const fp = path.join(
    /*turbopackIgnore: true*/ process.cwd(),
    "data",
    city,
    "minutes",
    "enriched",
    `${councilId}.json`
  );
  try {
    return JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf-8")
    ) as MinutesEnriched;
  } catch {
    return null;
  }
}

function categoryLabel(typeLabel: string): string {
  if (
    typeLabel.includes("定例会") &&
    !typeLabel.includes("補正") &&
    !typeLabel.includes("委員会")
  )
    return "本会議・定例会";
  if (typeLabel.includes("臨時会")) return "本会議・臨時会";
  if (typeLabel.includes("予算特別委員会")) return "予算特別委員会";
  if (typeLabel.includes("決算特別委員会")) return "決算特別委員会";
  if (typeLabel.includes("委員会")) return "委員会";
  return "その他";
}

export default async function CityMinutesPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality) notFound();
  const cityName = municipality?.name ?? city;
  const councilName = municipality.council_name;
  const officialSource = getMinutesCatalogSource(municipality);

  const hasMinutes = hasCityCapability(city, "minutes");
  const { items: allItems, source: indexSource } = hasMinutes
    ? await getMinutesIndex(city)
    : { items: [], source: "empty" as const };
  const indexFailed = indexSource === "error" || (indexSource === "empty" && hasMinutes);
  const restricted = municipality.minutes_access === "restricted";

  const items = await Promise.all(
    allItems.map(async (item) => {
      // 一覧の表示だけで全会議の構造化データを外部取得しない。
      const structuredPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "structured-minutes", city, `${item.council_id}.json`);
      const hasStructured = !restricted && indexSource === "local"
        && fs.existsSync(/*turbopackIgnore: true*/ structuredPath)
        && await hasStructuredMinutes(city, String(item.council_id));
      const enriched = restricted ? null : getEnriched(city, item.council_id);
      return {
        ...item,
        tags: claimsMinutesBodyIsMissing(enriched) ? [] : enriched?.tags ?? [],
        category: categoryLabel(item.type_label),
        hasStructuredMinutes: hasStructured,
      };
    })
  );

  items.sort((a, b) => String(b.year ?? "").localeCompare(String(a.year ?? ""))
    || (b.sort_date ?? "").localeCompare(a.sort_date ?? ""));
  const firstYear = items.at(-1)?.year;
  const lastYear = items[0]?.year;
  const lastMeeting = latestKnownMeetingDate(items);
  const period = firstYear && lastYear ? firstYear === lastYear ? `${firstYear}年` : `${firstYear}〜${lastYear}年` : "";
  const restrictedNote = municipality.minutes_access_note;
  const facts = indexFailed || restricted ? [] : additionalMeetings(city, items);
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: `${cityName}議会`, path: `/${city}` },
    { name: "議事録", path: `/${city}/minutes` },
  ]);
  const collectionPage = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${cityName}議会の議事録一覧`,
    description: `${cityName}議会の本会議・委員会の議事録一覧ページです。`,
    url: absoluteUrl(`/${city}/minutes`),
    isPartOf: {
      "@type": "WebSite",
      name: "地方議会ドットコム",
      url: absoluteUrl("/"),
    },
    about: {
      "@type": "GovernmentOrganization",
      name: `${cityName}議会`,
    },
  };

  const topics = getCityTopics(city);
  const finder = speakerDirectory(city);
  const groups = [...new Set(topics.map(t => t.group))];
  return (
    <div className="mx-auto w-full max-w-3xl">
      <JsonLd data={[breadcrumb, collectionPage]} />
      <nav aria-label="パンくず" className="mb-3 flex flex-wrap items-center gap-2 text-sm text-[#4A5568]">
        <Link href="/" prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-[#1B3A6B]">トップ</Link>
        <span aria-hidden="true">›</span>
        <Link href={`/${city}`} prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-[#1B3A6B]">{councilName}</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">議事録</span>
      </nav>
      <section className="mb-4">
        <h1 className="mb-2 text-2xl font-bold text-[#1B3A6B]">{councilName}の議事録</h1>
        {!indexFailed && items.length > 0 && (
          <p className="text-base tabular-nums text-[#4A5568]">
            {period && `${period} · `}{items.length}会議を{restricted ? "一覧に掲載" : "収録"}。未収録の会議もあります。
          </p>
        )}
        {lastMeeting && <p className="my-1 text-sm text-[#4A5568]">{facts.length ? "本文を収録した会議の直近の開催日" : "一覧で確認できる直近の開催日"}　{lastMeeting}</p>}
        {(!facts.length || officialSource) && <MinutesSourceLink source={officialSource} />}
      </section>

      <NoticeLinks city={city} />
      {facts.length > 0 && <MeetingFacts rows={facts} />}

      {finder && (
        <section className="mb-4 rounded-xl border border-[#CBD5E0] bg-white px-4 py-3">
          <a href={`/${city}/minutes/speakers`} className="inline-flex min-h-11 items-center font-bold text-[#2A5298] underline underline-offset-4">
            発言者名・役職とキーワードで探す　→
          </a>
          <p className="text-sm leading-relaxed text-[#4A5568]">本会議{finder.days.length}日分の発言が対象です。{finder.source.notice}</p>
        </section>
      )}
      {topics.length > 0 && (
        // #topics へ戻るとブラウザが描画直後に open を付けるため、ネイティブの開閉状態を尊重する。
        <details suppressHydrationWarning className="mb-5 rounded-xl border border-[#CBD5E0] bg-white px-4 py-1">
          <summary className="cursor-pointer py-3 font-bold text-[#1B3A6B]">{finder ? "話題から発言を探す" : "話題から質問・答弁を探す"}
            <span className="ml-2 text-sm font-normal text-[#4A5568]">{groups.length}分野・{topics.length}テーマ</span>
          </summary>
          <div id="topics" className="scroll-mt-32">
            <nav aria-label="話題の分野" className="mb-2 flex flex-wrap gap-x-4 text-sm">
              {groups.map((group,i) => <a key={group} href={`#topic-group-${i}`}
                className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4">{group}</a>)}
            </nav>
            <p className="mb-4 text-sm text-[#4A5568]">2日以上にわたって3件以上の{finder ? "発言" : "質問・答弁"}がある話題です。数字は発言の件数です。</p>
            {groups.map((group,i) => (
              <section key={group} id={`topic-group-${i}`} className="mb-5 scroll-mt-24">
                <h2 className="mb-1 bg-[#E8EEF7] px-2 py-2 font-bold text-[#1B3A6B]">{group}</h2>
                <ul className="grid gap-x-5 sm:grid-cols-2">
                  {topics.filter(t => t.group === group).map(t => <li key={t.key} className="border-b border-[#E2E8F0]">
                    <a href={`/${city}/minutes/topics/${t.key}`} className="flex min-h-11 items-center justify-between gap-2 px-2 text-[#2A5298] hover:underline">
                      {t.term}<span className="shrink-0 text-sm tabular-nums text-[#4A5568]">{t.count.toLocaleString("ja-JP")}件　›</span>
                    </a>
                  </li>)}
                </ul>
              </section>
            ))}
          </div>
        </details>
      )}

      {restricted && (
        <div className="theme-alert mb-5 px-4 py-3">
          <p className="text-sm font-semibold text-[#7A5A00] mb-1">本サイトでの全文閲覧は一時停止中です</p>
          <p className="text-sm text-[#5A4500] leading-relaxed">
            {restrictedNote ?? `${cityName}公式サイトの著作権ポリシーで複製・転用に事前許可を要する旨が明記されているため、許諾確認が取れるまで本サイトでの全文閲覧を停止しています。データは保管しており、許諾後に公開を再開します。`}
          </p>
        </div>
      )}

      {indexFailed ? (
        <div role="alert" className="rounded-lg border border-[#E6C566] bg-[#FFF7E6] px-5 py-5 text-[#78451F]">
          <p className="font-semibold">議事録一覧を読み込めませんでした</p>
          <p className="mt-2 text-sm leading-relaxed">掲載状況を確認できない状態です。時間をおいて再読み込みするか、公式会議録ページでご確認ください。</p>
          <a href={`/${city}/minutes`} className="mt-3 inline-flex min-h-11 items-center font-medium underline underline-offset-2">一覧を再読み込みする</a>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-[#CBD5E0] bg-white px-6 py-8 text-[#4A5568]">
          現在、掲載されている議事録はありません。
          {municipality.minutes_status_note && <p className="mt-2 text-sm">{municipality.minutes_status_note}</p>}
        </div>
      ) : (
        <MinutesIndexClient
          items={items}
          city={city}
          minutesBasePath={`/${city}/minutes`}
          restricted={restricted}
        />
      )}
    </div>
  );
}
