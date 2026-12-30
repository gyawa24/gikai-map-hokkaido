import type { Metadata } from "next";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import { MaterialHeading, SourceLink } from "@/components/CouncilMaterials";
import QuestionNotices from "@/components/QuestionNotices";
import { buildPageMetadata } from "@/lib/metadata";
import { getMunicipality } from "@/lib/municipalities";
import { getQuestionNotices, noticeCities } from "@/lib/questionNotices";
import { buildBreadcrumbList } from "@/lib/structuredData";

type Props = { params: Promise<{ city: string }> };

export function generateStaticParams() {
  return noticeCities().map(city => ({ city }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { city } = await params;
  const council = getMunicipality(city);
  if (!council || !getQuestionNotices(city)) notFound();
  return buildPageMetadata({
    title: council.council_name + "の一般質問通告書",
    description: council.council_name + "の一般質問で事前に届け出た項目を議員名やキーワードで検索できます。質問予定日、発言順と公式PDFの該当ページを掲載します。",
    path: "/" + city + "/notices",
  });
}

export default async function NoticesPage({ params }: Props) {
  const { city } = await params;
  const council = getMunicipality(city);
  const archive = getQuestionNotices(city);
  if (!council || !archive) notFound();
  const base = "/" + city;
  return (
    <div className="mx-auto w-full max-w-3xl [overflow-wrap:anywhere]">
      <JsonLd data={buildBreadcrumbList([
        { name: "トップ", path: "/" },
        { name: council.council_name, path: base },
        { name: "一般質問通告書", path: base + "/notices" },
      ])} />
      <MaterialHeading municipality={council} title={council.council_name + "の一般質問通告書"}>
        <p>議員が事前に届け出た質問の項目です。日付や順番は通告時の予定で、当日の発言や答弁と異なる場合があります。</p>
        <div className="flex flex-wrap items-center gap-x-5">
          <SourceLink href={archive.index}>議会の審議日程</SourceLink>
          <a className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4" href={base + "/minutes"}>
            収録済みの議事録を見る →
          </a>
        </div>
      </MaterialHeading>
      <QuestionNotices sessions={archive.sessions} base={base + "/notices"} />
    </div>
  );
}
