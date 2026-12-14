import { useState } from "react";
import Link from "next/link";
import type { SearchResponse, SourceFilter } from "@/app/api/search/route";
import { MAX_SEARCH_QUERY_INPUT_LENGTH, submittedSearch, suggestCityScope } from "@/lib/searchQueryLimits.mjs";

export { suggestCityScope };

export type SearchCity = {
  slug: string;
  name: string;
  council: string;
  hasMinutes: boolean;
  topicCounts?: number[];
};

export type SearchOptions = {
  q: string;
  tab: "sessions" | "members";
  city: string;
  cityName: string;
  source: SourceFilter;
  year: string;
  faction: string;
  op: "and" | "or";
  sessionSort: "relevance" | "newest";
  memberSort: "relevance" | "name" | "city";
};

type SearchControlsProps = {
  options: SearchOptions;
  cities: SearchCity[];
  response: SearchResponse | null;
  update: (updates: Partial<SearchOptions>) => void;
};

const SOURCE_LABELS = {
  all: "すべての記録",
  minutes: "公式議事録",
  decision: "議決結果",
  session: "会議録速報",
};

function KeywordForm({ options, cities, update }: Omit<SearchControlsProps, "response">) {
  const query = options.q;
  const [draft, setDraft] = useState(query);
  return (
    <form
      role="search"
      className="flex min-w-0 items-stretch gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        update(submittedSearch(draft, cities, options.city, options.op));
      }}
    >
      <label className="sr-only" htmlFor="site-search">キーワード・議員名</label>
      <input
        id="site-search"
        name="q"
        type="search"
        enterKeyHint="search"
        maxLength={MAX_SEARCH_QUERY_INPUT_LENGTH}
        value={draft}
        placeholder="キーワード・議員名"
        onChange={(event) => setDraft(event.target.value)}
        className="min-h-12 min-w-0 flex-1 rounded-lg border border-[#9AACBF] bg-white px-3 text-base outline-offset-2 focus:outline-2 focus:outline-[#2A5298] sm:px-4 sm:text-lg"
      />
      <button
        className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#F7C948] px-4 font-bold text-[#10294F] hover:bg-[#FFDB73] sm:px-7"
        type="submit"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
          <circle cx="10.5" cy="10.5" r="7.5" /><path d="m16 16 5 5" />
        </svg>
        検索
      </button>
    </form>
  );
}

