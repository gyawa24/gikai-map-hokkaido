"use client";

import Link from "next/link";

export default function ErrorPage({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="theme-panel mx-auto max-w-xl p-6 sm:p-10">
      <h1 className="theme-section-title text-2xl">ページを表示できませんでした</h1>
      <p className="my-5">少し時間をおいて、もう一度お試しください。議会の公式サイトは出典一覧から確認できます。</p>
      <div className="flex flex-wrap gap-3">
        <button onClick={reset} className="theme-button theme-button-accent px-5">もう一度試す</button>
        <Link className="theme-button px-5" href="/sources">出典一覧へ</Link>
      </div>
      {error.digest && <p className="mt-5 text-sm text-slate-600">エラー番号　<code>{error.digest}</code></p>}
    </section>
  );
}
