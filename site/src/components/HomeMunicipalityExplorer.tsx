"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_SEARCH_QUERY_INPUT_LENGTH, submittedSearch } from "@/lib/searchQueryLimits.mjs";

export type CouncilEntry = {
  slug: string;
  name: string;
  reading: string;
  title: string;
  region: string;
  prefecture: boolean;
  materials: string;
};

function normalize(value: string) {
  return value.normalize("NFKC").replace(/\s/g, "").toLowerCase()
    .replace(/[ァ-ヶ]/gu, char => String.fromCharCode(char.charCodeAt(0) - 96));
}

function Arrow() {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>;
}

const regionOrder = ["石狩", "空知", "後志", "胆振", "日高", "渡島", "檜山", "上川", "留萌", "宗谷", "オホーツク", "十勝", "釧路", "根室"];
const examples = ["除雪", "学校給食", "防災", "子育て支援"];

export function HomeSearch({ councils }: { councils: CouncilEntry[] }) {
  const router = useRouter();
  const [scope, setScope] = useState("all");
  const selected = councils.find(c => c.slug === scope);
  const allowed = selected ? { city: selected.slug, cityName: selected.name } : {};
  return (
    <div className="front-form">
      <form action="/search" role="search" aria-label="北海道の議会を検索"
        onSubmit={event => {
          const q = String(new FormData(event.currentTarget).get("q") ?? "");
          const result = submittedSearch(q, councils.map(c => ({ ...c, council:c.title })), scope);
          if (!result.city) return;
          event.preventDefault();
          router.push("/search?" + new URLSearchParams({ city:result.city, q:result.q }));
        }}>
        <div className="front-scope">
          <select aria-label="検索する議会" name="city" value={scope} onChange={event => setScope(event.target.value)}>
            <option value="all">全道の議会</option>
            {councils.map(c => <option key={c.slug} value={c.slug}>{c.title}</option>)}
          </select>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.75" fill="none" strokeLinecap="round" /></svg>
        </div>
        {selected && <input type="hidden" name="cityName" value={selected.name}/>}
        <label htmlFor="home-search" className="sr-only">議員名、議題、キーワードで検索</label>
        <input id="home-search" type="search" name="q" placeholder="キーワード・議員名" maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH} enterKeyHint="search"/>
        <button type="submit">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg>検索
        </button>
      </form>
      <div className="front-examples">
        <span>検索例</span>
        {examples.map(q => <Link key={q} prefetch={false} href={{pathname: "/search", query: {q, ...allowed}}}>{q}</Link>)}
      </div>
    </div>
  );
}

function DirectoryLink({ entry }: { entry: CouncilEntry }) {
  return <Link href={"/" + entry.slug} prefetch={false} className="directory-link">
    <span><strong>{entry.title}</strong><small>{entry.materials}</small></span><Arrow/>
  </Link>;
}

export default function HomeMunicipalityExplorer({ councils }: { councils: CouncilEntry[] }) {
  const [filter, setFilter] = useState("");
  const term = normalize(filter);
  const prefecture = councils.find(c => c.prefecture);
  const regions = [...new Set(councils.filter(c => !c.prefecture).map(c => c.region))]
    .sort((a,b) => regionOrder.indexOf(a) - regionOrder.indexOf(b));
  const matches = term ? councils.filter(c =>
    [c.title, c.reading, c.slug, c.region].some(str => normalize(str).includes(term))
  ) : [];
  return (
    <section id="municipalities" aria-labelledby="directory-heading">
      <div className="directory-intro">
        <h2 id="directory-heading">議会を選ぶ</h2>
        <div className="directory-filter">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg>
          <input type="search" placeholder="市町村名・ふりがなで絞り込み" aria-label="市町村名・ふりがなで絞り込み"
            value={filter} onChange={event => setFilter(event.target.value)} maxLength={50} />
          {filter && <button type="button" aria-label="市町村の絞り込みを解除" onClick={() => setFilter("")}>解除</button>}
        </div>
      </div>
      <p className="sr-only" role="status">{term ? matches.length + "議会が該当します" : "すべての地域"}</p>
      {term ? matches.length ? (
        <div className="council-grid">{matches.map(c => <DirectoryLink key={c.slug} entry={c}/>)}</div>
      ) : <p className="rounded-lg bg-white p-5">該当する議会がありません。市町村名の一部や、ひらがなでも探せます。</p> : (
        <div className="region-grid">
          {prefecture && <Link href={"/" + prefecture.slug} prefetch={false} className="prefecture-link">{prefecture.title}<Arrow/></Link>}
          {regions.map(region => {
            const group = councils.filter(c => !c.prefecture && c.region === region);
            return <details key={region} name="region" className="region-entry" onToggle={event => {
              if (event.currentTarget.open) {
                event.currentTarget.querySelector("summary")?.scrollIntoView({ block: "nearest" });
              }
            }}>
              <summary><span>{region}</span><small>{group.length}市町村</small>
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 8h10"/><path className="plus-vertical" d="M8 3v10"/></svg>
              </summary>
              <div className="council-grid">{group.map(c => <DirectoryLink key={c.slug} entry={c}/>)}</div>
            </details>;
          })}
        </div>
      )}
    </section>
  );
}
