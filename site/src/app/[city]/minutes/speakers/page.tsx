import type { Metadata } from "next";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import MinutesSourceLink from "@/components/MinutesSourceLink";
import SpeakerFinder from "@/components/SpeakerFinder";
import { buildPageMetadata } from "@/lib/metadata";
import { minutesDateLabel } from "@/lib/minutesIndexPresentation";
import { getMunicipality } from "@/lib/municipalities";
import { speakerDirectory } from "@/lib/speakerDirectory";
import { buildBreadcrumbList } from "@/lib/structuredData";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{city:string}>;
  searchParams: Promise<Record<string,string | string[] | undefined>>;
};

const rawBase = "https://raw.githubusercontent.com/" + [
  process.env.GIKAI_REPO_OWNER ?? "gyawa24", process.env.GIKAI_REPO_NAME ?? "gikai-map-hokkaido",
  process.env.GIKAI_REPO_BRANCH ?? "main", "site/data",
].join("/");
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]";

export async function generateMetadata({params,searchParams}: Props): Promise<Metadata> {
  const {city} = await params;
  const m = getMunicipality(city);
  if (!m || !speakerDirectory(city)) notFound();
  return {
    ...buildPageMetadata({
      title: m.council_name + "の発言者・発言内容を検索",
      description: m.council_name + "の本会議の発言を氏名や役職、キーワードで検索できます。開催日、会議名、本文の抜粋から出典の会議録に進めます。",
      path: "/" + city + "/minutes/speakers",
    }),
    ...(Object.keys(await searchParams).length ? {robots:{index:false, follow:true}} : {}),
  };
}

export default async function SpeakerPage({ params, searchParams }:Props) {
  const {city} = await params;
  const m = getMunicipality(city);
  const directory = speakerDirectory(city);
  if (!m || !directory) notFound();
  const {source, days} = directory;
  const base = "/" + city + "/minutes";
  const paramsIn = await searchParams;
  if (["q","speaker","meeting","schedule","op"].some(key => Array.isArray(paramsIn[key]))) notFound();
  const get = (key:string) => typeof paramsIn[key] === "string" ? paramsIn[key] : "";
  const initial = {
    q:get("q"), speaker:get("speaker"),
    op:get("op") === "or" ? "or" as const : "and" as const,
    meeting:get("meeting"), schedule:get("schedule"),
  };
  const scope = days.filter(day => (!initial.meeting || String(day.id) === initial.meeting) &&
    (!initial.schedule || String(day.schedule) === initial.schedule));
  if ((initial.schedule && !initial.meeting) || !scope.length) notFound();
  const scopeLabel = initial.meeting ? [scope[0].meeting, initial.schedule && scope[0].date].filter(Boolean).join("　") : "";
  const period = minutesDateLabel({start_date:days[days.length-1].date, end_date:days[0].date, date_precision:"day"});
  const breadcrumb = [
    {name:"トップ",path:"/"}, {name:m.council_name,path:"/" + city},
    {name:"議事録",path:base}, {name:"発言者検索",path:base+"/speakers"},
  ];
  return <div className="mx-auto w-full max-w-3xl">
    <JsonLd data={buildBreadcrumbList(breadcrumb)} />
    <nav className="mb-3 flex flex-wrap items-center gap-x-2 text-sm text-[#4A5568]" aria-label="パンくず">
      {breadcrumb.slice(0,-1).map(c => <span key={c.path}><a className={link} href={c.path}>{c.name}</a>　›</span>)}
      <span aria-current="page">発言者検索</span>
    </nav>
    <h1 className="text-2xl font-bold leading-snug text-[#1B3A6B]">{m.council_name}の発言を探す</h1>
    <p className="mt-2 text-base text-[#4A5568]">{period}の本会議、{new Set(days.map(day=>day.id)).size}会議・{days.length}日分が対象です。</p>
    <p className="mt-1 text-sm leading-relaxed text-[#4A5568]">{source.notice}</p>
    <div className="mb-3 flex flex-wrap gap-x-5">
      <MinutesSourceLink source={{label:source.catalogLabel,url:source.catalog}} />
      <a className={link} href={base + "#topics"}>話題から探す</a>
    </div>
    <SpeakerFinder key={JSON.stringify([city, initial])} city={city} rawBase={rawBase} sourceLabel={source.label} scopeLabel={scopeLabel} initial={initial} />
    <a className={link} href={base}>{m.council_name}の議事録一覧へ</a>
  </div>;
}
