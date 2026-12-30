import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import { comparisonTopics } from "@/lib/comparisonTopics";
import { summarizeComparison } from "@/lib/comparison.mjs";
import { readComparisonRows } from "@/lib/loadCityTopic";
import { speakerDirectory } from "@/lib/speakerDirectory";
import { buildPageMetadata } from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";
import CompareCouncils from "./CompareCouncils";

type Props = {params: Promise<{key:string}>};

export const dynamicParams = false;
export function generateStaticParams() {
  return comparisonTopics.map(t => ({key:t.key}));
}

async function read({params}:Props) {
  const {key} = await params;
  const topic = comparisonTopics.find(t => t.key === key);
  if (!topic) notFound();
  return topic;
}

export async function generateMetadata(props: Props) {
  const topic = await read(props);
  return buildPageMetadata({
    title:"「" + topic.term + "」に関する議会の発言を比較｜北海道の" + topic.councils.length + "議会",
    description:"北海道の議会で「" + topic.term + "」について誰が何を述べたか、自治体別に議事録の抜粋を比較。開催年や議会を選び、日付・会議名・発言者と原文を確認できます。",
    path:"/compare/" + topic.key,
  });
}

export default async function ComparisonPage(props: Props) {
  const {term, forms, councils, key} = await read(props);
  const items = await Promise.all(councils.map(async c => {
    const rows = await readComparisonRows(c.slug,key);
    return {slug:c.slug, name:c.name, source:speakerDirectory(c.slug)?.source ?? null,
      periods:summarizeComparison(rows,c)};
  }));
  return <div className="mx-auto w-full max-w-4xl [overflow-wrap:anywhere]">
    <JsonLd data={buildBreadcrumbList([{name:"トップ",path:"/"},{name:"議会の発言を比較",path:"/compare"},{name:term,path:"/compare/"+key}])} />
    <Link prefetch={false} className="inline-flex min-h-11 items-center text-sm text-[#2A5298] underline underline-offset-4" href="/compare">← 別のテーマを選ぶ</Link>
    <h1 className="mt-2 text-2xl font-bold leading-snug text-[#1B3A6B]">「{term}」に関する議会の発言を比較</h1>
    <p className="mt-3 text-sm leading-6 text-[#4A5568]">
      「{forms.join("」「")}」を含む発言を、議会ごとに1件ずつ抜粋しました。選んだ期間の中で最も新しい答弁を優先し、答弁がない場合は最も新しい質問か発言を紹介します。
      収録範囲は議会ごとに異なります。発言数から施策の実施状況や成果は判断できません。
    </p>
    <CompareCouncils items={items} topicKey={key} forms={forms}/>
    <footer className="mt-6 border-t border-[#CBD5E0] pt-3 text-sm leading-6 text-[#4A5568]">
      全収録期間で該当する発言が2日以上、計3件以上ある議会を五十音順に表示しています。1つの発言に語句が複数回あっても1件と数えます。日付の範囲は該当発言の最初と最後です。
      <Link prefetch={false} className="flex min-h-11 items-center text-[#2A5298] underline underline-offset-4" href="/sources">収録状況と出典を確認する →</Link>
    </footer>
  </div>;
}
