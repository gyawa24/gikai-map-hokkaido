import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import HashTargetScroller from "@/components/structured-minutes/HashTargetScroller";
import SourceNotice from "@/components/structured-minutes/SourceNotice";
import StructuredMinutesTabs from "@/components/structured-minutes/StructuredMinutesTabs";
import { formatMeetingDate } from "@/components/structured-minutes/formatMeetingDate";
import { getMunicipality } from "@/lib/municipalities";
import { getMinutesCatalogSource, safeMinutesSourceUrl } from "@/lib/minutesSource";
import { buildPageMetadata } from "@/lib/metadata";
import { getPublishedMinutesIndexItem, getPublishedMinutesIndexResult } from "@/lib/minutesPublication";
import { getStructuredMinutesResult } from "@/lib/structured-minutes/loadStructuredMinutes";

export const dynamic = "force-dynamic";

type View = "turns" | "questions" | "topics";

type Props = {
  params: Promise<{ city: string; id: string }>;
  searchParams?: Promise<{
    page?: string | string[];
    view?: string | string[];
    q?: string | string[];
  }>;
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeView(value: string | string[] | undefined): View {
  value = firstValue(value);
  if (value === "turns" || value === "questions" || value === "topics") return value;
  return "questions";
}

function normalizePage(value: string | string[] | undefined): number {
  value = firstValue(value);
  const page = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function normalizeQuery(value: string | string[] | undefined): string {
  return (firstValue(value) ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
}

function clearSearchHref(basePath: string, view: View): string {
  const params = new URLSearchParams({ view });
  return `${basePath}?${params.toString()}`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city, id } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  if (
    municipality?.minutes_access === "restricted"
    || !(await getPublishedMinutesIndexItem(city, id))
  ) {
    return buildPageMetadata({
      title: `議事録 - ${cityName}議会`,
      description: `${cityName}議会の議事録`,
      path: `/${city}/minutes/${id}/turns`,
    });
  }
  return buildPageMetadata({
    title: `発言・質問項目別 - ${cityName}議会`,
    description: `${cityName}議会の議事録を発言単位・質問者別・質問項目別に整理した試験版ビューです。`,
    path: `/${city}/minutes/${id}/turns`,
  });
}

export default async function StructuredMinutesPage({ params, searchParams }: Props) {
  const { city, id } = await params;
  const { page: rawPage, view: rawView, q: rawQuery } = (await searchParams) ?? {};
  const view = normalizeView(rawView);
  const page = normalizePage(rawPage);
  const query = normalizeQuery(rawQuery);
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  if (!municipality || municipality.minutes_access === "restricted") notFound();
  const publication = await getPublishedMinutesIndexResult(city, id);
  if (publication.status === "absent") notFound();
  const result = publication.status === "available"
    ? await getStructuredMinutesResult(city, id)
    : { status: publication.status };
  if (result.status === "absent") notFound();
  if (result.status !== "available" || !("data" in result)) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <h1 className="text-2xl font-bold text-[#1B3A6B]">発言・質問項目別の記録を確認できませんでした</h1>
        <p className="mt-3 text-[#4A5568]">読み込みまたはデータの整合性を確認できませんでした。時間をおいて再度お試しください。</p>
        <div className="mt-5 flex gap-4">
          <a href={`/${city}/minutes/${id}/turns`} className="font-bold text-[#1B3A6B] underline">再読み込み</a>
          <Link href={`/${city}/minutes/${id}`} className="font-bold text-[#1B3A6B] underline">議事録詳細・公式会議録を確認</Link>
        </div>
      </div>
    );
  }
  const data = result.data;
  const catalogSource = getMinutesCatalogSource(municipality);
  const officialUrl = safeMinutesSourceUrl(data.source_document.official_url);
  const sourceLabel = officialUrl && (
    officialUrl === catalogSource?.url
    || /\/voices\/?(?:\?.*)?$/u.test(officialUrl)
    || /\/MinuteBrowse\.html$/u.test(officialUrl)
  ) ? "公式会議録の一覧・検索" : "公式掲載ページを確認";

  const publicTopicCount = data.topic_blocks.filter((topic) => topic.public_visible).length;
  const basePath = `/${city}/minutes/${id}/turns`;
  const meetingDates = [...new Set(data.turns.map((turn) => turn.meeting_date).filter(Boolean))]
    .sort();
  const meetingDateLabel = meetingDates.length > 1
    ? `${formatMeetingDate(meetingDates[0])}〜${formatMeetingDate(meetingDates.at(-1) ?? meetingDates[0])}`
    : formatMeetingDate(meetingDates[0] ?? data.source_document.meeting_date) || "開催日未確認";

  return (
    <div className="mx-auto w-full max-w-3xl">
      <HashTargetScroller />
      <nav className="mb-4 flex flex-wrap items-center gap-2 text-sm text-[#4A5568]" aria-label="パンくず">
        <Link href={`/${city}`} className="underline underline-offset-2 hover:text-[#1B3A6B]">
          {cityName}議会
        </Link>
        <span aria-hidden="true">›</span>
        <Link href={`/${city}/minutes`} className="underline underline-offset-2 hover:text-[#1B3A6B]">
          議事録
        </Link>
        <span aria-hidden="true">›</span>
        <Link href={`/${city}/minutes/${id}`} className="underline underline-offset-2 hover:text-[#1B3A6B]">
          議事録詳細
        </Link>
        <span aria-hidden="true">›</span>
        <span className="text-[#1A202C]">発言・質問項目別</span>
      </nav>

      <header className="mb-4">
        <h1 className="text-2xl font-bold leading-snug text-[#1B3A6B]">{data.source_document.title}</h1>
        <p className="mt-2 text-sm tabular-nums text-[#4A5568]">
          {meetingDates.length > 0 && (data.read_quality?.unknown_date_count ?? 0) > 0 ? "確認できた開催日" : "開催期間"}　{meetingDateLabel}
        </p>
      </header>

      <SourceNotice sourceDocument={data.source_document} quality={data.read_quality} sourceLabel={sourceLabel} />

      <Form
        action={basePath}
        className="mb-5 rounded-lg border border-[#CBD5E0] bg-white p-4"
      >
        <input type="hidden" name="view" value={view} />
        <label htmlFor="structured-minutes-query" className="text-sm font-bold text-[#1B3A6B]">
          この会議録内を検索
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id="structured-minutes-query"
            name="q"
            type="search"
            maxLength={100}
            defaultValue={query}
            placeholder="発言者名、質問項目、本文の語句"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#CBD5E0] bg-white px-3 py-2 text-base text-[#1A202C] outline-none transition-colors placeholder:text-[#4A5568] focus:border-[#1B3A6B] focus:ring-2 focus:ring-[#C5D0E6]"
          />
          <button
            type="submit"
            className="min-h-11 rounded-lg bg-[#1B3A6B] px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-[#142D54] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AA3CF] focus-visible:ring-offset-2"
          >
            検索
          </button>
          {query && (
            <Link
              href={clearSearchHref(basePath, view)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#CBD5E0] bg-white px-4 py-2 text-sm font-bold text-[#1B3A6B] transition-colors hover:bg-[#E8EEF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8AA3CF] focus-visible:ring-offset-2"
            >
              検索を解除
            </Link>
          )}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">
          発言者・本文・質問タイトル・質問項目・分類タグ・原文抜粋を対象に検索します。
        </p>
      </Form>

      <p className="mb-3 text-sm tabular-nums text-[#4A5568]">
        発言 {data.turns.length}件　質問のまとまり {data.question_blocks.length}件　公開中の質問項目 {publicTopicCount}件
      </p>

      <StructuredMinutesTabs
        data={data}
        view={view}
        page={page}
        basePath={basePath}
        query={query}
      />
    </div>
  );
}
