import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import {
  OWNER_X_URL,
  SITE_NAME,
  SITE_URL,
  SITE_X_URL,
  buildPageMetadata,
} from "@/lib/metadata";
import { buildBreadcrumbList } from "@/lib/structuredData";

const description =
  "地方議会ドットコムは、北海道内の市町村議会と北海道議会の議員情報・議事録・議決結果を横断して探せる非公式の市民向け情報サイトです。";

export const metadata = buildPageMetadata({
  title: "地方議会ドットコムとは",
  description,
  path: "/about",
});

export default function AboutPage() {
  const pageUrl = `${SITE_URL}/about`;
  const structuredData = [
    buildBreadcrumbList([
      { name: "トップ", path: "/" },
      { name: "地方議会ドットコムとは", path: "/about" },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "AboutPage",
      name: "地方議会ドットコムとは",
      url: pageUrl,
      description,
      isPartOf: {
        "@type": "WebSite",
        name: SITE_NAME,
        url: SITE_URL,
      },
      about: {
        "@type": "Thing",
        name: "地方議会",
      },
      inLanguage: "ja-JP",
    },
  ];

  return (
    <article className="mx-auto max-w-3xl">
      <JsonLd data={structuredData} />
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-[#1B3A6B]">地方議会ドットコムとは</h1>
        <p className="mt-3">{description}</p>
        <p className="mt-3 text-[#4A5568]">
          学校給食や除雪について、地元の議会ではどんな質問があり、行政はどう答えたのか。公開場所や形式が異なる各地の資料を整理し、暮らしに関わる議論を探しやすくしています。
        </p>
      </header>
      <nav aria-label="目的別の入口" className="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
        {[
          ["/search", "言葉や議員名で探す", "議事録・議決結果・議員を横断検索"],
          ["/#municipalities", "自治体から見る", "議員名簿や会議の記録を確認"],
          ["/topics", "テーマから探す", "教育や福祉、防災の議論を読み比べる"],
          ["/sources", "掲載情報と出典を見る", "自治体ごとの掲載状況や公式の確認先"],
        ].map(([href, title, body]) => (
          <Link key={href} href={href} className="flex items-center justify-between gap-3 p-4 hover:bg-[#E8EEF7]">
            <span>
              <span className="block font-bold text-[#1B3A6B]">{title}</span>
              <span className="text-sm text-[#4A5568]">{body}</span>
            </span>
            <span className="text-[#2A5298]" aria-hidden="true">→</span>
          </Link>
        ))}
      </nav>
      <section className="mt-7">
        <h2 className="text-xl font-bold text-[#1B3A6B]">掲載情報の見方</h2>
        <p className="mt-3">
          資料の種類と収録期間は議会ごとに異なります。議事録の要約やテーマ分類にはAIを使っています。発言、議決結果、金額の引用には各議会・自治体の公式資料をご確認ください。
        </p>
        <Link className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4" href="/methodology">算出方法と中立性</Link>
      </section>
      <section className="mt-5 border-t border-[#CBD5E0] pt-5 [overflow-wrap:anywhere]">
        <h2 className="text-xl font-bold text-[#1B3A6B]">運営と連絡先</h2>
        <p className="mt-3">運営者は千歳市議会議員の小川陽平です。掲載内容の誤りや改善点をお知らせください。</p>
        <p><Link className="inline-flex min-h-11 items-center text-[#2A5298] underline underline-offset-4" href="/terms#correction-request">削除・訂正依頼の手順</Link></p>
        <div className="flex flex-wrap gap-x-5 text-sm text-[#2A5298] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:underline">
          <a href="mailto:ogawayohei.hkd@gmail.com">ogawayohei.hkd@gmail.com</a>
          <a href={SITE_X_URL} target="_blank" rel="noopener noreferrer">公式X ↗</a>
          <a href={OWNER_X_URL} target="_blank" rel="noopener noreferrer">運営者X ↗</a>
        </div>
      </section>
    </article>
  );
}
