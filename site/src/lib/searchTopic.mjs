import { suggestCityScope } from "./searchQueryLimits.mjs";
import { topicTerms } from "./topicTerms.mjs";

// 議会ごとの語句・引用をブラウザに送らず、共通の語句順で公開済みの件数だけを渡す。
/** @param {{key: string, count: number}[]} topics */
export function searchTopicCounts(topics) {
  if (!topics.length) return {};
  const counts = new Map(topics.map(({ key, count }) => [key, count]));
  return { topicCounts: topicTerms.map(({ key }) => counts.get(key) ?? 0) };
}

/**
 * @param {import("../components/SearchControls").SearchOptions} options
 * @param {import("../components/SearchControls").SearchCity[]} cities
 */
export function searchTopicLink(options, cities) {
  const { q, city, tab, source, year, op } = options;
  if (!q || tab !== "sessions" || year !== "all" || op !== "and" ||
      (source !== "all" && source !== "minutes")) return null;

  const words = q.trim().split(/\s+/u);
  if (words.length > 2) return null;
  const scope = words.length === 2 ? suggestCityScope(q, cities) : null;
  const target = scope?.city ?? cities.find((item) => item.slug === city);
  if (!target?.topicCounts || (city !== "all" && target.slug !== city)) return null;
  if (scope && !words.includes(target.name) && !words.includes(target.council)) return null;

  const term = scope?.q ?? q.trim();
  const index = topicTerms.findIndex(({ forms }) => forms.includes(term));
  if (index < 0) return null;
  const count = target.topicCounts[index];
  if (!Number.isSafeInteger(count) || count < 1) return null;
  const topic = topicTerms[index];
  return { href: `/${target.slug}/minutes/topics/${topic.key}`, council: target.council, term: topic.term, count };
}
