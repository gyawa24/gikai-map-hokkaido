"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { SITE_DISPLAY_NAME } from "@/lib/metadata";
import LogoIcon from "./LogoIcon";
import type { CityNavConfig, CitySection } from "./CityHeaderServer";

type NavItem = { href: string; label: string };
const labels: Record<CitySection, string> = {
  members: "議員", minutes: "議事録", themes: "テーマ", budgets: "予算", decisions: "議決結果", sessions: "速報",
};

const navigation = [
  { href: "/search", label: "検索" },
  { href: "/#municipalities", label: "議会を選ぶ" },
  { href: "/topics", label: "テーマ" },
  { href: "/articles", label: "読みもの" },
  { href: "/sources", label: "収録状況・出典" },
];

export default function CityHeader({ allCityNavs }: { allCityNavs: Record<string, CityNavConfig> }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const cityKey = pathname.split("/")[1];
  const city = Object.hasOwn(allCityNavs, cityKey) ? allCityNavs[cityKey] : undefined;
  const base = "/" + cityKey;
  const localNav = city ? [
    { href: base, label: city.name },
    ...city.sections.map(key => ({
      href: key === "members" ? base + "#members" : base + "/" + key, label: labels[key],
    })),
  ] : [];
  const current = city && pathname.startsWith(base + "/members/") ? base + "#members" : [...navigation, ...localNav]
    .filter(({ href }) => pathname === href || pathname.startsWith(href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  function close() {
    if (menu.current) menu.current.open = false;
  }

  function navLink({ href, label }: NavItem) {
    return <Link key={href} href={href} onClick={close} prefetch={false}
      aria-current={href === current ? "page" : undefined}>{label}</Link>;
  }

  return (
    <header data-no-print="true" className="masthead" onKeyDown={event => {
      if (event.key === "Escape" && menu.current?.open) {
        close();
        menu.current.querySelector("summary")?.focus();
      }
    }}>
      <div className="mast-inner">
        <Link href="/" prefetch={false} onClick={close} className="mast-logo"
          aria-label={`${SITE_DISPLAY_NAME} トップページへ`}>
          <LogoIcon decorative className="size-8" />
          <span>{SITE_DISPLAY_NAME}</span>
        </Link>
        <span className="mast-status">非公式</span>
        <nav className="mast-links" aria-label="グローバルナビゲーション">{navigation.map(navLink)}</nav>
        <details ref={menu} className="mast-mobile" onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
        }}>
          <summary>
            <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
            メニュー
          </summary>
          <nav aria-label="サイトメニュー">{navigation.map(navLink)}{navLink({href:"/about",label:"このサイトについて"})}</nav>
        </details>
      </div>
      {city && (
        <div className="council-nav">
          <nav aria-label={city.name + "内ナビゲーション"}>
            {localNav.map(navLink)}
          </nav>
        </div>
      )}
    </header>
  );
}
