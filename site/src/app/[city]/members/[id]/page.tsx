import NoticeLinks from "@/components/NoticeLinks";
import MemberEvidence, { DirectoryNotice } from "@/components/MemberEvidence";
import { needsReview } from "@/lib/memberEvidence";
import fs from "fs";
import path from "path";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import type { MemberActivity } from "@/types/member";
import rosters from "../../../../../data/_member-rosters.json";
import JsonLd from "@/components/JsonLd";
import { getMunicipality } from "@/lib/municipalities";
import MemberShareButtons from "@/components/MemberShareButtons";
import { withPublicMemberPhotoUrls } from "@/lib/memberPhotos";
import { absoluteUrl, buildPageMetadata } from "@/lib/metadata";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { factionName, rolesOf, uniqueSeat, type RosterMember } from "@/lib/memberRoster";
import { safeMinutesSourceUrl } from "@/lib/minutesSource";
import MemberPortrait from "@/components/MemberPortrait";
import MemberHistory from "./MemberHistory";
import { buildBreadcrumbList } from "@/lib/structuredData";
import { fetchCloudflareStaticAsset } from "@/lib/staticAssetFetch";

// Cloudflare Workers の静的アセットキャッシュは読み取り専用。
// 未生成の議員ページは request-time render にして、ISR キャッシュ書き込みを避ける。
export const dynamicParams = true;
export const dynamic = "force-dynamic";

const REPO_OWNER = process.env.GIKAI_REPO_OWNER ?? "gyawa24";
const REPO_NAME = process.env.GIKAI_REPO_NAME ?? "gikai-map-hokkaido";
const REPO_BRANCH = process.env.GIKAI_REPO_BRANCH ?? "main";
const RAW_BASE = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${REPO_BRANCH}`;

async function fetchRawJson<T>(remotePath: string): Promise<T | null> {
  try {
    const res = await fetch(`${RAW_BASE}/${remotePath}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

type MemberActivityShard = {
  version: 1;
  city: string;
  seat_number: number;
  member_name: string;
  activity: MemberActivity | null;
};

function publishableActivity(activity: MemberActivity | null | undefined): MemberActivity | null {
  return activity?.classification_status === "classified" ? activity : null;
}

function getActivityLocal(
  city: string,
  seatNumber: number,
  memberName: string
): MemberActivity | null | undefined {
  try {
    const shardPath = path.join(
      /*turbopackIgnore: true*/ process.cwd(),
      "public",
      "generated",
      "member-activity",
      city,
      `${seatNumber}.json`
    );
    const shard = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ shardPath, "utf-8")
    ) as MemberActivityShard;
    if (
      shard.city === city
      && shard.seat_number === seatNumber
      && shard.member_name.replace(/\s/g, "") === memberName.replace(/\s/g, "")
    ) return publishableActivity(shard.activity);
  } catch {
    // build前のローカル環境では従来の市単位データへフォールバックする。
  }

  try {
    const fp = path.join(
      /*turbopackIgnore: true*/ process.cwd(),
      "data",
      city,
      "members_activity.json"
    );
    const activity = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ fp, "utf-8")
    ) as Record<string, MemberActivity>;
    return publishableActivity(activity[memberName.replace(/\s/g, "")]);
  } catch {
    return undefined;
  }
}

async function getActivity(
  city: string,
  seatNumber: number,
  memberName: string
): Promise<MemberActivity | null> {
  const local = getActivityLocal(city, seatNumber, memberName);
  if (local !== undefined) return local;

  const assetUrl = new URL(
    `/generated/member-activity/${city}/${seatNumber}.json`,
    absoluteUrl("/")
  );
  const assetResponse = await fetchCloudflareStaticAsset(assetUrl);
  if (assetResponse?.ok) {
    try {
      const shard = (await assetResponse.json()) as MemberActivityShard;
      if (
        shard.city === city
        && shard.seat_number === seatNumber
        && shard.member_name.replace(/\s/g, "") === memberName.replace(/\s/g, "")
      ) return publishableActivity(shard.activity);
    } catch {
      // Vercel rollbackや旧デプロイでは従来のGitHub Rawへフォールバックする。
    }
  }

  const remote = await fetchRawJson<Record<string, MemberActivity>>(
    `site/data/${city}/members_activity.json`
  );
  return publishableActivity(remote?.[memberName.replace(/\s/g, "")]);
}

type Props = { params: Promise<{ city: string; id: string }> };

async function loadProfile(city: string, id: string) {
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "members") || !/^\d+$/u.test(id)) notFound();
  const members: RosterMember[] = withPublicMemberPhotoUrls((rosters as Record<string, RosterMember[]>)[city] ?? []);
  const seat = Number(id);
  const member = members.find(item => item.seat_number === seat);
  if (!member) notFound();
  // A provisional or reused number must not resolve to whichever person appears first.
  if (!uniqueSeat(members, seat)) redirect(`/${city}#members`);
  const hasRecords = municipality.minutes_access !== "restricted" && hasCityCapability(city, "themes");
  return { municipality, member, hasRecords };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city, id } = await params;
  const { municipality, member, hasRecords } = await loadProfile(city, id);
  if (needsReview(city, member.name)) return buildPageMetadata({
    title: member.name + "の過去の記録 - " + municipality.council_name,
    description: municipality.council_name + "での" + member.name + "の過去の記録です。現在の在籍状況は公式名簿をご確認ください。",
    path: "/" + city + "/members/" + member.seat_number,
  });
  const affiliation = member.party || factionName(member);
  return buildPageMetadata({
    title: `${member.name}${affiliation ? `（${affiliation}）` : ""} - ${municipality.council_name}`,
    description: `${municipality.council_name}の${member.name}議員の基本情報${hasRecords ? "と、収録した質問・質疑の記録" : ""}を掲載しています。`,
    path: `/${city}/members/${member.seat_number}`,
  });
}

