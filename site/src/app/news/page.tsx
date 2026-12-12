import Link from "next/link";
import { getNews, categoryClass } from "@/lib/news";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata = buildPageMetadata({
  title: "お知らせ・更新情報",
  description:
    "地方議会ドットコムの新機能・改善・自治体追加などのお知らせを時系列でご覧いただけます。",
  path: "/news",
});

function formatDateJa(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

export default function NewsPage() {
  const items = getNews();

  const months = new Map<string, typeof items>();
  for (const item of items) {
    const month = item.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month)?.push(item);
  }

  return (
    <article className="mx-auto max-w-3xl">
      <h1 className="mb-5 text-2xl font-bold text-[#1B3A6B]">お知らせ・更新情報</h1>
      {items.length === 0 && <p>まだお知らせはありません。</p>}
      <div className="space-y-3">
        {[...months].map(([month, entries], index) => (
          <details key={month} open={index === 0} className="rounded-lg border border-[#CBD5E0] bg-white">
            <summary className="cursor-pointer px-4 py-4 font-bold text-[#1B3A6B] sm:px-6">
              {month.replace(/^(\d{4})-0?(\d+)$/, "$1年$2月")}
              <span className="ml-3 text-sm font-normal tabular-nums text-[#4A5568]">{entries.length}件</span>
            </summary>
            <ol className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
              {entries.map((item, i) => (
                <li key={i} className="p-4 sm:p-6">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#4A5568]">
                    <time dateTime={item.date} className="tabular-nums">{formatDateJa(item.date)}</time>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${categoryClass(item.category)}`}>{item.category}</span>
                  </div>
                  <h2 className="mt-2 text-lg font-bold text-[#1B3A6B]">{item.title}</h2>
                  <p className="mt-2 whitespace-pre-wrap text-[#4A5568] [overflow-wrap:anywhere]">{item.body}</p>
                </li>
              ))}
            </ol>
          </details>
        ))}
      </div>
      <Link href="/" className="mt-4 inline-flex min-h-11 items-center text-sm text-[#2A5298] hover:underline">トップへ戻る</Link>
    </article>
  );
}
