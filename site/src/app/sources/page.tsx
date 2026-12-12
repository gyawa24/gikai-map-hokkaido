import Link from "next/link";
import { Suspense } from "react";
import { buildPageMetadata } from "@/lib/metadata";
import { getCityCapability } from "@/lib/cityCapabilities";
import { getMunicipalities } from "@/lib/municipalities";
import { getPublicInformationInventory } from "@/lib/publicInformationInventory";
import SourceDirectory from "./SourceDirectory";

export const metadata = buildPageMetadata({
  title: "掲載情報と出典",
  description: "北海道の議会ごとに、議事録や予算書などの掲載状況、公式資料の確認先、確認日を探せます。",
  path: "/sources",
});

export default function SourcesPage() {
  const { rows } = getPublicInformationInventory();
  const municipalities = new Map(getMunicipalities().map((m) => [m.slug, m]));
  const directory = rows.map((row) => {
    const entry = municipalities.get(row.slug);
    const restricted = entry?.minutes_access === "restricted";
    return {
      ...row,
      restricted,
      reading: entry?.furigana ?? "",
      hasDecisions: getCityCapability(row.slug).capabilities.decisions,
      sourceHref: restricted ? entry.minutes_official_url ?? null : row.sourceHref,
      sourceLabel: restricted ? "公式の会議録ページ" : row.sourceLabel,
    };
  });

  return (
    <article className="mx-auto max-w-5xl">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-[#1B3A6B]">掲載情報と出典</h1>
        <p className="mt-2 text-base text-[#4A5568]">
          議会ごとに、このサイトで読める資料と公式の確認先を調べられます。
        </p>
      </header>
      <Suspense fallback={<p role="status">議会一覧を読み込んでいます。</p>}>
        <SourceDirectory rows={directory} />
      </Suspense>
      <details className="mt-6 rounded-lg border border-[#CBD5E0] bg-white px-4 text-[#4A5568]">
        <summary className="cursor-pointer py-4 font-bold text-[#1B3A6B]">掲載範囲と確認日の見方</summary>
        <dl className="space-y-4 pb-5 text-base [&_dt]:font-bold">
          <div>
            <dt>議事録と速報</dt>
            <dd>公式会議録の公開には数か月かかる場合があります。速報は映像などをもとにした暫定情報です。質問要旨、議会だより、議決結果も議事録とは別に扱います。</dd>
          </div>
          <div>
            <dt>確認日</dt>
            <dd>議事録の公開状況を確認した日です。すべての会議の収録や、それ以降に公開された情報の反映を保証するものではありません。</dd>
          </div>
          <div>
            <dt>予算書と画像資料</dt>
            <dd>予算書は当初予算や説明書などを対象とし、取得候補・保留の資料は確認先を案内します。画像から読み取った文字には誤りがあり得ます。氏名や金額の引用には公式資料をご利用ください。</dd>
          </div>
        </dl>
      </details>
      <nav aria-label="掲載方針" className="mt-4 flex flex-wrap gap-x-6 text-sm text-[#2A5298] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:underline">
        <Link href="/methodology">算出方法と中立性</Link>
        <Link href="/terms#correction-request">削除・訂正の依頼</Link>
      </nav>
    </article>
  );
}