const textLink = "inline-flex min-h-11 items-center rounded text-sm font-medium text-[#2A5298] underline decoration-[#CBD5E0] underline-offset-4 hover:text-[#1B3A6B] hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";

export default async function CityMemberDetailPage({ params }: Props) {
  const { city, id } = await params;
  const { municipality, member, hasRecords } = await loadProfile(city, id);
  const { council_name: councilName, name: cityName } = municipality;
  const activity = hasRecords ? await getActivity(city, member.seat_number, member.name) : null;
  const pending = needsReview(city, member.name);
  const affiliation = pending ? "" : factionName(member);
  const { roles, committees } = rolesOf(member);
  const fields = [
    ["選挙区", member.district],
    ["会派", affiliation],
    ["政党", member.party],
    ["役職", roles.join("、")],
    ["委員会", committees.join("、")],
    ["得票数", typeof member.votes === "number" ? `${member.votes.toLocaleString("ja-JP")}票` : ""],
  ].filter(([, value]) => !!value);
  const source = safeMinutesSourceUrl(member.source_url) ?? safeMinutesSourceUrl(member.source_pdf);
  const canonicalThemes = [...new Set(activity?.sessions.flatMap(item => item.canonical_topics ?? []))];
  const memberSearch = new URLSearchParams({ q: member.name.replace(/\s/g, ""), city, cityName });
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: councilName, path: `/${city}` },
    { name: member.name, path: `/${city}/members/${member.seat_number}` },
  ]);
  const profilePage = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    name: `${member.name} - ${councilName}`,
    url: absoluteUrl(`/${city}/members/${member.seat_number}`),
    mainEntity: {
      "@type": "Person",
      name: member.name,
      alternateName: member.furigana || undefined,
      image: pending ? undefined : member.photo_url || undefined,
      jobTitle: pending ? undefined : `${councilName}議員`,
      memberOf: pending ? undefined : { "@type": "GovernmentOrganization", name: councilName },
      affiliation: affiliation ? { "@type": "Organization", name: affiliation } : undefined,
    },
  };

  return (
    <div className="mx-auto max-w-3xl [overflow-wrap:anywhere]">
      <JsonLd data={[breadcrumb, profilePage]} />
      <nav aria-label="パンくず" className="mb-2 flex flex-wrap items-center gap-x-2 text-sm text-[#4A5568]">
        <Link className={textLink} href={`/${city}#members`} prefetch={false}>{councilName}の議員一覧</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{member.name}</span>
      </nav>
      <section id="profile" aria-labelledby="profile-name" className="scroll-mt-24 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 pb-2 sm:px-6 sm:pt-6">
        <div className="flex items-start gap-4 sm:gap-6">
          {!pending && <MemberPortrait key={member.photo_url} member={{ name: member.name, photo_url: member.photo_url }} large />}
          <div className="min-w-0 grow">
            <p className="text-sm tabular-nums text-[#4A5568]">{councilName}{pending ? "　過去の記録" : "　議席 " + member.seat_number + "番"}</p>
            <h1 id="profile-name" className="mt-1 text-2xl font-bold text-[#1B3A6B]">{member.name}</h1>
            {member.furigana && <p className="mt-1 text-sm text-[#4A5568]">{member.furigana}</p>}
            <a href="#activity" className={textLink}>質問・発言の記録へ ↓</a>
          </div>
        </div>
        {pending && <DirectoryNotice city={city} personal />}
        {!pending && fields.length > 0 && (
          <dl className="mt-4 grid gap-2 border-t border-[#E2E8F0] pt-4">
            {fields.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[4rem_1fr] items-baseline gap-x-3">
                <dt className="text-sm font-medium text-[#4A5568]">{label}</dt>
                <dd className="text-base leading-relaxed tabular-nums text-[#1A202C]">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {!pending && source && <a className={textLink} href={source} target="_blank" rel="noopener noreferrer">名簿の出典 ↗</a>}
        <div id="share" className="mt-4 flex scroll-mt-24 flex-wrap items-center justify-between gap-x-2 border-t border-[#E2E8F0] pt-2">
          <Link className={textLink} href={`/search?${memberSearch}`} prefetch={false} rel="nofollow">議員名で検索</Link>
          <MemberShareButtons
            memberName={member.name}
            cityName={cityName}
            factionLabel={pending ? undefined : affiliation || member.party}
            activitySummary={activity?.official_session_count != null ? `公式会議録の質問記録${activity.official_session_count}件（収録分）` : undefined}
            themes={canonicalThemes.slice(0, 3)}
          />
        </div>
      </section>
      <section id="activity" aria-labelledby="record-title" className="mt-6 scroll-mt-24">
        <h2 id="record-title" className="mb-3 text-xl font-bold text-[#1B3A6B]">質問・発言の記録</h2>
        {!pending && <NoticeLinks city={city} member={member.name} />}
        <MemberEvidence municipality={municipality} member={member} classified={!!activity} />
        {activity && (
          <MemberHistory
            city={city}
            cityName={cityName}
            memberName={member.name}
            activity={activity}
            canonicalThemes={canonicalThemes}
            leadership={roles.filter(role => /^(?:副)?議長$/u.test(role))}
          />
        )}
        {!activity && hasCityCapability(city, "minutes") && (
          <Link className={textLink} href={`/${city}/minutes`} prefetch={false}>{councilName}の会議一覧を見る →</Link>
        )}
      </section>
    </div>
  );
}
