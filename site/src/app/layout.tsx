import type { Metadata } from "next";
import Link from "next/link";
import CityHeaderServer from "@/components/CityHeaderServer";
import JsonLd from "@/components/JsonLd";
import { ToastProvider } from "@/components/Toast";
import { getSearchIndexGeneratedAt, formatJaDate } from "@/lib/dataFreshness";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  SITE_DISPLAY_NAME,
  SITE_NAME,
  SITE_X_URL,
  SITE_URL,
} from "@/lib/metadata";
import { buildSiteStructuredData } from "@/lib/structuredData";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    shortcut: ["/favicon.ico"],
    apple: ["/icon.svg"],
  },
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  applicationName: SITE_NAME,
  description: DEFAULT_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    type: "website",
    locale: "ja_JP",
    siteName: SITE_NAME,
    url: SITE_URL,
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: SITE_DISPLAY_NAME,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
    site: "@chihougikai",
    creator: "@chihougikai",
  },
  manifest: "/site.webmanifest",
  robots: {
    index: true,
    follow: true,
  },
  verification: {
    google: "cXOlXYosbqTtvyKLnsrfkvG6L_FAkrFcRf46FV8LrY4",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const updatedAt = getSearchIndexGeneratedAt();
  const updatedLabel = formatJaDate(updatedAt);
  const structuredData = buildSiteStructuredData();

  const sections = [
    ["探す", [["議事録・議員を検索", "/search"], ["市町村・道議会", "/#municipalities"], ["テーマ一覧", "/topics"], ["読みもの", "/articles"]]],
    ["資料", [["議決結果", "/decisions"], ["予算書", "/sources?type=budgets"], ["議会だより", "/newsletter"], ["行事予定", "/schedule"]]],
    ["サイト情報", [["このサイトについて", "/about"], ["更新情報", "/news"], ["収録状況・出典", "/sources"], ["算出方法と中立性", "/methodology"]]],
  ] as const;
  return (
    <html lang="ja">
      <body className="antialiased">
        <a className="skip-content" href="#main">本文へ</a>
        <JsonLd data={structuredData} />
        <ToastProvider>
          <div className="flex min-h-screen flex-col">
            <CityHeaderServer />
            {process.env.NODE_ENV === "development" && process.env.GIKAI_LOCAL_REVIEW === "1" && (
              <div data-no-print="true" className="bg-[#FFF7E6] px-4 py-2 text-center text-sm text-[#78451F]">
                Mac確認版・公開前の会議を含む場合があります。{" "}
                <a className="inline-block font-semibold underline underline-offset-4" href="/local-status.html">議事録の更新状況</a>
              </div>
            )}
            <main id="main" className="min-w-0 flex-1 px-4 py-5 sm:py-8">{children}</main>
            <footer data-no-print="true" className="site-foot">
              <div className="foot-inner">
                <div className="foot-info">
                  <p className="text-lg font-bold">{SITE_DISPLAY_NAME}</p>
                  <p>各議会の公表資料をもとにした非公式サイトです。<br/>引用や数字は公式資料でご確認ください。</p>
                  {updatedLabel && <p>検索索引の生成日　{updatedLabel}</p>}
                  <p>運営　千歳市議会議員　小川陽平</p>
                </div>
                {sections.map(([title, links]) => (
                  <nav key={title} aria-label={title}>
                    <h2>{title}</h2>
                    {links.map(([label, href]) => <Link key={href} prefetch={false} href={href}>{label}</Link>)}
                  </nav>
                ))}
              </div>
              <div className="foot-bottom">
                <Link href="/terms" prefetch={false}>利用規約・訂正依頼</Link>
                <Link href="/privacy" prefetch={false}>プライバシーポリシー</Link>
                <a href="mailto:ogawayohei.hkd@gmail.com">お問い合わせ</a>
                <a href={SITE_X_URL} target="_blank" rel="noopener noreferrer">公式X</a>
                <a href="https://github.com/gyawa24/gikai-map-hokkaido" target="_blank" rel="noopener noreferrer">GitHub</a>
              </div>
            </footer>
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}
