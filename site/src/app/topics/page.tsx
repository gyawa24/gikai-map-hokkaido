import Link from "next/link";
import { getCitizenTopics } from "@/lib/topics";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata = buildPageMetadata({
  title: "テーマ別議事録検索",
  description: "北海道の市町村議会と北海道議会の議事録を、子育て、除雪、防災などのテーマから探せます。",
  path: "/topics",
});

export default function TopicsPage() {
  const tags = getCitizenTopics();

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-[#1B3A6B]">テーマから議事録を探す</h1>
        <p className="mt-2 text-base text-[#4A5568]">
          暮らしに関わるテーマを選ぶと、関連する会議を自治体別に絞り込めます。
        </p>
      </header>
      {tags.length === 0 ? (
        <p className="rounded-lg border border-[#CBD5E0] bg-white p-5">現在、掲載されているテーマはありません。</p>
      ) : (
        <ul className="grid gap-px overflow-hidden rounded-xl border border-[#CBD5E0] bg-[#E2E8F0] sm:grid-cols-2 lg:grid-cols-3">
          {tags.map(({ tag, slug, count, aliases }) => (
            <li key={slug}>
              <Link href={`/topics/${slug}`} prefetch={false}
                className="block h-full bg-white p-4 transition-colors hover:bg-[#E8EEF7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2A5298] sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-lg font-bold text-[#1B3A6B]">{tag}</span>
                  <span className="text-sm tabular-nums text-[#4A5568]">{count}件 <span className="ml-1 text-[#2A5298]" aria-hidden="true">›</span></span>
                </div>
                <p className="mt-1 text-sm text-[#4A5568]">{aliases.filter((item) => item !== tag).slice(0, 4).join("、")}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-sm text-[#4A5568]">
        AIで分類した議事録が対象です。複数のテーマに当てはまる会議があります。
        <Link className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4" href="/search">キーワードで探す</Link>
      </p>
    </div>
  );
}
