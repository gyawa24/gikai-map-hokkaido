import Link from "next/link";
import { buildPageMetadata } from "@/lib/metadata";
import { formatArticleDate, getArticles } from "@/lib/articles";

export const metadata = buildPageMetadata({
  title: "読みもの",
  description: "地方議会ドットコムの読みもの。議会質問の背景、議員インタビュー、議事録の読みどころを市民向けに紹介します。",
  path: "/articles",
});

export const revalidate = 86400;

export default async function ArticlesPage() {
  const articles = await getArticles();

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-[#1B3A6B]">読みもの</h1>
        <p className="mt-2 text-base text-[#4A5568]">議会での質問と答弁から、地域の課題や政策の背景を読み解きます。</p>
      </header>
      {articles.length === 0 ? (
        <p className="rounded-lg border border-[#CBD5E0] bg-white p-6">まだ記事はありません。</p>
      ) : (
        <ul className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
          {articles.map((article) => (
            <li key={article.slug}>
              <Link href={`/articles/${article.slug}`}
                className="group grid gap-3 p-5 transition-colors hover:bg-[#F4F6F9] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2A5298] sm:grid-cols-[9rem_1fr] sm:p-6">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums text-[#4A5568] sm:flex-col sm:items-start">
                  <span className="font-bold text-[#2A5298]">{article.category}</span>
                  <time dateTime={article.date}>{formatArticleDate(article.date)}</time>
                  <span>約{article.readingMinutes}分</span>
                </div>
                <div>
                  <h2 className="text-xl font-bold leading-snug text-[#1B3A6B] group-hover:underline">{article.title}</h2>
                  <p className="mt-2 text-base text-[#4A5568]">{article.summary}</p>
                  {article.tags.length > 0 && <p className="mt-3 text-sm text-[#4A5568]">{article.tags.join("　")}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
