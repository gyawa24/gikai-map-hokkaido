import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import JsonLd from "@/components/JsonLd";
import MinutesSourceLink from "@/components/MinutesSourceLink";
import { minuteAnchor } from "@/components/MinutesNavigation";
import { getCityTopics } from "@/lib/cityTopics";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getMinutesCatalogSource, getMinutesSource, safeMinutesSourceUrl } from "@/lib/minutesSource";
import { buildBreadcrumbList } from "@/lib/structuredData";
import { getRecordCatalog } from "@/lib/recordCatalog";
import { loadRecords } from "@/lib/loadRecords";
import { fetchCloudflareStaticAsset } from "@/lib/staticAssetFetch";
import { SITE_URL } from "@/lib/metadata";
import { isMinutesSession } from "@/lib/minutesSessionValidation";

export const dynamic = "force-dynamic";
type Route = {city:string; id:string; part:string};
type Props = {params:Promise<Route>};
const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4";

// ASSETSはこのデプロイと同じ公開台帳から作られたものだけを読む。
// 以前のビルド、開発環境、破損したファイルでは従来の会議単位の読込に戻す。
async function readPart(city:string, id:string, part:number, count:number) {
  try {
    const chunk = Math.floor((part - 1) / 4);
    const slot = (part - 1) % 4;
    const url = new URL(`/generated/record-pages/${city}/${id}-${chunk}.bin`, SITE_URL);
    const response = await fetchCloudflareStaticAsset(url);
    if (!response?.ok) return null;
    const bytes = await response.arrayBuffer();
    const header = new DataView(bytes, 0, 16);
    const from = slot === 0 ? 16 : header.getUint32(slot * 4 - 4, true);
    const to = header.getUint32(slot * 4, true);
    if (from < 16 || to <= from || to > bytes.byteLength) return null;
    const compressed = new Response(bytes.slice(from, to));
    const stream = compressed.body!.pipeThrough(new DecompressionStream("gzip"));
    const data: {city:string; part:number; count:number; session:unknown; sources:unknown[]} =
      await new Response(stream).json();
    const session = data.session;
    if (data.city !== city || data.part !== part || data.count !== count ||
        !Array.isArray(data.sources) || !isMinutesSession(session, id) ||
        session.schedules.length !== 1) return null;
    const schedule = session.schedules[0];
    if (!schedule.minutes.length) return null;
    const sources = [...new Set(data.sources.map(safeMinutesSourceUrl).filter((url): url is string => url !== null))];
    if (!safeMinutesSourceUrl(schedule.source_url) && !safeMinutesSourceUrl(session.source_url) &&
        sources.length === 1) schedule.source_url = sources[0];
    return {session, schedule, items:schedule.minutes};
  } catch {
    return null;
  }
}

const getPage = cache(async (city:string, id:string, part:string) => {
  const m = getMunicipality(city);
  const catalog = getRecordCatalog(city, id);
  if (!m || !catalog || !/^[1-9]\d{0,5}$/.test(part) || Number(part) > catalog.count) notFound();
  let data = await readPart(city, id, Number(part), catalog.count);
  if (!data) {
    const full = await loadRecords(city, id);
    if (!full) notFound();
    if (full === "unavailable") return null;
    data = {session:full.session, ...full.pages[Number(part) - 1]};
  }
  const {schedule,items} = data;
  const base = `/${city}/minutes/${id}`;
  const path = base + "/records/" + part;
  const day = schedule.name.replace(/^0?(\d+)月0?(\d+)日[－-]0?(\d+)号$/, "$1月$2日（第$3号）");
  const date = /^\d+月/.test(day) ? data.session.year + "年" + day : day;
  // 発言の境目をまたぐ語や、議長の進行だけに現れる語を見出しにしない。
  const text = items.filter(item => item.minute_type === "◆質問" || item.minute_type === "◎答弁")
    .map(item => item.text).join("\n");
  const matches = getCityTopics(city).flatMap(({key, forms}) => {
    let first = Infinity, count = 0, term = "";
    for (const form of forms) {
      const at = text.indexOf(form);
      if (at < 0) continue;
      if (at < first) {
        first = at;
        term = form;
      }
      for (let i = at; i >= 0; i = text.indexOf(form, i + form.length)) count++;
    }
    return count ? [{key, term, count, first}] : [];
  });
  const topics = matches.sort((a, b) => b.count - a.count || a.first - b.first).slice(0, 4);
  return {m,catalog,session:data.session,items,schedule,date,base,path,topics};
});