const selectStyle = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-2 text-base font-normal text-[#1A202C]";

export default function SearchControls({ options, cities, response, update }: SearchControlsProps) {
  const [open, setOpen] = useState(false);
  const { q, tab, city, source, year, faction, op } = options;
  const suggestion = suggestCityScope(q, cities);
  const matchingIds = new Set(response?.facets.cities.map((facet) => facet.value));
  const splitCities = city === "all" && matchingIds.size > 0 && matchingIds.size < cities.length;
  const years = new Set(response?.facets.sessionYears.map((facet) => facet.value));
  const factions = new Set(response?.facets.memberFactions.map((facet) => facet.value));
  if (year !== "all") years.add(year);
  if (faction !== "all") factions.add(faction);
  const active = [
    op === "or" && "いずれかの語",
    source !== "all" && SOURCE_LABELS[source],
    year !== "all" && year + "年",
    faction !== "all" && faction,
  ].filter(Boolean);
  const reset = { source: "all", year: "all", faction: "all" } as const;
  const cityOption = (item: SearchCity) => <option key={item.slug} value={item.slug}>{item.council}</option>;

  return (
    <section aria-label="検索条件" className="[overflow-wrap:anywhere]">
      <h1 className={q ? "sr-only" : "mb-4 text-2xl font-bold text-[#1B3A6B]"}>
        {q ? "「" + q + "」の検索結果" : "議会記録・議員を検索"}
      </h1>
      <KeywordForm key={q + city} options={options} cities={cities} update={update} />
      <div className="mt-1 flex items-center justify-between gap-2 text-sm">
        <label className="flex min-w-0 items-center gap-2 text-[#4A5568]">
          <span className="shrink-0">対象</span>
          <select
            name="city"
            aria-label="検索する議会"
            value={city}
            onChange={(event) => {
              const selected = cities.find((item) => item.slug === event.target.value);
              update({ city: selected?.slug ?? "all", cityName: selected?.name ?? "", faction: "all" });
            }}
            className="min-h-11 min-w-0 max-w-full bg-transparent text-base font-bold text-[#1B3A6B]"
          >
            <option value="all">全道の議会</option>
            {city !== "all" && !cities.some((item) => item.slug === city) && (
              <option value={city}>不明な自治体</option>
            )}
            {splitCities ? (
              <>
                <optgroup label="検索結果のある議会">{cities.filter((item) => matchingIds.has(item.slug)).map(cityOption)}</optgroup>
                <optgroup label="その他の議会">{cities.filter((item) => !matchingIds.has(item.slug)).map(cityOption)}</optgroup>
              </>
            ) : <optgroup label="議会一覧（五十音順）">{cities.map(cityOption)}</optgroup>}
          </select>
        </label>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="search-conditions"
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 font-bold text-[#1B3A6B] hover:underline"
          onClick={() => setOpen((prev) => !prev)}
        >
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round">
            <path d="M2 6h3m4 0h9M2 14h9m4 0h3" /><circle cx="7" cy="6" r="2" /><circle cx="13" cy="14" r="2" />
          </svg>
          {open ? "条件を閉じる" : "詳細条件"}
          {active.length > 0 && "（" + active.length + "）"}
        </button>
      </div>
      <div id="search-conditions" hidden={!open} className="mb-3 rounded-lg border border-[#D8DEE8] bg-white p-4">
        <div className="grid gap-3 text-sm font-bold text-[#4A5568] sm:grid-cols-2">
          <label>検索先
            <select
              value={tab === "members" ? "members" : source}
              onChange={(event) => {
                const value = event.target.value;
                update(value === "members"
                  ? { ...reset, tab: "members" }
                  : { ...reset, tab: "sessions", source: value as SourceFilter });
              }}
              className={selectStyle}
            >
              {Object.entries(SOURCE_LABELS).map(([key, label]) => {
                const count = response?.facets.sessionSources.find((item) => item.value === key)?.count;
                return <option value={key} key={key}>{label}{count !== undefined && "（" + count.toLocaleString() + "件）"}</option>;
              })}
              <option value="members">議員</option>
            </select>
          </label>
          <label>複数のキーワード
            <select value={op} onChange={(event) => update({ op: event.target.value as SearchOptions["op"] })} className={selectStyle}>
              <option value="and">すべて含む（AND）</option>
              <option value="or">いずれかを含む（OR）</option>
            </select>
          </label>
          {tab === "sessions" && years.size > 0 && (
            <label>年
              <select value={year} onChange={(event) => update({ year: event.target.value })} className={selectStyle}>
                <option value="all">全期間</option>
                {[...years].sort().reverse().map((value) => <option key={value} value={value}>{value}年</option>)}
              </select>
            </label>
          )}
          {tab === "members" && factions.size > 0 && (
            <label>会派
              <select value={faction} onChange={(event) => update({ faction: event.target.value })} className={selectStyle}>
                <option value="all">すべての会派</option>
                {[...factions].sort().map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm font-bold text-[#1B3A6B]">
          <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => update({
            ...reset, city: "all", cityName: "", tab: "sessions", op: "and", sessionSort: "relevance", memberSort: "relevance",
          })}>条件をリセット</button>
          <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg bg-[#E8EEF7] px-4">条件を閉じる</button>
        </div>
      </div>
      {!open && active.length > 0 && <p className="mb-2 text-sm text-[#4A5568]">{active.join("　／　")}</p>}
      {suggestion && !suggestion.q && (
        <Link href={`/${suggestion.city.slug}`} prefetch={false}
          className="mb-1 inline-flex min-h-11 items-center text-sm font-bold text-[#2A5298] underline underline-offset-4">
          {suggestion.city.council}の議員名簿・資料を見る →
        </Link>
      )}
      {suggestion?.q && (
        <button
          type="button"
          className="mb-1 min-h-11 text-left text-sm font-bold text-[#2A5298] underline underline-offset-4"
          onClick={() => update({ city: suggestion.city.slug, cityName: suggestion.city.name, q: suggestion.q, faction: "all" })}
        >
          {suggestion.city.council}で「{suggestion.q}」を検索
        </button>
      )}
    </section>
  );
}
