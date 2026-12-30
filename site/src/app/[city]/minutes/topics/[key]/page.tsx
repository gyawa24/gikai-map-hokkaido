import NoticeLinks from "@/components/NoticeLinks";
import { PolicyProgress } from "@/components/PolicyProgress";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import MinutesSourceLink from "@/components/MinutesSourceLink";
import { buildPageMetadata } from "@/lib/metadata";
import { getMinutesCatalogSource } from "@/lib/minutesSource";
import { getCityTopics } from "@/lib/cityTopics";
import { getMunicipalities } from "@/lib/municipalities";
import { buildBreadcrumbList } from "@/lib/structuredData";
import { loadCityTopic, topicHref } from "@/lib/loadCityTopic";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{city:string; key:string}>;
  searchParams: Promise<{page?: string | string[]}>;
};

async function readTopic({params, searchParams}: Props) {
  const [{city,key}, {page}] = await Promise.all([params, searchParams]);
  if (Array.isArray(page)) notFound();
  return loadCityTopic(city, key, page);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const {municipality:m, topic, rows, page, url, source} = await readTopic(props);
  const words = topic.forms.map(form => "「" + form + "」").join("、");
  const names = [...new Set(rows.map(r => r.speaker))].slice(0,3).join("、");
  return buildPageMetadata({
    title: m.council_name + "の「" + topic.term + "」に関する発言" + (page > 1 ? "（" + page + "ページ目）" : ""),
    description: m.council_name + "で" + words + "を含む" + (source ? "発言" : "質問・答弁") + "は、収録した" +
      topic.meetings + "会議で" + topic.count + "件。" + names + "などの発言を開催日・会議名とともに抜粋し、出典の会議録を案内します。",
    path: url,
  });
}

const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]";

function displayDate(iso:string) {
  const [year, month, day] = iso.split("-");
  return year + "年" + Number(month) + "月" + Number(day) + "日";
}