export async function generateMetadata({params}:Props):Promise<Metadata> {
  const route = await params;
  const page = await getPage(route.city, route.id, route.part);
  if (!page) return {title:"発言記録の読み込みに失敗しました", robots:{index:false}};
  const {m,session,items,date,path,catalog,topics} = page;
  const terms = topics.slice(0, 2).map(topic => topic.term);
  const names = [...new Set(items.filter(item => item.minute_type !== "○議長").map(item => item.title))];
  const speakers = names.slice(0, 4).join("、") || items[0].title;
  const number = route.part;
  return buildPageMetadata({
    title: `${m.council_name} ${terms.length ? terms.join("・") + "｜" : ""}${date} ${session.name}の発言（${number}/${catalog.count}）`,
    description: `${m.council_name}の${session.name}、${date}の発言原文。${terms.length ? "「" + terms.join("」「") + "」を含みます。" : ""}${speakers}${names.length > 4 ? "ほか" : ""}の発言と会議録の出典を確認できます。`,
    path,
  });
}

export default async function RecordsPage({params}:Props) {
  const route = await params;
  const page = await getPage(route.city, route.id, route.part);
  if (!page) return <section className="mx-auto max-w-3xl bg-white p-5">
    <h1 className="font-bold">発言記録を取得できませんでした</h1>
    <a className={link} href={`/${route.city}/minutes/${route.id}`}>会議のページに戻る</a>
  </section>;
  const {m,catalog,session,items,schedule,date,base,path,topics} = page;
  const number = Number(route.part);
  const source = getMinutesSource({session,schedule,fallback:getMinutesCatalogSource(m)});
  const crumbs = [
    {name:"トップ",path:"/"}, {name:m.council_name,path:"/" + m.slug},
    {name:"議事録",path:"/" + m.slug + "/minutes"}, {name:session.name,path:base},
    {name:date + "の発言 " + number, path},
  ];
  const navigation = <nav aria-label="発言のページ" className="flex items-center justify-between gap-2 py-2">
    {number > 1 ? <a className={link} rel="prev" href={base + "/records/" + (number - 1)}>← 前の発言</a> : <span/>}
    <span className="text-sm tabular-nums text-[#4A5568]">会議全体の {number} / {catalog.count} ページ</span>
    {number < catalog.count ? <a className={link} rel="next" href={base + "/records/" + (number + 1)}>次の発言 →</a> : <span/>}
  </nav>;
  return <div className="mx-auto w-full max-w-3xl">
    <JsonLd data={buildBreadcrumbList(crumbs)} />
    <nav aria-label="パンくず" className="flex flex-wrap items-center gap-x-2">
      {crumbs.slice(0,-1).map(crumb => <span key={crumb.path}><a href={crumb.path} className={link}>{crumb.name}</a> › </span>)}
      <span className="text-sm">発言記録</span>
    </nav>
    <h1 className="mt-3 text-2xl font-bold text-[#1B3A6B]">{m.council_name}　{session.name}</h1>
    <p className="mt-2 text-lg font-semibold">{date}の発言</p>
    <p className="mt-1 text-sm text-[#4A5568]">会議録の表記と発言順を保ち、質問・答弁・議長の発言を掲載しています。議題や名簿は会議のページで確認できます。</p>
    <MinutesSourceLink source={source} />
    {topics.length > 0 && (
      <nav aria-label="このページのキーワード" className="flex flex-wrap items-center gap-x-4 text-sm text-[#4A5568]">
        <span>同じ議会で探す</span>
        {topics.map(({key, term}) => (
          <a key={key} href={`/${m.slug}/minutes/topics/${key}`}
            className={`${link} min-w-11 justify-center hover:text-[#1B3A6B] focus-visible:ring-2 focus-visible:ring-[#2A5298]`}>{term}</a>
        ))}
      </nav>
    )}
    {navigation}
    <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
      {items.map(item => {
        const anchor = minuteAnchor(schedule, item);
        return <article key={anchor} id={anchor} className="scroll-mt-20 p-4 target:bg-[#FFF7E6] sm:p-6">
          <h2 className="mb-2 text-lg font-bold text-[#1B3A6B]">{item.title} <span className="text-sm font-normal text-[#4A5568]">{item.minute_type}</span></h2>
          <p className="whitespace-pre-wrap text-base leading-[1.95] [overflow-wrap:anywhere]">{item.text}</p>
          <div className="mt-2 flex flex-wrap gap-x-5">
            <a className={link} href={"#" + anchor}>この発言のリンク</a>
            <a className={link} href={base + "#" + anchor}>会議録で前後を読む</a>
          </div>
        </article>;
      })}
    </div>
    {navigation}
    <a className={link} href={base}>会議のページに戻る</a>
  </div>;
}
