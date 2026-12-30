import Link from "next/link";
import { comparisonTopics } from "@/lib/comparisonTopics";
import { buildPageMetadata } from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";
import JsonLd from "@/components/JsonLd";

export const metadata = buildPageMetadata({
  title: "北海道の議会の発言をテーマ別に比較",
  description: "北海道の議会で同じテーマについて誰が何を述べたか、開催年と自治体を選んで比較できます。会議名・発言者・議事録の原文を確認できます。",
  path: "/compare",
});

export default function ComparePage() {
  const groups = [...new Set(comparisonTopics.map(t => t.group))];
  const count = new Set(comparisonTopics.flatMap(t => t.councils.map(c => c.slug))).size;
  return <div className="mx-auto w-full max-w-4xl text-[#1B3A6B]">
    <JsonLd data={buildBreadcrumbList([{name:"トップ",path:"/"},{name:"議会の発言を比較",path:"/compare"}])} />
    <Link prefetch={false} href="/" className="inline-flex min-h-11 items-center text-sm text-[#2A5298] underline underline-offset-4">← トップ</Link>
    <h1 className="mt-2 text-2xl font-bold">議会の発言を比較</h1>
    <p className="mt-2 leading-7 text-[#4A5568]">北海道の{count}議会から{comparisonTopics.length}のテーマを集めました。テーマを選ぶと、同じ言葉を使った発言を自治体や開催年で絞り込めます。</p>
    <nav aria-label="分野" className="my-4 flex flex-wrap gap-x-4 border-y border-[#CBD5E0] py-2 text-sm">
      {groups.map((g,i) => <a key={g} href={"#group-" + i} className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4">{g}</a>)}
    </nav>
    {groups.map((g,i) => <section key={g} id={"group-" + i} className="mt-7 scroll-mt-24">
      <h2 className="mb-2 border-l-4 border-[#F7C948] pl-3 text-lg font-bold">{g}</h2>
      <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {comparisonTopics.filter(t => t.group === g).map(t =>
          <li key={t.key} className="border-b border-[#E2E8F0]">
            <a href={"/compare/" + t.key} className="flex min-h-12 items-center justify-between gap-2 py-2 font-semibold text-[#2A5298] hover:underline">
              {t.term}<span className="shrink-0 text-sm font-normal text-[#4A5568]">{t.councils.length}議会 →</span>
            </a>
          </li>)}
      </ul>
    </section>)}
    <p className="mt-8 text-sm leading-6 text-[#4A5568]">全収録期間で同じ語句の発言が2日以上、計3件以上ある議会を対象に、2議会以上で比較できるテーマを掲載しています。収録期間や会議の種類は議会ごとに異なります。</p>
    <Link prefetch={false} className="inline-flex min-h-11 items-center text-sm text-[#2A5298] underline underline-offset-4" href="/sources">収録状況と出典を確認する →</Link>
  </div>;
}
