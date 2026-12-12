import Link from "next/link";
import { SourceLink } from "@/components/CouncilMaterials";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import TranscriptSegment from "@/components/TranscriptSegment";
import AIDisclaimer from "@/components/AIDisclaimer";
import FullTranscriptBlock from "@/components/FullTranscriptBlock";
import { getSession, getSessionSummaries } from "@/lib/cityData";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import {
  getSessionSourceLabel,
  getSessionWatchUrl,
} from "@/lib/sessionSources";
import { buildPageMetadata } from "@/lib/metadata";

export const dynamicParams = false;

function formatDate(dateStr: string): string {
  return dateStr.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, "$1年$2月$3日");
}

function videoAt(youtubeId?: string, time?: string) {
  if (!youtubeId || !time || !/^\d+(?::[0-5]\d){1,2}$/.test(time)) return;
  const seconds = time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&t=${seconds}s`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string; id: string }>;
}): Promise<Metadata> {
  const { city, id } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  const session = getSession(city, id);

  if (!session) {
    return { title: `動画・速報 - ${cityName}議会` };
  }

  const dateLabel = formatDate(session.date);
  const title = `動画・速報｜${session.title}（${dateLabel}） - ${cityName}議会`;
  const firstSummary = session.segments.find((s) => s.summary)?.summary;
  const description = firstSummary
    ? `動画のAI要約　${firstSummary.slice(0, 100)}`
    : session.committee
    ? `${session.committee} — ${dateLabel}の録画配信`
    : `${cityName}議会 ${dateLabel}の録画配信`;

  return buildPageMetadata({
    title,
    description,
    path: `/${city}/sessions/${id}`,
  });
}

export async function generateStaticParams() {
  const { getMunicipalities } = await import("@/lib/municipalities");
  const { getCityCapability } = await import("@/lib/cityCapabilities");
  const params: { city: string; id: string }[] = [];
  for (const m of getMunicipalities()) {
    if (!m.active) continue;
    if (!getCityCapability(m.slug).capabilities.sessions) continue;
    for (const session of getSessionSummaries(m.slug)) {
      params.push({ city: m.slug, id: session.id });
    }
  }
  return params;
}

export default async function CitySessionPage({
  params,
}: {
  params: Promise<{ city: string; id: string }>;
}) {
  const { city, id } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "sessions")) notFound();

  const session = getSession(city, id);
  if (!session) notFound();

  const hasSegments = session.segments.length > 0;
  const hasFullTranscript = !!session.full_transcript?.trim();
  const hasContent = hasSegments || hasFullTranscript;
  const cityName = municipality.name;
  const watchUrl = getSessionWatchUrl(session);
  const watchLabel = getSessionSourceLabel(session);
  const recordings = session.source_segments?.filter((entry) => entry.view_url) ?? [];

  return (
    <div className="mx-auto max-w-3xl">
      <nav aria-label="パンくず" className="flex flex-wrap items-center gap-x-2 text-sm text-[#2A5298]">
        <Link href={`/${city}`} className="inline-flex min-h-11 items-center hover:underline">{municipality.council_name}</Link>
        <span aria-hidden="true">›</span>
        <Link href={`/${city}/sessions`} className="inline-flex min-h-11 items-center hover:underline">動画・速報一覧</Link>
      </nav>
      <h1 className="mb-2 text-2xl font-bold text-[#1B3A6B]">{session.title}</h1>
      <p className="mb-3 text-sm text-[#4A5568]">
        {formatDate(session.date)}{session.committee && ` ・ ${session.committee}`} ・ {hasContent ? "速報版" : "録画配信"}
      </p>
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-1">
        {watchUrl ? <SourceLink href={watchUrl} primary>{watchLabel}</SourceLink> : <span>動画のリンクは未登録です。</span>}
        {hasCityCapability(city, "minutes") && (
          <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] hover:underline" href={`/${city}/minutes`}>公式議事録の一覧 →</Link>
        )}
      </div>
      {hasContent && (
        <section>
          <AIDisclaimer sourceLabel={watchUrl ? watchLabel : "公式資料"} />
          {hasFullTranscript && <FullTranscriptBlock transcript={session.full_transcript ?? ""} />}
          {hasSegments && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-[#1B3A6B]">要約・文字起こし（{session.segments.length}部）</h2>
              {session.segments.map((seg) => (
                <TranscriptSegment
                  key={seg.index}
                  seg={seg}
                  city={city}
                  sessionId={id}
                  cityName={cityName}
                  sessionTitle={session.title}
                  videoUrl={videoAt(session.youtube_id, seg.start_time)}
                />
              ))}
            </div>
          )}
          {session.generated_at && <p className="mt-3 text-right text-sm text-[#4A5568]">作成日　{session.generated_at}</p>}
        </section>
      )}
      {recordings.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-bold text-[#1B3A6B]">議事ごとの録画（{recordings.length}件）</h2>
          <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
            {recordings.map((entry, index) => {
              const [title, ...rest] = entry.title.trim().split(/\n+/);
              return (
                <li className="px-4 py-2" key={index}>
                  <SourceLink href={entry.view_url}>{title || `録画${index + 1}`}</SourceLink>
                  {rest.length > 0 && (
                    <details className="text-sm text-[#4A5568]">
                      <summary className="min-h-11 cursor-pointer py-2">議事の内容</summary>
                      <p className="mb-3 whitespace-pre-wrap">{rest.join("\n")}</p>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!hasContent && <p className="mt-4 text-sm text-[#4A5568]">この動画の文字起こしは未収録です。</p>}
    </div>
  );
}
