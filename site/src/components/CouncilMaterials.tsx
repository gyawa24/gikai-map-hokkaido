import Link from "next/link";
import type { ReactNode } from "react";
import { getMunicipalities, type Municipality } from "@/lib/municipalities";
import { hasCityCapability } from "@/lib/cityCapabilities";

const directoryNames = {
  decisions: "議決結果",
  newsletter: "議会だより",
  schedule: "行事予定",
};

type Directory = keyof typeof directoryNames;

export function MaterialDirectory({ kind }: { kind: Directory }) {
  const cities = getMunicipalities()
    .filter((city) => city.active && hasCityCapability(city.slug, kind))
    .sort((a, b) => a.furigana.localeCompare(b.furigana, "ja"));
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold text-[#1B3A6B]">{directoryNames[kind]}</h1>
      <p className="mt-2 mb-5 text-sm text-[#4A5568]">
        {cities.length > 0 ? `掲載している${cities.length}議会から選べます。` : "公開できる資料を準備しています。"}
      </p>
      {cities.length > 0 && (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
          {cities.map((city) => (
            <li key={city.slug}>
              <Link
                href={`/${city.slug}/${kind}`}
                prefetch={false}
                className="flex min-h-14 items-center gap-3 px-5 py-3 text-[#1B3A6B] transition-colors hover:bg-[#E8EEF7] focus-visible:ring-2 focus-visible:ring-[#2A5298]"
              >
                <span className="font-bold">{city.council_name || `${city.name}議会`}</span>
                <span className="ml-auto text-sm text-[#4A5568]">{city.region}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link className="mt-4 inline-flex min-h-11 items-center text-sm text-[#2A5298] underline underline-offset-4" href="/#municipalities">すべての議会を見る</Link>
    </div>
  );
}

export function MaterialHeading({
  municipality, title, directory, children,
}: {
  municipality: Municipality;
  title: string;
  directory?: Directory;
  children?: ReactNode;
}) {
  return (
    <header className="mb-5">
      <nav className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-[#2A5298]" aria-label="関連ページ">
        <Link href={`/${municipality.slug}`} className="inline-flex min-h-11 items-center hover:underline">
          {municipality.council_name || `${municipality.name}議会`}
        </Link>
        {directory && (
          <Link href={`/${directory}`} className="inline-flex min-h-11 items-center hover:underline">
            他の議会の{directoryNames[directory]} →
          </Link>
        )}
      </nav>
      <h1 className="text-2xl font-bold text-[#1B3A6B]">{title}</h1>
      {children && <div className="mt-2 text-sm leading-relaxed text-[#4A5568]">{children}</div>}
    </header>
  );
}

export function SourceLink({ href, children, primary = false }: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[#2A5298] ${
        primary
          ? "rounded-lg bg-[#1B3A6B] px-4 py-2 text-white hover:bg-[#2A5298]"
          : "text-[#2A5298] underline underline-offset-4 hover:text-[#1B3A6B]"
      }`}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
        <path d="M14 3h7v7m0-7L10 14m9 0v6H4V5h6" />
      </svg>
      <span className="sr-only">（新しいタブで開きます）</span>
    </a>
  );
}
