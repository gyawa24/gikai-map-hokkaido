import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "ページが見つかりません",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <section className="theme-panel mx-auto max-w-xl p-6 sm:p-10">
      <p className="text-sm font-bold text-slate-600">404</p>
      <h1 className="theme-section-title mt-2 text-2xl">ページが見つかりません</h1>
      <p className="my-5">資料が移動したか、掲載が終了した可能性があります。議会名やキーワードから探せます。</p>
      <nav className="flex flex-wrap gap-3" aria-label="資料の探し方">
        <Link className="theme-button theme-button-accent px-5" href="/#municipalities">議会を選ぶ</Link>
        <Link className="theme-button px-5" href="/search">キーワード検索</Link>
      </nav>
    </section>
  );
}
