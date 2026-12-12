import { compactForSearch } from "./searchNormalization.mjs";

export const MAX_SEARCH_QUERY_INPUT_LENGTH = 80;
export const MIN_SEARCH_QUERY_COMPACT_LENGTH = 2;
export const MAX_SEARCH_QUERY_COMPACT_LENGTH = 64;
export const MAX_SEARCH_QUERY_TOKENS = 8;
export const MAX_SEARCH_NGRAM_TERMS = 64;
export const MAX_SEARCH_POSTING_BUCKETS = 32;
export const MAX_SEARCH_ASSET_REQUESTS_PER_QUERY = 96;

export const SEARCH_QUERY_LIMIT_MESSAGE =
  "検索語は2文字以上、80文字以内で入力し、範囲が広い場合は語句を追加して絞ってください。";

export function validateSearchQueryLimits(query) {
  const input = String(query ?? "");
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  const compactTokenLengths = tokens.map((token) => compactForSearch(token).length);
  const compactLength = compactForSearch(input).length;
  return {
    ok:
      input.length <= MAX_SEARCH_QUERY_INPUT_LENGTH
      && compactLength >= MIN_SEARCH_QUERY_COMPACT_LENGTH
      && compactLength <= MAX_SEARCH_QUERY_COMPACT_LENGTH
      && tokens.length <= MAX_SEARCH_QUERY_TOKENS
      && compactTokenLengths.every((length) => length >= MIN_SEARCH_QUERY_COMPACT_LENGTH),
    inputLength: input.length,
    compactLength,
    tokenCount: tokens.length,
  };
}

// 名簿の「姓　名」で片方が1文字のときも、元の入力を無断で変更しない。
export function joinedQuerySuggestion(query) {
  const input = String(query ?? "").trim();
  if (input.length > MAX_SEARCH_QUERY_INPUT_LENGTH || !/\s/u.test(input)) return null;
  const words = input.split(/\s+/u);
  if (words.length > MAX_SEARCH_QUERY_TOKENS || !words.some(word => compactForSearch(word).length < MIN_SEARCH_QUERY_COMPACT_LENGTH)) return null;
  const joined = input.replace(/\s+/gu, "");
  return validateSearchQueryLimits(joined).ok ? joined : null;
}

// 地名に言及した全道の記録を探したい場合もあるため、対象の切り替えは候補に留める。
/**
 * @template {{ name: string, council: string }} T
 * @param {string} query
 * @param {T[]} cities
 */
export function suggestCityScope(query, cities) {
  const words = query.trim().split(/\s+/u);
  if (!words[0] || query.length > MAX_SEARCH_QUERY_INPUT_LENGTH) return null;
  const matches = cities.flatMap((city) => {
    const short = city.name.replace(/[市町村]$/u, "");
    const rest = words.filter((word) =>
      word !== city.name && word !== city.council && (short.length < 2 || word !== short)
    );
    return rest.length === words.length ? [] : [{ city, q: rest.join(" ") }];
  });
  return matches.length === 1 ? matches[0] : null;
}

// 地名を含む一般語や他市との比較検索は絞り込まず、正式名で始まる入力に限る。
/**
 * @param {string} query
 * @param {{slug:string, name:string, council:string}[]} cities
 */
export function submittedSearch(query, cities, selected = "all", op = "and") {
  const q = query.trim();
  const scope = op === "and" && suggestCityScope(q, cities);
  if (!scope || !scope.q || (selected !== "all" && selected !== scope.city.slug)) return { q };
  const words = q.split(/\s+/u);
  if (![scope.city.name, scope.city.council].includes(words[0])
      || words.slice(1).join(" ") !== scope.q || !validateSearchQueryLimits(scope.q).ok) return { q };
  return { q:scope.q, city:scope.city.slug, cityName:scope.city.name };
}

/** @param {string} query */
export function splitKanjiSuggestion(query) {
  const word = query.trim();
  if (!/^\p{Script=Han}{4}$/u.test(word)) return null;
  const chars = Array.from(word);
  const first = chars.slice(0, 2).join("");
  const second = chars.slice(2).join("");
  return first === second ? null : [first, second];
}

export function validateSearchPostingPlan(terms, bucketFiles) {
  return {
    ok:
      new Set(terms).size <= MAX_SEARCH_NGRAM_TERMS
      && new Set(bucketFiles).size <= MAX_SEARCH_POSTING_BUCKETS,
    termCount: new Set(terms).size,
    bucketCount: new Set(bucketFiles).size,
  };
}

export function validateSearchAssetRequestPlan(existingKeys, nextKeys) {
  const requestCount = new Set([
    ...Array.from(existingKeys ?? []),
    ...Array.from(nextKeys ?? []),
  ]).size;
  return {
    ok: requestCount <= MAX_SEARCH_ASSET_REQUESTS_PER_QUERY,
    requestCount,
  };
}

/** @param {{op?: string, scheduleId?: number | null}} [options] */
export function appendSearchQueryToHref(href, query, options = {}) {
  const value = String(href ?? "");
  const [withoutHash, hash = ""] = value.split(/#(.*)/s, 2);
  const separator = withoutHash.includes("?") ? "&" : "?";
  const params = [`q=${encodeURIComponent(String(query ?? ""))}`];
  if (options.op === "or") params.push("op=or");
  // 引用IDを持つリンクでは、日程よりも元の発言を優先する。
  if (!hash && Number.isSafeInteger(options.scheduleId) && options.scheduleId > 0) {
    params.push(`schedule=${options.scheduleId}`);
  }
  return `${withoutHash}${separator}${params.join("&")}${hash ? `#${hash}` : ""}`;
}

export function runtimeAgendaResultId(agenda) {
  const identity = agenda?.agenda_index ?? agenda?.first_minute_id ?? 0;
  return `${agenda?.city}_minutes_${agenda?.council_id}_${agenda?.schedule_index}_${identity}`;
}