export default async function CityTopicPage(props: Props) {
  const {municipality:m, topic, rows, page, total, url, source, today} = await readTopic(props);
  const base = "/" + m.slug + "/minutes";
  const search = "/search?" + new URLSearchParams({
    q:topic.forms.join(" "), city:m.slug, source:"minutes", ...(topic.forms.length > 1 ? {op:"or"} : {}),
  });
  const mark = new RegExp("(" + topic.forms.join("|") + ")", "gu");
  const otherCities = getMunicipalities().filter(c => c.slug !== m.slug &&
    getCityTopics(c.slug).some(t => t.key === topic.key));
  const crumbs = [
    {name:"トップ",path:"/"}, {name:m.council_name,path:"/" + m.slug},
    {name:"議事録",path:base}, {name:topic.term,path:url},
  ];
  return <div className="mx-auto w-full max-w-3xl">
    <JsonLd data={buildBreadcrumbList(crumbs)} />
    <nav className="flex flex-wrap items-center gap-x-2 text-sm text-[#4A5568]" aria-label="パンくず">
      {crumbs.slice(0,-1).map(c => <span key={c.path}>
        <a className="inline-flex min-h-11 items-center underline underline-offset-4" href={c.path}>{c.name}</a>
        <span aria-hidden="true">　›</span>
      </span>)}
      <span aria-current="page">{topic.term}</span>
    </nav>
    <header className="mb-4 mt-2">
      <h1 className="text-2xl font-bold leading-snug text-[#1B3A6B]">{m.council_name}の「{topic.term}」に関する発言</h1>
      <p className="mt-2 text-base text-[#4A5568]">
        <strong className="text-[#1B3A6B]">{topic.meetings}会議で{topic.count.toLocaleString("ja-JP")}件</strong>の{source ? "発言" : "質問・答弁"}が見つかりました。
      </p>
      <p className="mt-1 text-sm leading-relaxed text-[#4A5568]">
        {topic.forms.length > 1 && <>「{topic.forms.join("」「")}」のいずれかを含む発言を、表記が複数あっても1件と数えています。</>}
        開催日の新しい順に、最初に語句が出てくる箇所を抜粋しています。{source ? source.notice + "議長などの進行を除き、質問と答弁は区別していません。" : "発言者は会議録の表記です。"}
      </p>
      <div className="flex flex-wrap gap-x-5">
        <MinutesSourceLink source={getMinutesCatalogSource(m)} />
        {source && <a rel="nofollow" href={base + "/speakers?" + new URLSearchParams({q:topic.forms.join(" "), op:"or"})} className={link}>発言者名で絞り込む</a>}
        {otherCities.length > 0 && <a href={"/compare/" + topic.key} className={link}>他の議会の発言と比較する →</a>}
        <a rel="nofollow" href={search} className={link}>この議会の議事録を検索</a>
      </div>
    </header>
    {page === 1 && <NoticeLinks city={m.slug} terms={topic.forms} />}
    {page===1 && <PolicyProgress today={today} city={m.slug} topicKey={topic.key} rows={rows} />}
    {total > 1 && <p className="mb-2 text-right text-sm text-[#4A5568]">{page} / {total} ページ</p>}
    <div id="speeches" className="scroll-mt-24 space-y-5">
      {rows.map((r,i) => {
        const href = r.sourceUrl || base + "/" + r.id + "/records/" + r.part + "#minute-" + r.schedule + "-" + r.minute;
        const parts = r.quote.split(mark);
        const showHeading = !i || rows[i-1].id !== r.id || rows[i-1].schedule !== r.schedule;
        return <div key={href + ":" + r.minute}>
          {showHeading && <h2 className="mb-2 mt-6 flex flex-wrap items-baseline gap-x-3 text-base font-semibold text-[#1B3A6B]">
            <time dateTime={r.date}>{displayDate(r.date)}</time>
            <a href={base + "/" + r.id} className="text-sm font-normal text-[#2A5298] underline underline-offset-4">{r.meeting}</a>
          </h2>}
          <article className="rounded-xl border border-[#CBD5E0] bg-white px-4 pb-2 pt-4 sm:px-5">
            <h3 className="flex items-baseline gap-3 font-bold text-[#1B3A6B]">
              <span className="shrink-0 rounded bg-[#E8EEF7] px-2 py-1 text-sm text-[#2A5298]">{r.vote ? "提案説明" : r.kind}</span>
              {r.speaker}
            </h3>
            <blockquote cite={href} className="mt-3 whitespace-pre-wrap text-base leading-[1.85] text-[#1A202C] [overflow-wrap:anywhere]">
              {parts.map((part,j) => j % 2 ? <mark key={j} className="bg-[#FDEBAA] text-inherit">{part}</mark> : part)}
            </blockquote>
            {r.vote && <div className="mt-3 rounded-lg bg-[#E8EEF7] px-3 pb-2">
              <a className={link} href={base+"/"+r.id+"/records/"+r.vote.part+"#minute-"+r.schedule+"-"+r.vote.minute}>議案第{r.vote.number}号　{r.vote.result}　採決の原文へ →</a>
              <p className="text-sm text-[#4A5568]">同じ日の議案番号から自動照合。議案全体の採決結果です。事業の実施状況は別途ご確認ください。</p>
            </div>}
            <div className="mt-1 text-right">
              {source && r.sourceUrl ? (
                <div className="flex flex-wrap justify-end gap-x-5">
                  <a rel="nofollow" className={link} href={base + "/speakers?" + new URLSearchParams({speaker:r.speaker})}>同じ発言者名で探す</a>
                  <MinutesSourceLink source={{url:r.sourceUrl,label:source.label}} />
                </div>
              ) : <a href={href} className={link} aria-label={displayDate(r.date) + " " + r.speaker + "の発言を原文で読む"}>この発言を原文で読む <span aria-hidden="true">　→</span></a>}
            </div>
          </article>
        </div>;
      })}
    </div>
    {total > 1 && <nav className="my-4 flex flex-wrap items-center justify-between gap-2" aria-label="発言一覧のページ">
      {page > 1 ? <a className={link} rel="prev" href={topicHref(m.slug, topic.key, page-1)}>← 前のページ</a> : <span />}
      <span className="text-sm tabular-nums text-[#4A5568]">{page} / {total} ページ</span>
      {page < total ? <a className={link} rel="next" href={topicHref(m.slug, topic.key, page+1)}>次のページ →</a> : <span />}
    </nav>}
    {otherCities.length > 0 && <section className="mt-8 border-t border-[#CBD5E0] pt-5">
      <h2 className="text-lg font-bold text-[#1B3A6B]">ほかの議会で「{topic.term}」を読む</h2>
      <div className="mt-1 flex flex-wrap gap-x-5">
        {otherCities.map(c => <a key={c.slug} href={topicHref(c.slug,topic.key,1)} className={link}>{c.council_name}</a>)}
      </div>
    </section>}
    <a href={base + "#topics"} className={link}>{m.council_name}のほかの話題を探す</a>
  </div>;
}
