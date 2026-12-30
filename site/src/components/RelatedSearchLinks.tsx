import type { SearchCity, SearchOptions } from "./SearchControls";
import { getQuestionNotices, noticeCities } from "@/lib/questionNotices";
import { matchesNotice, noticeAnchor } from "@/lib/noticeSearch.mjs";
import { suggestCityScope, validateSearchQueryLimits } from "@/lib/searchQueryLimits.mjs";
import { topicTerms } from "@/lib/topicTerms.mjs";

const link = "inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4";

export default function RelatedSearchLinks({options, cities}: {options:SearchOptions; cities:SearchCity[]}) {
  const { tab, q, city, year, op, source } = options;
  if (tab !== "sessions" || !q.trim() || !validateSearchQueryLimits(q).ok ||
      (source !== "all" && source !== "minutes")) return null;
  const scope = op === "and" ? suggestCityScope(q, cities) : null;
  if (scope && city !== "all" && scope.city.slug !== city) return null;
  const term = (scope?.q ?? q).trim();
  if (!term) return null;
  const target = scope?.city.slug ?? city;
  const index = op === "and" ? topicTerms.findIndex(t => t.forms.includes(term)) : -1;
  const comparable = index >= 0 && year === "all" &&
    cities.filter(c => (c.topicCounts?.[index] ?? 0) > 0).length > 1;
  // 事前の通告は検索件数に含めず、議事録に絞った場合は案内しない。
  const notices = source === "all" ? noticeCities().flatMap(slug => {
    const council = cities.find(c => c.slug === slug);
    if (!council || (target !== "all" && target !== slug)) return [];
    return getQuestionNotices(slug)?.sessions.flatMap(session =>
      session.rows.filter(r => (year === "all" || r.date.slice(0,4) === year) && matchesNotice(r,term,op))
        .map(row => ({row, council}))) ?? [];
  }) : [];
  if (!notices.length && !comparable) return null;
  return <aside aria-label="関連資料" className="mb-3 border-l-4 border-[#F7C948] pl-3 text-sm text-[#4A5568]">
    {comparable && <a href={"/compare/" + topicTerms[index].key} className={link}>
      「{topicTerms[index].term}」について他の議会の発言と比較する →
    </a>}
    {!!notices.length && <>
      <p className="pt-1">一般質問の通告にも{notices.length}件一致しました。事前の届出のため、実際の発言とは異なる場合があります。</p>
      <div className="flex flex-wrap gap-x-5">
        {notices.slice(0,2).map(({row,council}) =>
          <a key={council.slug + noticeAnchor(row)} href={"/" + council.slug + "/notices#" + noticeAnchor(row)} className={link}>
            {council.council}　{row.date}　{row.name}
          </a>)}
        {notices.length > 2 && <a className={link} href={"/" + notices[0].council.slug + "/notices"}>通告一覧へ →</a>}
      </div>
    </>}
  </aside>;
}
