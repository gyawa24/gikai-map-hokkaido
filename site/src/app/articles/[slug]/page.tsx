import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import {
  DEFAULT_OG_IMAGE,
  buildPageMetadata,
  absoluteUrl,
  SITE_NAME,
} from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";
import {
  formatArticleDate,
  getArticle,
  getArticles,
} from "@/lib/articles";

type Props = {
  params: Promise<{ slug: string }>;
};

export const revalidate = 86400;

function renderInlineMarkdown(text: string) {
  const nodes: ReactNode[] = [];
  const linkPattern = /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)]+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(text)) !== null) {
    const [raw, label, href] = match;
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const isExternal = href.startsWith("http");
    nodes.push(
      <a
        key={`${href}-${match.index}`}
        href={href}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer" : undefined}
        className="font-semibold text-[#2A5298] underline underline-offset-4 transition-colors hover:text-[#1B3A6B]"
      >
        {label}
      </a>
    );
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function parseMarkdownTable(markdown: string) {
  const rows = markdown
    .split("\n")
    .map((row) =>
      row
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim())
    )
    .filter((row) => row.length > 1);

  if (rows.length < 2) return null;
  const [head, separator, ...body] = rows;
  if (!separator.every((cell) => /^:?-{3,}:?$/.test(cell))) return null;

  return { head, body };
}

function ArticleBlock({ block }: { block: string }) {
  const table = block.startsWith("|") ? parseMarkdownTable(block) : null;
  const lines = block.split("\n");

  if (table) {
    return (
      <div className="overflow-x-auto rounded-lg border border-[#CBD5E0]">
        <table className="block w-full text-sm sm:table">
          <thead className="sr-only bg-[#F4F6F9] sm:not-sr-only sm:table-header-group">
            <tr>
              {table.head.map((cell) => (
                <th
                  key={cell}
                  scope="col"
                  className="px-3 py-2 text-left font-bold text-[#1B3A6B]"
                >
                  {renderInlineMarkdown(cell)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="block divide-y divide-[#CBD5E0] bg-white sm:table-row-group">
            {table.body.map((row, rowIndex) => (
              <tr key={`${row.join("-")}-${rowIndex}`} className="block py-2 sm:table-row sm:py-0">
                {row.map((cell, cellIndex) => (
                  <td
                    key={`${cell}-${cellIndex}`}
                    className="block px-3 py-2 align-top leading-relaxed text-[#1A202C] sm:table-cell sm:min-w-28"
                  >
                    <span className="block font-bold text-[#4A5568] sm:hidden" aria-hidden="true">{table.head[cellIndex]}</span>
                    {renderInlineMarkdown(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (lines.length > 1 && lines.every((line) => line.startsWith("- "))) {
    return (
      <ul className="list-disc space-y-1 pl-5 text-base leading-relaxed text-[#1A202C]">
        {lines.map((line) => (
          <li key={line}>{renderInlineMarkdown(line.replace(/^- /, ""))}</li>
        ))}
      </ul>
    );
  }

  if (lines.length > 1 && lines.every((line) => /^\d+\. /.test(line))) {
    return (
      <ol className="list-decimal space-y-1 pl-5 text-base leading-relaxed text-[#1A202C]">
        {lines.map((line) => (
          <li key={line}>{renderInlineMarkdown(line.replace(/^\d+\. /, ""))}</li>
        ))}
      </ol>
    );
  }

  return (
    <p className="text-base leading-relaxed text-[#1A202C]">
      {renderInlineMarkdown(block)}
    </p>
  );
}

export async function generateStaticParams() {
  return (await getArticles()).map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) {
    return buildPageMetadata({
      title: "記事",
      path: "/articles",
    });
  }

  return buildPageMetadata({
    title: article.title,
    description: article.summary,
    path: `/articles/${article.slug}`,
    type: "article",
  });
}

export default async function ArticleDetailPage({ params }: Props) {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) notFound();

  const path = `/articles/${article.slug}`;
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: "読みもの", path: "/articles" },
    { name: article.title, path },
  ]);
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.summary,
    datePublished: article.date,
    dateModified: article.date,
    author: {
      "@type": "Organization",
      name: article.author,
    },
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      url: absoluteUrl("/"),
      logo: absoluteUrl("/icon.svg"),
    },
    image: DEFAULT_OG_IMAGE,
    mainEntityOfPage: absoluteUrl(path),
    inLanguage: "ja-JP",
  };

  return (
    <article className="mx-auto max-w-3xl [overflow-wrap:anywhere]">
      <JsonLd data={[breadcrumb, articleJsonLd]} />
      <Link href="/articles" className="mb-3 inline-flex min-h-11 items-center text-sm text-[#2A5298] hover:underline">← 読みもの一覧</Link>
      <div className="rounded-xl border border-[#CBD5E0] bg-white px-4 py-6 sm:p-8">
        <header className="border-b border-[#E2E8F0] pb-5">
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums text-[#4A5568]">
            <span className="font-bold text-[#2A5298]">{article.category}</span>
            <time dateTime={article.date}>{formatArticleDate(article.date)}</time>
            <span>約{article.readingMinutes}分</span>
          </div>
          <h1 className="text-2xl font-bold leading-snug text-[#1B3A6B] sm:text-3xl">{article.title}</h1>
          <p className="mt-3 text-base text-[#4A5568]">{article.summary}</p>
          <p className="mt-3 text-sm text-[#4A5568]">{article.author}</p>
        </header>
        {article.sections.length > 1 && (
          <details className="mb-6 border-b border-[#E2E8F0] text-[#1B3A6B]">
            <summary className="cursor-pointer py-4 font-bold">目次</summary>
            <ol className="list-decimal pl-6 pb-4 text-[#2A5298]">
              {article.sections.map((section, index) => (
                <li key={index}><a className="inline-flex min-h-11 items-center hover:underline" href={`#section-${index + 1}`}>{section.heading}</a></li>
              ))}
            </ol>
          </details>
        )}
        <div className="mt-6 space-y-9">
          {article.sections.map((section, index) => (
            <section className="scroll-mt-24" id={`section-${index + 1}`} key={index}>
              <h2 className="border-l-4 border-[#F7C948] pl-3 text-xl font-bold text-[#1B3A6B]">{section.heading}</h2>
              <div className="mt-4 space-y-4 [&_p]:leading-loose">
                {section.paragraphs.map((paragraph, i) => <ArticleBlock key={i} block={paragraph} />)}
              </div>
            </section>
          ))}
        </div>
        {article.tags.length > 0 && (
          <nav className="mt-8 border-t border-[#CBD5E0] pt-4 text-sm" aria-label="記事のキーワードで検索">
            <h2 className="font-bold text-[#1B3A6B]">関連するキーワードで探す</h2>
            <div className="flex flex-wrap gap-x-5">
              {article.tags.map((tag) => (
                <Link key={tag} prefetch={false} className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4" href={`/search?q=${encodeURIComponent(tag)}`}>{tag}</Link>
              ))}
            </div>
          </nav>
        )}
      </div>
      <Link href="/articles" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-[#2A5298] hover:underline">← 読みもの一覧</Link>
    </article>
  );
}
