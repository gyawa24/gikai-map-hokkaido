"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type {
  SessionHit,
  MemberHit,
  SearchFacet,
  SearchIndexScope,
  SearchResponse,
} from "@/app/api/search/route";
import RelatedSearchLinks from "./RelatedSearchLinks";
import SearchControls, { type SearchCity, type SearchOptions } from "./SearchControls";
import { getMunicipality } from "@/lib/municipalities";
import { speakerSource } from "@/lib/speakerConfig.mjs";
import MatchedRecords from "./MatchedRecords";
import {
  payloadSliceForRange,
  resolveBigramCandidates,
  searchPostingBucket as bigramBucket,
  searchPostingBucketAssetFile as bigramBucketFile,
  unionNumberLists,
  variantsForBigramMatchMode,
} from "@/lib/searchBigramCandidates.mjs";
import {
  appendSearchQueryToHref,
  joinedQuerySuggestion,
  MAX_SEARCH_ASSET_REQUESTS_PER_QUERY,
  SEARCH_QUERY_LIMIT_MESSAGE,
  splitKanjiSuggestion,
  suggestCityScope,
  validateSearchPostingPlan,
  validateSearchQueryLimits,
} from "@/lib/searchQueryLimits.mjs";
import {
  beginSearchTransferFetch,
  cancelSearchResponseBody,
  createSearchTransferBudget,
  exactSearchAssetMetadataMatches,
  reconcileSearchTransferAttempt,
  reserveSearchTransferAssets,
  responseWireBytes,
  searchExactTextResponseMode,
  searchAssetMetadataFingerprint,
  searchAssetPlanFromCatalog,
  validSearchAssetMetadata,
} from "@/lib/searchTransferBudget.mjs";
import { buildSearchAssist, buildSearchQuery, createSearchTextEvaluator, excerptSearchText, normalizeSearchText as normalizeForSearch } from "@/lib/searchQuery";
import { buildMultiTermSearchExcerpt } from "@/lib/searchExcerpts.mjs";
import { searchTopicLink } from "@/lib/searchTopic.mjs";

function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  if (!tokens.length) return <>{text}</>;
  const pattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const parts = text.split(new RegExp(`(${pattern})`, "gi"));
  const regex = new RegExp(`^(?:${pattern})$`, "i");
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part) ? (
          <mark key={i} className="rounded-sm bg-[#FFEC9E] text-[#1A202C]">{part}</mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

function SearchResultExcerpt({ result, tokens }: { result: SessionHit; tokens: string[] }) {
  if (!result.snippetSegments?.length) {
    return (
      <p className="text-base leading-relaxed text-[#35455B]">
        <Highlight text={result.context} tokens={tokens} />
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {result.snippetSegments.map((segment) => (
        <p key={`${segment.start}:${segment.end}`} className="text-base leading-relaxed text-[#35455B] [overflow-wrap:anywhere]">
          {segment.start > 0 && "…"}
          <Highlight text={segment.text} tokens={tokens} />
          {segment.end < (result.snippetSourceLength ?? segment.end) && "…"}
        </p>
      ))}
      {result.separated && (
        <p className="text-sm leading-relaxed text-[#4A5568]">
          検索語が離れた箇所にあるため、別々に抜粋しています。同じ話題とは限りません。
        </p>
      )}
      {result.snippetCoverageComplete === false && (
        <p className="text-sm leading-relaxed text-[#4A5568]">
          抜粋に収まらない検索語があります。全文をご確認ください。
        </p>
      )}
    </div>
  );
}

function tokenize(query: string): string[] {
  return query.trim().split(/\s+/).filter(Boolean);
}

function compactForSearch(text: string): string {
  return normalizeForSearch(text).replace(/\s+/g, "");
}

type SourceFilter = "all" | "minutes" | "session" | "decision";
type SearchTab = "sessions" | "members";
type SessionSort = "relevance" | "newest";
type MemberSort = "relevance" | "name" | "city";
type SearchMode = "and" | "or";

const SEARCH_SUGGESTIONS = [
  "除雪",
  "給食無償化",
  "ラピダス",
  "防災",
  "空き家",
  "ヒグマ",
];

const RESULT_PAGE_SIZE = 30;

function normalizeSearchTab(value: string | null | undefined): SearchTab {
  return value === "members" ? "members" : "sessions";
}

function normalizeSourceFilter(value: string | null | undefined): SourceFilter {
  return value === "minutes" || value === "session" || value === "decision" ? value : "all";
}

function normalizeSearchModeParam(value: string | null | undefined): SearchMode {
  return value === "or" ? "or" : "and";
}

function normalizeSessionSortParam(value: string | null | undefined): SessionSort {
  return value === "newest" ? "newest" : "relevance";
}

function normalizeMemberSortParam(value: string | null | undefined): MemberSort {
  return value === "name" || value === "city" ? value : "relevance";
}

function setSearchParam(
  params: URLSearchParams,
  key: string,
  value: string | undefined | null,
  deleteValues: string[] = []
) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || deleteValues.includes(trimmed)) {
    params.delete(key);
    return;
  }
  params.set(key, trimmed);
}

function normalizeSearchParams(params: URLSearchParams) {
  setSearchParam(params, "q", params.get("q"));

  const tab = normalizeSearchTab(params.get("tab"));
  if (tab === "members") {
    params.set("tab", "members");
    params.delete("source");
    params.delete("year");
    params.delete("sessionSort");
  } else {
    params.delete("tab");
    params.delete("faction");
    params.delete("memberSort");
  }

  const city = params.get("city")?.trim() ?? "";
  if (!city || city === "all") {
    params.delete("city");
    params.delete("cityName");
  } else {
    params.set("city", city);
    setSearchParam(params, "cityName", params.get("cityName"));
  }

  const source = normalizeSourceFilter(params.get("source"));
  setSearchParam(params, "source", tab === "sessions" ? source : "all", ["all"]);
  setSearchParam(params, "year", tab === "sessions" ? params.get("year") : "all", ["all"]);
  setSearchParam(params, "faction", tab === "members" ? params.get("faction") : "all", ["all"]);

  const searchMode = normalizeSearchModeParam(params.get("op"));
  setSearchParam(params, "op", searchMode === "or" ? searchMode : "and", ["and"]);
  const sessionSort = normalizeSessionSortParam(params.get("sessionSort"));
  setSearchParam(params, "sessionSort", tab === "sessions" && sessionSort !== "relevance" ? sessionSort : "relevance", ["relevance"]);
  const memberSort = normalizeMemberSortParam(params.get("memberSort"));
  setSearchParam(params, "memberSort", tab === "members" && memberSort !== "relevance" ? memberSort : "relevance", ["relevance"]);
}

type ClientBigramSearchDocument = {
  id: string;
  source: "agenda" | "member_activity" | "member" | "session" | "enriched" | "decision";
  sourceType?: "session" | "minutes" | "decision";
  city: string;
  cityName: string;
  title: string;
  body?: string;
  context?: string;
  metaText?: string;
  council_id?: number | null;
  schedule_id?: number;
  member_name?: string;
  record_id?: string;
  session_id?: string;
  segment_index?: number;
  name?: string;
  furigana?: string;
  party?: string;
  faction?: string;
  committees?: string[];
  href?: string;
  date?: string;
  year?: string;
  committee?: string;
  label?: string;
  speaker?: string;
  start_time?: string;
  question_kind?: string;
  canonical_topics?: string[];
  topics?: string[];
  source_label?: string;
  source_status?: string;
  field?: string;
  fullTextIndexed?: boolean;
  _exactText?: string;
  _excerptsText?: string;
  _bigramExact?: boolean;
};

type ClientBigramPayloadRange = {
  start: number;
  end: number;
  payload_start: number;
  payload_end: number;
  encoding: "gzip";
};

type ClientBigramDocumentRange = ClientBigramPayloadRange & {
  documents_url: string;
};

type ClientBigramExactTextRange = {
  start: number;
  end: number;
  byte_start: number;
  byte_length: number;
  raw_bytes: number;
  encoding: "gzip-member-json";
  exact_text_url: string;
};

type ClientSearchAssetReference = {
  url: string;
  encoding: "gzip";
  bytes: number;
  raw_bytes: number;
  sha256: string;
  raw_sha256: string;
};

type ClientSearchAssetMetadata = {
  url: string;
  encoding: "gzip" | "identity" | "gzip-member-json";
  bytes: number;
  raw_bytes: number;
  sha256: string;
  raw_sha256: string;
  byte_start?: number;
  asset_bytes?: number;
};

type ClientSearchAssetCatalog = {
  version: 1;
  generated_at: string;
  assets: Record<string, ClientSearchAssetMetadata>;
};

type ClientBigramCityEntry = {
  slug: string;
  name: string;
  document_count: number;
  document_ranges: ClientBigramDocumentRange[];
  exact_text_ranges: ClientBigramExactTextRange[];
};

type ClientBigramSearchManifest = {
  version: number;
  generated_at: string;
  scope: "city-bigram";
  city: string;
  document_count: number;
  bucket_count: number;
  ngram_widths: number[];
  positional_trigrams: false;
  buckets: string[];
  exact_terms: string[];
  postings_encoding: "gzip";
  posting_value_encoding: "delta-varint-v1";
  postings_base_url: string;
  asset_catalog: ClientSearchAssetReference;
  document_ranges: ClientBigramDocumentRange[];
  exact_text_ranges: ClientBigramExactTextRange[];
};

type ClientStatewideBigramSearchManifest = {
  version: number;
  generated_at: string;
  scope: "statewide-bigram";
  document_count: number;
  bucket_count: number;
  ngram_widths: number[];
  positional_trigrams: false;
  buckets: string[];
  exact_terms: string[];
  postings_encoding: "gzip";
  posting_value_encoding: "delta-varint-v1";
  asset_catalog: ClientSearchAssetReference;
  cities: ClientBigramCityEntry[];
};

type ClientStatewideBigramPostingValue = string;
type ClientStatewideBigramPostingBucket = Record<
  string,
  Record<string, ClientStatewideBigramPostingValue>
>;
type ClientDecodedNgramPosting = {
  documentIds: number[];
  positionsByDocument?: Map<number, number[]>;
};
type ClientCachedSearchAsset<T> = {
  fingerprint: string;
  promise: Promise<T>;
};
type ClientTransientSearchCaches = {
  manifests: Map<string, Promise<unknown>>;
  catalogs: Map<string, ClientCachedSearchAsset<ClientSearchAssetCatalog>>;
  documents: Map<string, ClientCachedSearchAsset<ClientBigramSearchDocument[]>>;
  exactText: Map<string, ClientCachedSearchAsset<string[]>>;
  postings: Map<string, ClientCachedSearchAsset<ClientStatewideBigramPostingBucket>>;
  snippetExactTextKeys: Set<string>;
  transferBudget: ReturnType<typeof createSearchTransferBudget>;
};

type RankedSessionHit = SessionHit & { score: number };
type RankedMemberHit = MemberHit & { score: number };

const clientBigramManifestCache = new Map<string, ClientBigramSearchManifest>();
const clientStatewideBigramManifestCache = new Map<string, ClientStatewideBigramSearchManifest>();
const MAX_SEARCH_GZIP_BYTES_PER_SEARCH = 16 * 1024 * 1024;
const MAX_SEARCH_RAW_BYTES_PER_SEARCH = 64 * 1024 * 1024;
const MAX_CITY_SEARCH_MANIFEST_BYTES = 512 * 1024;
const MAX_STATEWIDE_SEARCH_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_EXACT_TEXT_SNIPPET_BLOCKS_PER_SEARCH = 12;
const SEARCH_TRANSFER_LIMITS = Object.freeze({
  requests: MAX_SEARCH_ASSET_REQUESTS_PER_QUERY,
  gzipBytes: MAX_SEARCH_GZIP_BYTES_PER_SEARCH,
  rawBytes: MAX_SEARCH_RAW_BYTES_PER_SEARCH,
});

function createClientTransientSearchCaches(): ClientTransientSearchCaches {
  return {
    manifests: new Map(),
    catalogs: new Map(),
    documents: new Map(),
    exactText: new Map(),
    postings: new Map(),
    snippetExactTextKeys: new Set(),
    transferBudget: createSearchTransferBudget(),
  };
}

function clearClientTransientSearchCaches(caches: ClientTransientSearchCaches): void {
  caches.manifests.clear();
  caches.documents.clear();
  caches.catalogs.clear();
  caches.exactText.clear();
  caches.postings.clear();
  caches.snippetExactTextKeys.clear();
  caches.transferBudget.assets.clear();
  caches.transferBudget.retryCounts.clear();
  caches.transferBudget.requests = 0;
  caches.transferBudget.gzipBytes = 0;
  caches.transferBudget.rawBytes = 0;
}

type ClientSearchAssetPlan = {
  key: string;
  gzipBytes: number;
  rawBytes: number;
  allowDecrease?: boolean;
};

function reserveSearchAssets(
  caches: ClientTransientSearchCaches,
  plans: Iterable<ClientSearchAssetPlan>,
  required: boolean
): boolean {
  const accepted = reserveSearchTransferAssets(
    caches.transferBudget,
    plans,
    SEARCH_TRANSFER_LIMITS
  );
  if (!accepted) {
    if (required) {
      throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
    }
    return false;
  }
  return true;
}

function beginSearchAssetFetch(
  caches: ClientTransientSearchCaches,
  plan: ClientSearchAssetPlan,
  required: boolean
): string | null {
  const attemptKey = beginSearchTransferFetch(
    caches.transferBudget,
    plan,
    SEARCH_TRANSFER_LIMITS
  );
  if (!attemptKey && required) {
    throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
  }
  return attemptKey;
}


function yearFromDate(date: string | undefined | null): string {
  const match = date?.match(/^(\d{4})/);
  return match ? match[1] : "";
}

function yearFromCouncilName(name: string): string {
  const norm = name.replace(/[０-９]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0xfee0)
  );
  const reiwa = norm.match(/令和\s*(\d+)/);
  if (reiwa) return String(2018 + Number(reiwa[1]));
  const heisei = norm.match(/平成\s*(\d+)/);
  if (heisei) return String(1988 + Number(heisei[1]));
  const west = norm.match(/(\d{4})/);
  return west ? west[1] : "";
}

function formatSearchDate(date: string | undefined, year: string | undefined): string {
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
  }
  if (!year) return "";
  return /^\d{4}$/.test(year) ? `${year}年` : year;
}

function compactUiText(text: string, maxLength = 48): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

function ResultPager({
  remaining,
  unit,
  onMore,
  onBack,
}: {
  remaining: number;
  unit: string;
  onMore: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
      {remaining > 0 && (
        <button type="button" onClick={onMore} className="min-h-11 rounded-lg border border-[#CBD5E0] bg-white px-4 py-2 text-sm font-bold text-[#1B3A6B] hover:bg-[#E8EEF7]">
          もっと見る（残り{remaining.toLocaleString()}{unit}）
        </button>
      )}
      <button type="button" onClick={onBack} className="min-h-11 rounded-lg border border-[#CBD5E0] bg-white px-4 py-2 text-sm font-bold text-[#1B3A6B] hover:bg-[#E8EEF7]">
        検索条件に戻る
      </button>
    </div>
  );
}

function sortSessionHits(results: RankedSessionHit[]): RankedSessionHit[] {
  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.date !== a.date) return (b.date || "").localeCompare(a.date || "");
    if (b.year !== a.year) return (b.year || "").localeCompare(a.year || "");
    return a.title.localeCompare(b.title, "ja");
  });
}

function sortMemberHits(results: RankedMemberHit[]): RankedMemberHit[] {
  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name, "ja");
  });
}

function buildCityFacets(
  sessionResults: RankedSessionHit[],
  memberResults: RankedMemberHit[]
): SearchFacet[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const result of sessionResults) {
    counts.set(result.city, {
      label: result.cityName,
      count: (counts.get(result.city)?.count ?? 0) + 1,
    });
  }
  for (const result of memberResults) {
    counts.set(result.city, {
      label: result.cityName,
      count: (counts.get(result.city)?.count ?? 0) + 1,
    });
  }
  return Array.from(counts.entries())
    .map(([value, meta]) => ({ value, label: meta.label, count: meta.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ja"));
}

function buildCountFacets<T extends string>(
  values: T[],
  labelFor?: (value: T) => string
): SearchFacet[] {
  const counts = new Map<T, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([value, count]) => ({
      value,
      label: labelFor ? labelFor(value) : value,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ja"));
}

function stripSessionScore(results: RankedSessionHit[]): SessionHit[] {
  return results.map((result) => ({
    id: result.id,
    city: result.city,
    cityName: result.cityName,
    sourceType: result.sourceType,
    title: result.title,
    committee: result.committee,
    href: result.href,
    segIndex: result.segIndex,
    label: result.label,
    startTime: result.startTime,
    context: result.context,
    snippetSegments: result.snippetSegments,
    snippetSourceLength: result.snippetSourceLength,
    separated: result.separated,
    snippetCoverageComplete: result.snippetCoverageComplete,
    field: result.field,
    date: result.date,
    year: result.year,
  }));
}

function stripMemberScore(results: RankedMemberHit[]): MemberHit[] {
  return results.map((result) => ({
    city: result.city,
    cityName: result.cityName,
    href: result.href,
    name: result.name,
    furigana: result.furigana,
    party: result.party,
    faction: result.faction,
    committees: result.committees,
  }));
}

function compactForBigramSearch(text: string): string {
  return normalizeForSearch(text).replace(/[^\p{L}\p{N}]+/gu, "");
}

function bigramsForSearch(text: string): string[] {
  const compact = compactForBigramSearch(text);
  if (!compact) return [];
  if (compact.length === 1) return [compact];
  const terms: string[] = [];
  for (let i = 0; i < compact.length - 1; i += 1) {
    terms.push(compact.slice(i, i + 2));
  }
  return Array.from(new Set(terms));
}

function trigramsForSearch(text: string): string[] {
  const compact = compactForBigramSearch(text);
  if (compact.length < 3) return [];
  const terms: string[] = [];
  for (let index = 0; index < compact.length - 2; index += 1) {
    terms.push(compact.slice(index, index + 3));
  }
  return terms;
}

function candidateNgramsForSearch(text: string): string[] {
  const compact = compactForBigramSearch(text);
  return compact.length >= 3
    ? trigramsForSearch(compact)
    : bigramsForSearch(compact);
}

function supportsBigramQuery(query: string): boolean {
  const tokens = tokenize(query);
  return tokens.length > 0 && tokens.every((token) => compactForBigramSearch(token).length >= 2);
}

function documentSearchText(doc: ClientBigramSearchDocument): string {
  return [
    doc.cityName,
    doc.title,
    doc.committee,
    doc.label,
    doc.speaker,
    doc.body,
    doc.context,
    doc.metaText,
    doc.member_name,
    doc.question_kind,
    doc.source_label,
    doc.source_status,
    doc.name,
    doc.furigana,
    doc.party,
    doc.faction,
    ...(doc.committees ?? []),
  ].filter(Boolean).join(" ");
}

function queryVariantDescriptors(
  q: string,
  matchMode: "strict" | "fallback",
  exactPostingTerms: ReadonlySet<string> = new Set()
): Array<Array<{ terms: string[]; exactByPosting: boolean; positional: boolean }>> {
  const searchQuery = buildSearchQuery(q);
  return searchQuery.tokenGroups
    .map((group) =>
      variantsForBigramMatchMode(group, matchMode)
        .map((variant) => {
          const normalized = variant.normalized || variant.term;
          const compact = compactForBigramSearch(normalized);
          const exactByPosting = exactPostingTerms.has(compact);
          return {
            terms: exactByPosting ? [compact] : candidateNgramsForSearch(normalized),
            exactByPosting: compact.length === 2 || compact.length === 3 || exactByPosting,
            positional: compact.length > 3 && !exactByPosting,
          };
        })
        .filter((variant) => variant.terms.length > 0)
    )
    .filter((group) => group.length > 0);
}

function queryVariantTermGroups(
  q: string,
  matchMode: "strict" | "fallback",
  exactPostingTerms: ReadonlySet<string> = new Set()
): string[][][] {
  return queryVariantDescriptors(q, matchMode, exactPostingTerms).map((group) =>
    group.map((variant) => variant.terms)
  );
}

function candidateResolutionFromBigramPostings(
  q: string,
  searchMode: SearchMode,
  postingsByTerm: Map<string, ClientDecodedNgramPosting>,
  matchMode: "strict" | "fallback",
  exactPostingTerms: ReadonlySet<string> = new Set()
): { candidateIds: number[]; verificationIds: number[] } {
  return resolveBigramCandidates(
    queryVariantDescriptors(q, matchMode, exactPostingTerms),
    searchMode,
    postingsByTerm
  );
}

function readUnsignedPostingVarint(binary: string, state: { offset: number }): number {
  let value = 0;
  let multiplier = 1;
  while (state.offset < binary.length) {
    const byte = binary.charCodeAt(state.offset);
    state.offset += 1;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return value;
    multiplier *= 128;
    if (!Number.isSafeInteger(value) || multiplier > Number.MAX_SAFE_INTEGER) break;
  }
  throw new Error("検索postingが壊れています");
}

type ClientExactTextBlock = {
  key: string;
  url: string;
  byteStart: number;
  bytes: number;
  rawBytes: number;
  assetBytes: number;
  sha256: string;
  rawSha256: string;
  documentCount: number;
};

function exactTextBlockForDocument(
  range: ClientBigramExactTextRange,
  documentId: number,
  assetCatalog: ClientSearchAssetCatalog
): ClientExactTextBlock {
  const documentCount = range.end - range.start;
  const key = `exact:${range.exact_text_url}:${range.byte_start}:${range.byte_length}`;
  const asset = assetCatalog.assets[key];
  if (
    documentId < range.start
    || documentId >= range.end
    || documentCount <= 0
    || !Number.isInteger(range.byte_start)
    || range.byte_start < 0
    || !Number.isInteger(range.byte_length)
    || range.byte_length <= 0
    || !Number.isInteger(range.raw_bytes)
    || range.raw_bytes <= 0
    || !range.exact_text_url.startsWith(
      "/generated/search-bigram-statewide/exact-text/"
    )
    || !exactSearchAssetMetadataMatches(key, asset, {
      url: range.exact_text_url,
      byteStart: range.byte_start,
      bytes: range.byte_length,
      rawBytes: range.raw_bytes,
    })
  ) {
    throw new Error("検索本文ブロック番号が範囲外です");
  }
  return {
    key,
    url: range.exact_text_url,
    byteStart: range.byte_start,
    bytes: range.byte_length,
    rawBytes: range.raw_bytes,
    assetBytes: Number(asset.asset_bytes),
    sha256: asset.sha256,
    rawSha256: asset.raw_sha256,
    documentCount,
  };
}

function decodeClientNgramPosting(
  value: ClientStatewideBigramPostingValue
): ClientDecodedNgramPosting {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("検索postingが壊れています");
  }
  const binary = atob(value);
  const state = { offset: 0 };
  const documentIds: number[] = [];
  let previousDocumentId = -1;
  while (state.offset < binary.length) {
    const documentDelta = readUnsignedPostingVarint(binary, state);
    if (documentDelta <= 0) throw new Error("検索postingが壊れています");
    const documentId = previousDocumentId + documentDelta;
    documentIds.push(documentId);
    previousDocumentId = documentId;
  }
  return { documentIds };
}

function searchAssetPlan(key: string, asset: ClientSearchAssetMetadata): ClientSearchAssetPlan {
  try {
    return searchAssetPlanFromCatalog(key, asset);
  } catch {
    throw new Error("検索asset catalogの対応関係が壊れています");
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function gunzipSearchAsset(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("このブラウザは圧縮検索索引に対応していません");
  }
  return new Response(
    new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))
  ).arrayBuffer();
}

function reconcileSearchAssetActualBytes(
  caches: ClientTransientSearchCaches,
  key: string,
  gzipBytes: number,
  rawBytes: number,
  required: boolean
): boolean {
  const accepted = reconcileSearchTransferAttempt(
    caches.transferBudget,
    key,
    gzipBytes,
    rawBytes,
    SEARCH_TRANSFER_LIMITS
  );
  if (!accepted) {
    if (required) {
      throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
    }
    return false;
  }
  return true;
}

async function loadJsonWithCache<T>(
  url: string,
  cache: Map<string, T>,
  caches: ClientTransientSearchCaches,
  maxBytes: number,
  signal: AbortSignal,
  validate: (value: T) => boolean,
  errorMessage: string
): Promise<T> {
  const cached = cache.get(url);
  if (cached) return cached;
  const inFlight = caches.manifests.get(url) as Promise<T> | undefined;
  if (inFlight) {
    const data = await inFlight;
    if (signal.aborted) throw new Error("検索を中断しました");
    return data;
  }
  const key = `manifest:${url}`;
  const promise = (async () => {
    const attemptKey = beginSearchAssetFetch(
      caches,
      { key, gzipBytes: maxBytes, rawBytes: maxBytes, allowDecrease: true },
      true
    );
    if (!attemptKey) {
      throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
    }
    const response = await fetch(url, { cache: "no-cache", signal });
    const declaredLength = response.headers.get("content-length");
    if (
      declaredLength !== null
      && declaredLength.trim() !== ""
      && Number.isSafeInteger(Number(declaredLength))
      && Number(declaredLength) > maxBytes
    ) {
      await cancelSearchResponseBody(response);
      reconcileSearchAssetActualBytes(
        caches,
        attemptKey,
        Number(declaredLength),
        Number(declaredLength),
        true
      );
      throw new Error(errorMessage);
    }
    if (!response.ok) {
      await cancelSearchResponseBody(response);
      throw new Error(errorMessage);
    }
    const buffer = await response.arrayBuffer();
    const wireBytes = responseWireBytes(response.headers, buffer.byteLength);
    reconcileSearchAssetActualBytes(caches, attemptKey, wireBytes, buffer.byteLength, true);
    if (buffer.byteLength > maxBytes) throw new Error(errorMessage);
    const data = JSON.parse(new TextDecoder().decode(buffer)) as T;
    if (!validate(data)) throw new Error(errorMessage);
    cache.set(url, data);
    return data;
  })();
  caches.manifests.set(url, promise);
  try {
    return await promise;
  } catch (error) {
    caches.manifests.delete(url);
    throw error;
  }
}

async function loadCompressedJsonWithCache<T>(
  url: string,
  payloadCache: Map<string, ClientCachedSearchAsset<T>>,
  caches: ClientTransientSearchCaches,
  assetKey: string,
  asset: ClientSearchAssetMetadata,
  signal: AbortSignal,
  validate: (value: T) => boolean,
  errorMessage: string
): Promise<T> {
  const plan = searchAssetPlan(assetKey, asset);
  const fingerprint = searchAssetMetadataFingerprint(asset);
  const cached = payloadCache.get(url);
  if (cached && cached.fingerprint !== fingerprint) {
    throw new Error("検索asset catalogの世代が一致しません");
  }
  let promise = cached?.promise;
  if (!promise) {
    const attemptKey = beginSearchAssetFetch(caches, plan, true);
    if (!attemptKey) {
      throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
    }
    promise = fetch(url, { cache: "no-cache", signal })
      .then(async (response) => {
        if (!response.ok) {
          const reportedWireBytes = responseWireBytes(response.headers, asset.bytes);
          await cancelSearchResponseBody(response);
          reconcileSearchAssetActualBytes(
            caches,
            attemptKey,
            reportedWireBytes,
            asset.raw_bytes,
            true
          );
          throw new Error(errorMessage);
        }
        const buffer = await response.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const wireBytes = responseWireBytes(response.headers, buffer.byteLength);
        reconcileSearchAssetActualBytes(
          caches,
          attemptKey,
          wireBytes,
          buffer.byteLength,
          true
        );
        let rawBuffer: ArrayBuffer;
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
          if (buffer.byteLength !== asset.bytes || await sha256Hex(buffer) !== asset.sha256) {
            throw new Error(errorMessage);
          }
          rawBuffer = await gunzipSearchAsset(buffer);
        } else {
          rawBuffer = buffer;
        }
        reconcileSearchAssetActualBytes(
          caches,
          attemptKey,
          wireBytes,
          rawBuffer.byteLength,
          true
        );
        if (
          rawBuffer.byteLength !== asset.raw_bytes
          || await sha256Hex(rawBuffer) !== asset.raw_sha256
        ) {
          throw new Error(errorMessage);
        }
        const data = JSON.parse(new TextDecoder().decode(rawBuffer)) as T;
        if (!validate(data)) throw new Error(errorMessage);
        return data;
      })
      .catch((error) => {
        payloadCache.delete(url);
        throw error;
      });
    payloadCache.set(url, { fingerprint, promise });
  }
  const data = await promise;
  if (signal.aborted) throw new Error("検索を中断しました");
  return data;
}

async function loadClientSearchAssetCatalog(
  reference: ClientSearchAssetReference,
  caches: ClientTransientSearchCaches,
  signal: AbortSignal
): Promise<ClientSearchAssetCatalog> {
  if (
    reference?.encoding !== "gzip"
    || reference.url !== "/generated/search-bigram-statewide/asset-catalog.json.gz"
    || !validSearchAssetMetadata(reference)
  ) {
    throw new Error("検索asset catalog参照が壊れています");
  }
  const key = `catalog:${reference.url}`;
  return loadCompressedJsonWithCache<ClientSearchAssetCatalog>(
    reference.url,
    caches.catalogs,
    caches,
    key,
    reference,
    signal,
    (data) =>
      data?.version === 1
      && typeof data.generated_at === "string"
      && data.assets
      && typeof data.assets === "object"
      && !Array.isArray(data.assets)
      && Object.values(data.assets).every(validSearchAssetMetadata),
    "検索asset catalogの読み込みに失敗しました"
  );
}

async function loadClientExactTextBlock(
  block: ClientExactTextBlock,
  caches: ClientTransientSearchCaches,
  signal: AbortSignal,
  required: boolean
): Promise<string[]> {
  const key = block.key;
  const fingerprint = JSON.stringify([
    block.url,
    block.byteStart,
    block.bytes,
    block.rawBytes,
    block.assetBytes,
    block.sha256,
    block.rawSha256,
  ]);
  const cached = caches.exactText.get(key);
  if (cached && cached.fingerprint !== fingerprint) {
    throw new Error("検索本文ブロックの世代が一致しません");
  }
  let promise = cached?.promise;
  if (!promise) {
    const attemptKey = beginSearchAssetFetch(
      caches,
      { key, gzipBytes: block.bytes, rawBytes: block.rawBytes },
      required
    );
    if (!attemptKey) {
      throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
    }
    const byteEnd = block.byteStart + block.bytes - 1;
    const wholeAsset = block.byteStart === 0 && block.bytes === block.assetBytes;
    promise = fetch(block.url, {
      cache: "no-cache",
      headers: wholeAsset ? undefined : { Range: `bytes=${block.byteStart}-${byteEnd}` },
      signal,
    })
      .then(async (response) => {
        const reportedWireBytes = responseWireBytes(response.headers, block.bytes);
        const responseMode = searchExactTextResponseMode(
          response.status,
          response.headers.get("content-range"),
          block.byteStart,
          block.bytes,
          block.assetBytes
        );
        if (!responseMode) {
          await cancelSearchResponseBody(response);
          reconcileSearchAssetActualBytes(
            caches,
            attemptKey,
            reportedWireBytes,
            block.rawBytes,
            required
          );
          throw new Error("検索本文の取得範囲が壊れています");
        }
        const contentLength = response.headers.get("content-length");
        if (
          contentLength !== null
          && contentLength.trim() !== ""
          && Number(contentLength) !== block.bytes
        ) {
          await cancelSearchResponseBody(response);
          reconcileSearchAssetActualBytes(
            caches,
            attemptKey,
            reportedWireBytes,
            block.rawBytes,
            required
          );
          throw new Error("検索本文の部分読み込み長が壊れています");
        }
        const buffer = await response.arrayBuffer();
        if (!reconcileSearchAssetActualBytes(
          caches,
          attemptKey,
          responseWireBytes(response.headers, buffer.byteLength),
          block.rawBytes,
          required
        )) {
          throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
        }
        if (
          buffer.byteLength !== block.bytes
          || await sha256Hex(buffer) !== block.sha256
        ) {
          throw new Error("検索本文ブロックが壊れています");
        }
        const rawBuffer = await gunzipSearchAsset(buffer);
        if (!reconcileSearchAssetActualBytes(
          caches,
          attemptKey,
          responseWireBytes(response.headers, buffer.byteLength),
          rawBuffer.byteLength,
          required
        )) {
          throw new Error("検索範囲が広すぎるため、検索語を追加して絞り込んでください。");
        }
        if (
          rawBuffer.byteLength !== block.rawBytes
          || await sha256Hex(rawBuffer) !== block.rawSha256
        ) {
          throw new Error("検索本文ブロックが壊れています");
        }
        const text = new TextDecoder().decode(rawBuffer);
        const values = JSON.parse(text) as unknown;
        if (
          !Array.isArray(values)
          || values.length !== block.documentCount
          || !values.every((value) => typeof value === "string")
        ) {
          throw new Error("検索本文ブロックが壊れています");
        }
        return values;
      })
      .catch((error) => {
        caches.exactText.delete(key);
        throw error;
      });
    caches.exactText.set(key, { fingerprint, promise });
  }
  return promise;
}

type BigramCandidateResolution = {
  candidateIds: number[];
  verificationIds: number[];
};

function findBigramPayloadRange<T extends { start: number; end: number }>(
  cityMeta: Pick<ClientBigramCityEntry, "slug" | "document_count">,
  ranges: T[],
  documentIndex: number
): T {
  if (!Number.isInteger(documentIndex) || documentIndex < 0 || documentIndex >= cityMeta.document_count) {
    throw new Error(`${cityMeta.slug}の検索文書番号が範囲外です`);
  }
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const range = ranges[middle];
    if (documentIndex < range.start) high = middle - 1;
    else if (documentIndex >= range.end) low = middle + 1;
    else return range;
  }
  throw new Error(`${cityMeta.slug}の検索文書rangeが見つかりません`);
}

function uniqueBigramPayloadRanges<T extends ClientBigramPayloadRange>(
  cityMeta: Pick<ClientBigramCityEntry, "slug" | "document_count">,
  candidates: T[],
  documentIds: number[],
  rangeKey: (range: T) => string
): T[] {
  const ranges = new Map<string, T>();
  for (const documentId of documentIds) {
    const range = findBigramPayloadRange(cityMeta, candidates, documentId);
    ranges.set(rangeKey(range), range);
  }
  return Array.from(ranges.values());
}

function exactTextBlocksForDocumentIds(
  cityMeta: ClientBigramCityEntry,
  documentIds: number[],
  assetCatalog: ClientSearchAssetCatalog
): Map<string, { range: ClientBigramExactTextRange; block: ClientExactTextBlock; documentIds: number[] }> {
  const blocks = new Map<
    string,
    { range: ClientBigramExactTextRange; block: ClientExactTextBlock; documentIds: number[] }
  >();
  for (const documentId of documentIds) {
    const range = findBigramPayloadRange(cityMeta, cityMeta.exact_text_ranges, documentId);
    const block = exactTextBlockForDocument(range, documentId, assetCatalog);
    const key = block.key;
    const entry = blocks.get(key) ?? { range, block, documentIds: [] };
    entry.documentIds.push(documentId);
    blocks.set(key, entry);
  }
  return blocks;
}

function assertExactTextTransferPlan(
  plans: Array<{ cityMeta: ClientBigramCityEntry; documentIds: number[] }>,
  caches: ClientTransientSearchCaches,
  assetCatalog: ClientSearchAssetCatalog
): void {
  const assetPlans: ClientSearchAssetPlan[] = [];
  for (const { cityMeta, documentIds } of plans) {
    for (const [key, { block }] of exactTextBlocksForDocumentIds(
      cityMeta,
      documentIds,
      assetCatalog
    )) {
      assetPlans.push({ key, gzipBytes: block.bytes, rawBytes: block.rawBytes });
    }
  }
  reserveSearchAssets(caches, assetPlans, true);
}

function assertDocumentTransferPlan(
  plans: Array<{ cityMeta: ClientBigramCityEntry; documentIds: number[] }>,
  caches: ClientTransientSearchCaches,
  assetCatalog: ClientSearchAssetCatalog
): void {
  const assetPlans = plans.flatMap(({ cityMeta, documentIds }) =>
    uniqueBigramPayloadRanges(
      cityMeta,
      cityMeta.document_ranges,
      documentIds,
      (range) => range.documents_url
    ).map((range) => {
      const key = `document:${range.documents_url}`;
      return searchAssetPlan(key, assetCatalog.assets[key]);
    })
  );
  reserveSearchAssets(caches, assetPlans, true);
}

async function loadClientBigramCandidateDocuments(
  cityMeta: ClientBigramCityEntry,
  resolutions: {
    strict: BigramCandidateResolution;
    fallback: BigramCandidateResolution;
  },
  q: string,
  searchMode: SearchMode,
  signal: AbortSignal,
  caches: ClientTransientSearchCaches,
  assetCatalog: ClientSearchAssetCatalog,
  includeQuestionExcerpts = false
): Promise<{
  strict: ClientBigramSearchDocument[];
  fallback: ClientBigramSearchDocument[];
}> {
  const candidateIds = unionNumberLists([
    resolutions.strict.candidateIds,
    resolutions.fallback.candidateIds,
  ]);
  if (candidateIds.length === 0) return { strict: [], fallback: [] };

  const verificationIds = unionNumberLists([
    resolutions.strict.verificationIds,
    resolutions.fallback.verificationIds,
  ]);
  assertExactTextTransferPlan([{ cityMeta, documentIds: verificationIds }], caches, assetCatalog);
  assertDocumentTransferPlan([{ cityMeta, documentIds: candidateIds }], caches, assetCatalog);
  const exactTextById = new Map<number, string>();
  const loadExactTexts = async (documentIds: number[], required: boolean) => {
    const blocks = exactTextBlocksForDocumentIds(cityMeta, documentIds, assetCatalog);
    const selectedBlocks: Array<{
      key: string;
      range: ClientBigramExactTextRange;
      block: ClientExactTextBlock;
      documentIds: number[];
    }> = [];
    if (required) {
      reserveSearchAssets(
        caches,
        Array.from(blocks, ([key, { block }]) => ({
          key,
          gzipBytes: block.bytes,
          rawBytes: block.rawBytes,
        })),
        true
      );
      for (const [key, value] of blocks) selectedBlocks.push({ key, ...value });
    } else {
      for (const [key, value] of blocks) {
        if (!caches.snippetExactTextKeys.has(key)) {
          if (
            caches.snippetExactTextKeys.size
            >= MAX_EXACT_TEXT_SNIPPET_BLOCKS_PER_SEARCH
          ) {
            continue;
          }
          if (!reserveSearchAssets(
            caches,
            [{ key, gzipBytes: value.block.bytes, rawBytes: value.block.rawBytes }],
            false
          )) {
            continue;
          }
          caches.snippetExactTextKeys.add(key);
        }
        selectedBlocks.push({ key, ...value });
      }
    }
    const payloads = await Promise.all(
      selectedBlocks.map(async ({ range, block, documentIds: ids }) => {
        try {
          return {
            range,
            documentIds: ids,
            texts: await loadClientExactTextBlock(block, caches, signal, required),
          };
        } catch (error) {
          if (required || signal.aborted) throw error;
          return null;
        }
      })
    );
    for (const payload of payloads) {
      if (!payload) continue;
      for (const documentId of payload.documentIds) {
        const text = payload.texts[documentId - payload.range.start];
        if (typeof text !== "string") {
          if (required) throw new Error(`${cityMeta.slug}の検索本文が欠落しています`);
          continue;
        }
        exactTextById.set(documentId, text);
      }
    }
  };
  await loadExactTexts(verificationIds, true);

  const documentsById = new Map<number, ClientBigramSearchDocument>();
  const loadDocuments = async (documentIds: number[]) => {
    const documentRanges = uniqueBigramPayloadRanges(
      cityMeta,
      cityMeta.document_ranges,
      documentIds,
      (range) => range.documents_url
    );
    reserveSearchAssets(caches, documentRanges.map((range) => {
      const key = `document:${range.documents_url}`;
      return searchAssetPlan(key, assetCatalog.assets[key]);
    }), true);
    const documentPayloads = await Promise.all(
      documentRanges.map(async (range) => ({
        range,
        documents: await loadCompressedJsonWithCache<ClientBigramSearchDocument[]>(
          range.documents_url,
          caches.documents,
          caches,
          `document:${range.documents_url}`,
          assetCatalog.assets[`document:${range.documents_url}`],
          signal,
          (data) => Array.isArray(data) && data.length >= range.payload_end,
          "検索文書rangeの読み込みに失敗しました"
        ),
      }))
    );
    for (const { range, documents } of documentPayloads) {
      payloadSliceForRange(documents, range)
        .forEach((document, offset) => {
          documentsById.set(range.start + offset, document);
        });
    }
  };
  await loadDocuments(verificationIds);

  const exactEvaluationText = (documentId: number) => {
    const evidenceText = exactTextById.get(documentId);
    const document = documentsById.get(documentId);
    if (evidenceText === undefined || !document) {
      throw new Error(`${cityMeta.slug}の検索本文が欠落しています`);
    }
    if (document.source === "member_activity") {
      return [
        document.cityName,
        document.member_name,
        document.title,
        document.committee,
        document.label,
        document.metaText,
        evidenceText,
      ].filter(Boolean).join(" ");
    }
    return [documentSearchText(document), evidenceText].filter(Boolean).join(" ");
  };

  const searchQuery = buildSearchQuery(q);
  const acceptedIds = (mode: "strict" | "fallback") => {
    const resolution = resolutions[mode];
    const verificationSet = new Set(resolution.verificationIds);
    const evaluateText = createSearchTextEvaluator(searchQuery, searchMode, mode);
    return resolution.candidateIds.filter((documentId) => {
      if (!verificationSet.has(documentId)) return true;
      return evaluateText(exactEvaluationText(documentId)).matched;
    });
  };
  const accepted = {
    strict: acceptedIds("strict"),
    fallback: acceptedIds("fallback"),
  };
  const acceptedDocumentIds = unionNumberLists([accepted.strict, accepted.fallback]);
  await loadDocuments(acceptedDocumentIds);

  // A bounded optional Range read gives the first raw-minutes results a useful
  // excerpt even when a short n-gram or dedicated exact posting proved the hit.
  const snippetDocumentIds = acceptedDocumentIds
    .filter((documentId) => {
      if (exactTextById.has(documentId)) return false;
      const document = documentsById.get(documentId);
      return document?.sourceType === "minutes" && document.fullTextIndexed === true;
    })
    .sort((left, right) => {
      const leftRaw = documentsById.get(left)?.id.startsWith("agenda-fulltext:") ? 0 : 1;
      const rightRaw = documentsById.get(right)?.id.startsWith("agenda-fulltext:") ? 0 : 1;
      return leftRaw - rightRaw || left - right;
    })
    .slice(0, 12);
  // 自治体内の検索では残りの取得枠で質問本文も補う。表示用に加えた本文は検索順位に使わない。
  const evaluateExcerpt = createSearchTextEvaluator(searchQuery, searchMode, "strict");
  const displayOnly = new Set(includeQuestionExcerpts ? acceptedDocumentIds
    .flatMap((id) => {
      const doc = documentsById.get(id);
      if (doc?.source !== "member_activity" || !doc.fullTextIndexed || exactTextById.has(id)
        || snippetDocumentIds.includes(id)) return [];
      return [{ id, score: evaluateExcerpt(documentSearchText(doc)).score, date: doc.date ?? "" }];
    })
    .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date))
    .slice(0, 3)
    .map(({ id }) => id) : []);
  await loadExactTexts([...snippetDocumentIds, ...displayOnly], false);

  const hydrate = (resolution: BigramCandidateResolution, documentIds: number[]) => {
    const verificationSet = new Set(resolution.verificationIds);
    return documentIds.map((documentId) => {
      const document = documentsById.get(documentId);
      if (!document) throw new Error(`${cityMeta.slug}の検索文書が欠落しています`);
      const exactText = exactTextById.has(documentId) && !displayOnly.has(documentId)
        ? exactEvaluationText(documentId)
        : undefined;
      const excerptsText = exactTextById.get(documentId);
      if (!verificationSet.has(documentId)) {
        return { ...document, _exactText: exactText, _excerptsText: excerptsText, _bigramExact: true };
      }
      return { ...document, _exactText: exactEvaluationText(documentId), _excerptsText: excerptsText, _bigramExact: false };
    });
  };

  return {
    strict: hydrate(resolutions.strict, accepted.strict),
    fallback: hydrate(resolutions.fallback, accepted.fallback),
  };
}

async function loadClientBigramCitySearch(
  city: string,
  q: string,
  searchMode: SearchMode,
  matchMode: "strict" | "fallback",
  signal: AbortSignal,
  caches: ClientTransientSearchCaches
): Promise<{
  manifest: ClientBigramSearchManifest;
  candidateDocs: {
    strict: ClientBigramSearchDocument[];
    fallback: ClientBigramSearchDocument[];
  };
}> {
  if (!validateSearchQueryLimits(q).ok) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  if (!supportsBigramQuery(q)) {
    throw new Error("1文字検索は分割検索インデックスを使用します");
  }
  const baseUrl = `/generated/search-bigram-cities/${city}`;
  const manifest = await loadJsonWithCache<ClientBigramSearchManifest>(
    `${baseUrl}/manifest.json`,
    clientBigramManifestCache,
    caches,
    MAX_CITY_SEARCH_MANIFEST_BYTES,
    signal,
    (data) =>
      data?.version === 5
      && data.scope === "city-bigram"
      && data.city === city
      && Number.isFinite(data.bucket_count)
      && Array.isArray(data.ngram_widths)
      && data.ngram_widths.includes(2)
      && data.ngram_widths.includes(3)
      && data.positional_trigrams === false
      && Array.isArray(data.exact_terms)
      && data.postings_encoding === "gzip"
      && data.posting_value_encoding === "delta-varint-v1"
      && data.postings_base_url === "/generated/search-bigram-statewide/postings"
      && data.asset_catalog?.encoding === "gzip"
      && validSearchAssetMetadata(data.asset_catalog)
      && Array.isArray(data.document_ranges)
      && data.document_ranges.every(
        (range) =>
          range.encoding === "gzip"
          && range.documents_url.startsWith(
            "/generated/search-bigram-statewide/documents/"
          )
      )
      && Array.isArray(data.exact_text_ranges)
      && data.exact_text_ranges.every(
        (range) =>
          range.encoding === "gzip-member-json"
          && Number.isInteger(range.byte_start)
          && Number.isInteger(range.byte_length)
          && Number.isInteger(range.raw_bytes)
          && range.exact_text_url.startsWith(
            "/generated/search-bigram-statewide/exact-text/"
          )
      ),
    "市別検索インデックスの読み込みに失敗しました"
  );
  const assetCatalog = await loadClientSearchAssetCatalog(manifest.asset_catalog, caches, signal);
  if (assetCatalog.generated_at !== manifest.generated_at) {
    throw new Error("検索asset catalogの世代が一致しません");
  }
  const exactPostingTerms = new Set(manifest.exact_terms);
  const terms = Array.from(
    new Set(queryVariantTermGroups(q, matchMode, exactPostingTerms).flat(2))
  );
  const bucketFiles = Array.from(new Set(terms.map((term) => bigramBucketFile(bigramBucket(term)))))
    .filter((file) => manifest.buckets.includes(file));
  if (!validateSearchPostingPlan(terms, bucketFiles).ok) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  const postingUrls = bucketFiles.map((file) => `${manifest.postings_base_url}/${file}`);
  reserveSearchAssets(caches, postingUrls.map((url) => {
    const key = `posting:${url}`;
    return searchAssetPlan(key, assetCatalog.assets[key]);
  }), true);
  const buckets = await Promise.all(
    postingUrls.map((url) =>
      loadCompressedJsonWithCache<ClientStatewideBigramPostingBucket>(
        url,
        caches.postings,
        caches,
        `posting:${url}`,
        assetCatalog.assets[`posting:${url}`],
        signal,
        (data) => data && typeof data === "object" && !Array.isArray(data),
        "市別検索インデックスの読み込みに失敗しました"
      )
    )
  );
  const postingsByTerm = new Map<string, ClientDecodedNgramPosting>();
  for (const bucket of buckets) {
    for (const term of terms) {
      const ids = bucket[term]?.[city];
      if (ids) postingsByTerm.set(term, decodeClientNgramPosting(ids));
    }
  }
  const cityMeta: ClientBigramCityEntry = {
    slug: city,
    name: city,
    document_count: manifest.document_count,
    document_ranges: manifest.document_ranges,
    exact_text_ranges: manifest.exact_text_ranges,
  };
  const resolutions = {
    strict: matchMode === "strict"
      ? candidateResolutionFromBigramPostings(
          q,
          searchMode,
          postingsByTerm,
          "strict",
          exactPostingTerms
        )
      : { candidateIds: [], verificationIds: [] },
    fallback: matchMode === "fallback"
      ? candidateResolutionFromBigramPostings(
          q,
          searchMode,
          postingsByTerm,
          "fallback",
          exactPostingTerms
        )
      : { candidateIds: [], verificationIds: [] },
  };
  const candidateDocs = await loadClientBigramCandidateDocuments(
    cityMeta,
    resolutions,
    q,
    searchMode,
    signal,
    caches,
    assetCatalog,
    true
  );
  return { manifest, candidateDocs };
}

async function loadClientBigramStatewideSearch(
  manifestUrl: string,
  q: string,
  searchMode: SearchMode,
  matchMode: "strict" | "fallback",
  signal: AbortSignal,
  caches: ClientTransientSearchCaches
): Promise<{
  manifest: ClientStatewideBigramSearchManifest;
  candidateDocs: {
    strict: ClientBigramSearchDocument[];
    fallback: ClientBigramSearchDocument[];
  };
}> {
  if (!validateSearchQueryLimits(q).ok) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  if (!supportsBigramQuery(q)) {
    throw new Error("1文字検索は分割検索インデックスを使用します");
  }
  if (manifestUrl !== "/generated/search-bigram-statewide/manifest.json") {
    throw new Error("全道検索インデックスURLが壊れています");
  }
  const manifest = await loadJsonWithCache<ClientStatewideBigramSearchManifest>(
    manifestUrl,
    clientStatewideBigramManifestCache,
    caches,
    MAX_STATEWIDE_SEARCH_MANIFEST_BYTES,
    signal,
    (data) =>
      data?.version === 5
      && data.scope === "statewide-bigram"
      && Array.isArray(data.buckets)
      && Array.isArray(data.exact_terms)
      && Array.isArray(data.ngram_widths)
      && data.ngram_widths.includes(2)
      && data.ngram_widths.includes(3)
      && data.positional_trigrams === false
      && data.postings_encoding === "gzip"
      && data.posting_value_encoding === "delta-varint-v1"
      && data.asset_catalog?.encoding === "gzip"
      && validSearchAssetMetadata(data.asset_catalog)
      && Array.isArray(data.cities)
      && data.cities.every(
        (city) =>
          Array.isArray(city.document_ranges)
          && city.document_ranges.every(
            (range) =>
              range.encoding === "gzip"
              && range.documents_url.startsWith(
                "/generated/search-bigram-statewide/documents/"
              )
          )
          && Array.isArray(city.exact_text_ranges)
          && city.exact_text_ranges.every(
            (range) =>
              range.encoding === "gzip-member-json"
              && Number.isInteger(range.byte_start)
              && Number.isInteger(range.byte_length)
              && Number.isInteger(range.raw_bytes)
              && range.exact_text_url.startsWith(
                "/generated/search-bigram-statewide/exact-text/"
              )
          )
      )
      && Number.isFinite(data.bucket_count),
    "全道検索インデックスの読み込みに失敗しました"
  );
  const assetCatalog = await loadClientSearchAssetCatalog(manifest.asset_catalog, caches, signal);
  if (assetCatalog.generated_at !== manifest.generated_at) {
    throw new Error("検索asset catalogの世代が一致しません");
  }
  const exactPostingTerms = new Set(manifest.exact_terms);
  const terms = Array.from(
    new Set(queryVariantTermGroups(q, matchMode, exactPostingTerms).flat(2))
  );
  const bucketFiles = Array.from(new Set(terms.map((term) => bigramBucketFile(bigramBucket(term)))))
    .filter((file) => manifest.buckets.includes(file));
  if (!validateSearchPostingPlan(terms, bucketFiles).ok) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  const manifestBaseUrl = manifestUrl.slice(0, manifestUrl.lastIndexOf("/"));
  const postingUrls = bucketFiles.map((file) => `${manifestBaseUrl}/postings/${file}`);
  reserveSearchAssets(caches, postingUrls.map((url) => {
    const key = `posting:${url}`;
    return searchAssetPlan(key, assetCatalog.assets[key]);
  }), true);
  const buckets = await Promise.all(
    postingUrls.map((url) =>
      loadCompressedJsonWithCache<ClientStatewideBigramPostingBucket>(
        url,
        caches.postings,
        caches,
        `posting:${url}`,
        assetCatalog.assets[`posting:${url}`],
        signal,
        (data) => data && typeof data === "object" && !Array.isArray(data),
        "全道検索インデックスの読み込みに失敗しました"
      )
    )
  );

  const postingsByCity = new Map<string, Map<string, ClientDecodedNgramPosting>>();
  for (const bucket of buckets) {
    for (const term of terms) {
      for (const [city, ids] of Object.entries(bucket[term] ?? {})) {
        if (!postingsByCity.has(city)) postingsByCity.set(city, new Map());
        postingsByCity.get(city)?.set(term, decodeClientNgramPosting(ids));
      }
    }
  }

  const manifestCities = new Map(manifest.cities.map((city) => [city.slug, city]));
  const candidatesByCity = Array.from(postingsByCity.entries()).flatMap(
    ([city, postingsByTerm]) => {
      const strict = matchMode === "strict"
        ? candidateResolutionFromBigramPostings(
            q,
            searchMode,
            postingsByTerm,
            "strict",
            exactPostingTerms
          )
        : { candidateIds: [], verificationIds: [] };
      const fallback = matchMode === "fallback"
        ? candidateResolutionFromBigramPostings(
            q,
            searchMode,
            postingsByTerm,
            "fallback",
            exactPostingTerms
          )
        : { candidateIds: [], verificationIds: [] };
      const candidateIds = unionNumberLists([strict.candidateIds, fallback.candidateIds]);
      const cityMeta = manifestCities.get(city);
      return cityMeta && candidateIds.length > 0
        ? [{ cityMeta, resolutions: { strict, fallback } }]
        : [];
    }
  );
  assertExactTextTransferPlan(
    candidatesByCity.map(({ cityMeta, resolutions }) => ({
      cityMeta,
      documentIds: unionNumberLists([
        resolutions.strict.verificationIds,
        resolutions.fallback.verificationIds,
      ]),
    })),
    caches,
    assetCatalog
  );
  assertDocumentTransferPlan(
    candidatesByCity.map(({ cityMeta, resolutions }) => ({
      cityMeta,
      documentIds: unionNumberLists([
        resolutions.strict.candidateIds,
        resolutions.fallback.candidateIds,
      ]),
    })),
    caches,
    assetCatalog
  );
  const cityCandidates = await Promise.all(
    candidatesByCity.map(({ cityMeta, resolutions }) =>
      loadClientBigramCandidateDocuments(
        cityMeta,
        resolutions,
        q,
        searchMode,
        signal,
        caches,
        assetCatalog
      )
    )
  );
  const candidateDocs = {
    strict: cityCandidates.flatMap((candidate) => candidate.strict),
    fallback: cityCandidates.flatMap((candidate) => candidate.fallback),
  };
  return { manifest, candidateDocs };
}

function dedupeSessionHits(results: RankedSessionHit[]): RankedSessionHit[] {
  const byKey = new Map<string, RankedSessionHit>();
  for (const result of sortSessionHits(results)) {
    const isMemberActivity = result.id.startsWith("member_activity:");
    const key = isMemberActivity
      ? `${result.city}:member_activity:${result.id}`
      : result.sourceType === "minutes" && result.href.includes("/minutes/")
        ? `${result.city}:minutes:${result.href.split("?")[0]}`
        : `${result.city}:${result.sourceType}:${result.id}`;
    if (!byKey.has(key)) byKey.set(key, result);
  }
  return Array.from(byKey.values());
}

function runClientBigramDocumentSearch(
  candidateDocs: {
    strict: ClientBigramSearchDocument[];
    fallback: ClientBigramSearchDocument[];
  },
  options: {
    q: string;
    searchMode: SearchMode;
    cityFilter: string;
    sourceFilter: SourceFilter;
    yearFilter: string;
    factionFilter: string;
  },
  resultScope: {
    scope: SearchIndexScope;
    label: string;
    fullSearchAvailable: boolean;
  }
): SearchResponse {
  const { q, searchMode, cityFilter, sourceFilter, yearFilter, factionFilter } = options;
  const searchQuery = buildSearchQuery(q);
  const queryAssist = buildSearchAssist(q);
  const exactExpandedTerms = queryAssist.find((group) => group.kind === "exact")?.terms ?? [];
  const relatedExpandedTerms = queryAssist.find((group) => group.kind === "related")?.terms ?? [];
  const searchSuggestions = queryAssist.find((group) => group.kind === "suggestion")?.terms ?? [];
  const tokens = searchQuery.highlightTokens;

  const collectResults = (
    mode: "strict" | "fallback"
  ): { sessionResults: RankedSessionHit[]; memberResults: RankedMemberHit[] } => {
    const sessionResults: RankedSessionHit[] = [];
    const memberResults: RankedMemberHit[] = [];
    const evaluateText = createSearchTextEvaluator(searchQuery, searchMode, mode);

    for (const doc of candidateDocs[mode]) {
      const metadataSearchText = documentSearchText(doc);
      const metadataEvaluation = evaluateText(metadataSearchText);
      const searchText = doc._exactText ?? metadataSearchText;
      const evaluation = evaluateText(searchText);
      const matchedByExactBigram = doc._bigramExact === true;
      if (!evaluation.matched && !matchedByExactBigram) continue;
      const matchedOutsideMetadata = !metadataEvaluation.matched;

      if (doc.source === "member") {
        const name = doc.name || doc.member_name || doc.title;
        const furigana = doc.furigana ?? "";
        const party = doc.party ?? "";
        const faction = doc.faction ?? "";
        const committees = doc.committees ?? [];
        let score = evaluation.score + 20;
        if (evaluateText(name).matched) score += 28;
        if (furigana && evaluateText(furigana).matched) score += 20;
        if (party && evaluateText(party).matched) score += 10;
        if (faction && evaluateText(faction).matched) score += 12;
        memberResults.push({
          city: doc.city,
          cityName: doc.cityName,
          href: doc.href || `/${doc.city}`,
          name,
          furigana,
          party,
          faction,
          committees,
          score,
        });
        continue;
      }

      const sourceType = doc.sourceType ?? (doc.source === "decision" ? "decision" : doc.source === "session" ? "session" : "minutes");
      const resultHref = doc.href || `/${doc.city}`;
      // _exactText には検索用の内部区分や日付も連結される。読者には本文か表示用の説明だけを渡す。
      const excerptText = doc._excerptsText || doc.context || doc.body || "";
      const excerpt = excerptText ? excerptSearchText(excerptText, tokens, 100) : "";
      const sourceHint = sourceType === "session" ? "会議録速報"
        : sourceType === "decision" ? "議決結果" : "議事録";
      const visibleText = compactForSearch(excerpt);
      const hasVisibleMatch = tokens.some((token) => visibleText.includes(compactForSearch(token)));
      const context = excerpt && (hasVisibleMatch || (doc.source !== "member_activity" && !matchedOutsideMetadata))
        ? excerpt
        : sourceHint + "で該当箇所を確認できます。";
      let score = evaluation.score + (
        doc.source === "member_activity"
          ? 32
          : matchedOutsideMetadata
            ? 6
            : doc.source === "agenda"
              ? 14
              : 8
      );
      if (evaluateText(doc.title).matched) score += 16;
      if (doc.member_name && evaluateText(doc.member_name).matched) score += 12;
      if (doc.committee && evaluateText(doc.committee).matched) score += 8;
      sessionResults.push({
        id: doc.id,
        city: doc.city,
        cityName: doc.cityName,
        sourceType,
        title: doc.title,
        committee: doc.committee ?? (sourceType === "decision" ? "議決結果" : ""),
        href: sourceType === "minutes" && resultHref.includes("/minutes/")
          ? appendSearchQueryToHref(resultHref, q, { op: searchMode, scheduleId: doc.schedule_id })
          : resultHref,
        segIndex: 0,
        label: doc.source === "session" && doc.speaker && !doc.label?.includes(doc.speaker)
          ? [doc.speaker, doc.label].filter(Boolean).join("・")
          : doc.label ?? "",
        startTime: doc.start_time ?? "",
        context,
        ...((doc.source === "agenda" && sourceType === "minutes") || (doc.source === "member_activity" && doc._excerptsText)
          ? buildMultiTermSearchExcerpt(doc._excerptsText || doc.body || "", tokens)
          : null),
        field: doc.field ?? (sourceType === "decision" ? "議決" : sourceType === "session" ? "会議録速報" : "議事録"),
        date: doc.date,
        year: doc.year || yearFromDate(doc.date) || yearFromCouncilName(doc.title),
        score,
      });
    }

    return {
      sessionResults: dedupeSessionHits(sessionResults),
      memberResults: sortMemberHits(memberResults),
    };
  };

  const strictResults = collectResults("strict");
  let sessionResults = strictResults.sessionResults;
  let memberResults = strictResults.memberResults;
  let sessionRescued = false;
  let memberRescued = false;

  const sessionMatchesActiveFilters = (result: RankedSessionHit) =>
    (cityFilter === "all" || result.city === cityFilter)
    && (sourceFilter === "all" || result.sourceType === sourceFilter)
    && (yearFilter === "all" || result.year === yearFilter);
  const memberMatchesActiveFilters = (result: RankedMemberHit) =>
    (cityFilter === "all" || result.city === cityFilter)
    && (
      factionFilter === "all"
      || (result.faction || "無所属") === factionFilter
    );

  if (
    !sessionResults.some(sessionMatchesActiveFilters)
    || !memberResults.some(memberMatchesActiveFilters)
  ) {
    const fallbackResults = collectResults("fallback");
    if (
      !sessionResults.some(sessionMatchesActiveFilters)
      && fallbackResults.sessionResults.some(sessionMatchesActiveFilters)
    ) {
      sessionResults = fallbackResults.sessionResults;
      sessionRescued = true;
    }
    if (
      !memberResults.some(memberMatchesActiveFilters)
      && fallbackResults.memberResults.some(memberMatchesActiveFilters)
    ) {
      memberResults = fallbackResults.memberResults;
      memberRescued = true;
    }
  }

  const baseCityFacets = buildCityFacets(sessionResults, memberResults);
  const cityScopedSessions =
    cityFilter === "all" ? sessionResults : sessionResults.filter((result) => result.city === cityFilter);
  const cityScopedMembers =
    cityFilter === "all" ? memberResults : memberResults.filter((result) => result.city === cityFilter);
  const sessionSourceFacets = buildCountFacets(
    cityScopedSessions.map((result) => result.sourceType),
    (value) =>
      ({
        minutes: "議事録",
        session: "会議録速報",
        decision: "議決結果",
      })[value] ?? value
  );
  const effectiveSourceFilter = sourceFilter;
  const sourceScopedSessions =
    effectiveSourceFilter === "all"
      ? cityScopedSessions
      : cityScopedSessions.filter((result) => result.sourceType === effectiveSourceFilter);
  const sessionYearFacets = buildCountFacets(
    sourceScopedSessions.map((result) => result.year).filter(Boolean)
  );
  const effectiveYearFilter = yearFilter;
  const filteredSessions =
    effectiveYearFilter === "all"
      ? sourceScopedSessions
      : sourceScopedSessions.filter((result) => result.year === effectiveYearFilter);
  const memberFactionFacets = buildCountFacets(
    cityScopedMembers.map((result) => result.faction || "無所属")
  );
  const effectiveFactionFilter = factionFilter;
  const filteredMembers =
    effectiveFactionFilter === "all"
      ? cityScopedMembers
      : cityScopedMembers.filter((result) => (result.faction || "無所属") === effectiveFactionFilter);
  const maxResults = 200;

  return {
    sessionResults: stripSessionScore(filteredSessions.slice(0, maxResults)),
    memberResults: stripMemberScore(filteredMembers.slice(0, maxResults)),
    sessionTotal: filteredSessions.length,
    memberTotal: filteredMembers.length,
    sessionBaseTotal: filteredSessions.length,
    memberBaseTotal: filteredMembers.length,
    truncated: filteredSessions.length > maxResults || filteredMembers.length > maxResults,
    rescued: sessionRescued || memberRescued,
    sessionRescued,
    memberRescued,
    highlightTokens: tokens,
    queryAssist,
    exactExpandedTerms,
    relatedExpandedTerms,
    searchSuggestions,
    searchMode,
    facets: {
      cities: baseCityFacets,
      sessionSources: sessionSourceFacets,
      sessionYears: sessionYearFacets,
      memberFactions: memberFactionFacets,
    },
    searchScope: resultScope.scope,
    searchScopeLabel: resultScope.label,
    fullSearchAvailable: resultScope.fullSearchAvailable,
  };
}

function runClientBigramCitySearch(
  cityData: {
    manifest: ClientBigramSearchManifest;
    candidateDocs: {
      strict: ClientBigramSearchDocument[];
      fallback: ClientBigramSearchDocument[];
    };
  },
  options: {
    q: string;
    searchMode: SearchMode;
    cityFilter: string;
    sourceFilter: SourceFilter;
    yearFilter: string;
    factionFilter: string;
    tab: "sessions" | "members";
  }
): SearchResponse {
  return runClientBigramDocumentSearch(cityData.candidateDocs, options, {
    scope: "city",
    label: "選択中の市町村全期間",
    fullSearchAvailable: false,
  });
}

function runClientBigramStatewideSearch(
  candidateDocs: {
    strict: ClientBigramSearchDocument[];
    fallback: ClientBigramSearchDocument[];
  },
  options: {
    q: string;
    searchMode: SearchMode;
    cityFilter: string;
    sourceFilter: SourceFilter;
    yearFilter: string;
    factionFilter: string;
  }
): SearchResponse {
  return runClientBigramDocumentSearch(candidateDocs, options, {
    scope: "full",
    label: "全期間",
    fullSearchAvailable: false,
  });
}

async function runClientStatewideFullSearch(
  urls: {
    bigramIndexUrl?: string;
  },
  options: {
    q: string;
    searchMode: SearchMode;
    cityFilter: string;
    sourceFilter: SourceFilter;
    yearFilter: string;
    factionFilter: string;
    tab: "sessions" | "members";
  },
  signal: AbortSignal,
  caches: ClientTransientSearchCaches
): Promise<SearchResponse> {
  if (!supportsBigramQuery(options.q)) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  const strictData = await loadClientBigramStatewideSearch(
    urls.bigramIndexUrl ?? "/generated/search-bigram-statewide/manifest.json",
    options.q,
    options.searchMode,
    "strict",
    signal,
    caches
  );
  let response = runClientBigramStatewideSearch(strictData.candidateDocs, options);
  const activeBaseTotal = options.tab === "sessions"
    ? response.sessionBaseTotal
    : response.memberBaseTotal;
  if (activeBaseTotal === 0) {
    const fallbackData = await loadClientBigramStatewideSearch(
      urls.bigramIndexUrl ?? "/generated/search-bigram-statewide/manifest.json",
      options.q,
      options.searchMode,
      "fallback",
      signal,
      caches
    );
    response = runClientBigramStatewideSearch(
      {
        strict: strictData.candidateDocs.strict,
        fallback: fallbackData.candidateDocs.fallback,
      },
      options
    );
  }
  return response;
}

type RequestOptions = {
  q: string;
  searchMode: SearchMode;
  cityFilter: string;
  sourceFilter: SourceFilter;
  yearFilter: string;
  factionFilter: string;
  tab: SearchTab;
};

async function requestResults(
  { q, searchMode, cityFilter, sourceFilter, yearFilter, factionFilter, tab }: RequestOptions,
  signal: AbortSignal,
  transientCaches: ClientTransientSearchCaches
): Promise<SearchResponse> {
  if (!validateSearchQueryLimits(q).ok) {
    throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
  }
  const params = new URLSearchParams({
    q,
    op: searchMode,
  });
  if (cityFilter !== "all") params.set("city", cityFilter);
  if (tab === "sessions" && sourceFilter !== "all") params.set("source", sourceFilter);
  if (tab === "sessions" && yearFilter !== "all") params.set("year", yearFilter);
  if (tab === "members" && factionFilter !== "all") params.set("faction", factionFilter);
  const res = await fetch(`/api/search?${params.toString()}`, { signal });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "検索に失敗しました");
  }
  let data = (await res.json()) as SearchResponse;
  if (data.clientSearchRequired) {
    const clientSearchOptions = {
      q,
      searchMode,
      cityFilter,
      sourceFilter,
      yearFilter,
      factionFilter,
      tab,
    };
    if (cityFilter !== "all") {
      if (!supportsBigramQuery(q)) throw new Error(SEARCH_QUERY_LIMIT_MESSAGE);
      const strictCityData = await loadClientBigramCitySearch(
        cityFilter,
        q,
        searchMode,
        "strict",
        signal,
        transientCaches
      );
      data = runClientBigramCitySearch(strictCityData, clientSearchOptions);
      const activeBaseTotal = tab === "sessions"
        ? data.sessionBaseTotal
        : data.memberBaseTotal;
      if (activeBaseTotal === 0) {
        const fallbackCityData = await loadClientBigramCitySearch(
          cityFilter,
          q,
          searchMode,
          "fallback",
          signal,
          transientCaches
        );
        data = runClientBigramCitySearch(
          {
            manifest: strictCityData.manifest,
            candidateDocs: {
              strict: strictCityData.candidateDocs.strict,
              fallback: fallbackCityData.candidateDocs.fallback,
            },
          },
          clientSearchOptions
        );
      }
    } else {
      data = await runClientStatewideFullSearch(
        {
          bigramIndexUrl: data.bigramIndexUrl,
        },
        clientSearchOptions,
        signal,
        transientCaches
      );
    }
  }
  return data;
}

function memberDestination(member: MemberHit) {
  const detail = /\/members\/[1-9]\d*(?:[/?#]|$)/.test(member.href);
  return detail
    ? { href: member.href, label: "議員ページ" }
    : { href: `/${member.city}#members`, label: "議員名簿" };
}

const resultStyle = "group block px-4 py-5 hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2A5298] sm:px-6 [overflow-wrap:anywhere]";

function RecordResult({ result, tokens, onNavigate }: { result: SessionHit; tokens: string[]; onNavigate: () => void }) {
  const date = formatSearchDate(result.date, result.year);
  const isActivity = result.id.startsWith("member_activity:");
  const question = isActivity ? result.committee : "";
  const source = result.sourceType === "decision" ? "議決結果"
    : result.sourceType === "session" ? "会議録速報（暫定）"
    : result.city === "iwamizawa" ? "会議録検索の掲載文" : "公式議事録";
  const extra = [
    !question && result.committee && !["議題", "公式議事録", "議決結果"].includes(result.committee) ? result.committee : "",
    !isActivity && result.label && result.label !== result.committee ? result.label : "",
    result.startTime ? result.startTime + "〜" : "",
  ].filter(Boolean).join("　");

  const summary = (
    <Link href={result.href} rel={result.href.includes("?") ? "nofollow" : undefined} prefetch={false} onNavigate={onNavigate} className={resultStyle}>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#4A5568]">
        <span className="font-bold text-[#1B3A6B]">{result.cityName}</span>
        <span className={result.sourceType === "session"
          ? "rounded bg-[#FFF7E6] px-1.5 py-0.5 text-xs font-bold text-[#78451F]"
          : "rounded bg-[#E8EEF7] px-1.5 py-0.5 text-xs font-bold text-[#1B3A6B]"}>{source}</span>
        {date && <span className="tabular-nums">{date}</span>}
      </div>
      <h2 className="text-lg font-bold text-[#1B3A6B] group-hover:underline group-hover:underline-offset-4">
        <Highlight text={question || result.title} tokens={tokens} />
        <svg className="ml-1.5 inline-block align-middle text-[#2A5298]" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 3 5 5-5 5" />
        </svg>
      </h2>
      {question && <p className="mt-1 font-medium text-[#35455B]"><Highlight text={result.title} tokens={tokens} /></p>}
      {extra && <p className="mt-1 text-sm leading-relaxed text-[#4A5568]"><Highlight text={compactUiText(extra, 80)} tokens={tokens} /></p>}
      <div className="mt-2">
        <SearchResultExcerpt result={result} tokens={tokens} />
      </div>
      {isActivity && result.href.includes("#minute-") && (
        <p className="mt-2 text-sm font-semibold text-[#2A5298]">質問・質疑の冒頭から読む →</p>
      )}
    </Link>
  );
  return (
    <article>
      {summary}
      {result.sourceType === "minutes" && <MatchedRecords href={result.href} />}
    </article>
  );
}

function MemberResult({ member, tokens, onNavigate }: { member: MemberHit; tokens: string[]; onNavigate: () => void }) {
  const { href, label } = memberDestination(member);
  const details = [...new Set([member.party, member.faction, ...member.committees].filter(Boolean))].join("　");
  return (
    <Link href={href} prefetch={false} onNavigate={onNavigate} className={resultStyle}>
      <p className="mb-1 text-sm text-[#4A5568]">{member.cityName}　{label}</p>
      <h2 className="flex flex-wrap items-baseline gap-x-3 text-lg font-bold text-[#1B3A6B] group-hover:underline">
        <span><Highlight text={member.name} tokens={tokens} /></span>
        {member.furigana && <span className="text-sm font-normal text-[#4A5568]">{member.furigana}</span>}
      </h2>
      {details && <p className="mt-2 text-base text-[#35455B]"><Highlight text={details} tokens={tokens} /></p>}
    </Link>
  );
}

type ResultPosition = { key: string; limit: number; index?: number; href?: string };

function previousPosition(): ResultPosition {
  const saved = typeof window !== "undefined" && window.history.state?.councilResults;
  if (typeof saved?.key === "string" && typeof saved.href === "string"
    && Number.isInteger(saved.limit) && saved.limit >= RESULT_PAGE_SIZE && saved.limit < 200 + RESULT_PAGE_SIZE
    && Number.isInteger(saved.index) && saved.index >= 0 && saved.index < saved.limit) {
    return saved;
  }
  return { key: "", limit: RESULT_PAGE_SIZE };
}

export default function SearchClient({ cities }: { cities: SearchCity[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const q = searchParams.get("q")?.trim() ?? "";
  const tab = normalizeSearchTab(searchParams.get("tab"));
  const cityFilter = searchParams.get("city")?.trim() || "all";
  const city = cities.find((item) => item.slug === cityFilter);
  const sourceFilter = tab === "sessions" ? normalizeSourceFilter(searchParams.get("source")) : "all";
  const factionFilter = tab === "members" ? searchParams.get("faction")?.trim() || "all" : "all";
  const yearFilter = tab === "sessions" ? searchParams.get("year")?.trim() || "all" : "all";
  const sessionSort = normalizeSessionSortParam(searchParams.get("sessionSort"));
  const memberSort = normalizeMemberSortParam(searchParams.get("memberSort"));
  const searchMode = normalizeSearchModeParam(searchParams.get("op"));
  const options: SearchOptions = {
    q, tab, city: cityFilter, cityName: city?.name ?? "", source: sourceFilter,
    year: yearFilter, faction: factionFilter, op: searchMode, sessionSort, memberSort,
  };
  const [result, setResult] = useState<{ key: string; data: SearchResponse | null; error: string } | null>(null);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const [page, setPage] = useState(previousPosition);
  const listRef = useRef<HTMLOListElement>(null);
  const resultsHeaderRef = useRef<HTMLDivElement | null>(null);

  function update(updates: Partial<SearchOptions>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) setSearchParam(params, key, value);
    normalizeSearchParams(params);
    const next = params.toString();
    if (next !== searchParams.toString()) {
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    normalizeSearchParams(params);
    const next = params.toString();
    if (next !== searchParams.toString()) {
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    }
  }, [pathname, router, searchParams]);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("gikai-search-recent") ?? "[]");
      if (Array.isArray(saved)) setRecentQueries(saved.filter((item) => typeof item === "string").slice(0, 6));
    } catch {}
  }, []);

  // 並べ替えは取得済みの結果だけを対象にし、索引を再取得しない。
  const key = JSON.stringify([q, tab, cityFilter, searchMode, sourceFilter, yearFilter, factionFilter]);
  const data = result?.key === key ? result.data : null;
  const error = result?.key === key ? result.error : "";
  const pending = Boolean(q) && !data && !error;
  const joinedQuery = error === SEARCH_QUERY_LIMIT_MESSAGE ? joinedQuerySuggestion(q) : null;

  useEffect(() => {
    if (!q) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const caches = createClientTransientSearchCaches();
      try {
        const response = await requestResults(
          { q, tab, cityFilter, searchMode, sourceFilter, yearFilter, factionFilter },
          controller.signal,
          caches
        );
        if (controller.signal.aborted) return;
        setResult({ key, data: response, error: "" });
        setRecentQueries((prev) => {
          const next = [q, ...prev.filter((item) => normalizeForSearch(item) !== normalizeForSearch(q))].slice(0, 6);
          try {
            window.localStorage.setItem("gikai-search-recent", JSON.stringify(next));
          } catch {}
          return next;
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setResult({ key, data: null, error: err instanceof Error ? err.message : "検索に失敗しました" });
      } finally {
        clearClientTransientSearchCaches(caches);
      }
    }, 100);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, q, tab, cityFilter, searchMode, sourceFilter, yearFilter, factionFilter]);

  const tokens = tokenize(q);
  const sessions = [...(data?.sessionResults ?? [])];
  const members = [...(data?.memberResults ?? [])];
  if (sessionSort === "newest") {
    sessions.sort((a, b) => (b.date || b.year || "").localeCompare(a.date || a.year || ""));
  }
  if (memberSort !== "relevance") {
    members.sort((a, b) =>
      (memberSort === "city" && a.cityName.localeCompare(b.cityName, "ja")) || a.name.localeCompare(b.name, "ja")
    );
  }
  const exactMatches = members.filter((m) => compactForSearch(m.name) === compactForSearch(q));
  const exactMember = exactMatches.length === 1 ? exactMatches[0] : null;
  const topic = searchTopicLink(options, cities);
  const recordsTab = tab === "sessions";
  const unit = recordsTab ? "件" : "名";
  const available = recordsTab ? sessions.length : members.length;
  const total = (recordsTab ? data?.sessionTotal : data?.memberTotal) ?? available;
  const related = recordsTab ? data?.sessionRescued : data?.memberRescued;
  const pageKey = key + sessionSort + memberSort;
  const limit = page.key === pageKey ? page.limit : RESULT_PAGE_SIZE;
  const visible = Math.min(available, limit);
  // ページを戻ったとき、再取得で順位が変わった別の記録には移動しない。
  function rememberPosition(index: number) {
    const href = listRef.current?.children[index]?.querySelector("a")?.getAttribute("href");
    if (!href) return;
    try {
      const councilResults = { key: pageKey, limit, index, href };
      window.history.replaceState({ ...window.history.state, councilResults }, "");
    } catch {
      // 履歴に書き込めない環境でも原文への移動は妨げない。
    }
  }

  useEffect(() => {
    if (!data || page.key !== pageKey || page.index === undefined) return;
    const target = listRef.current?.children[page.index]?.querySelector("a");
    if (target && target.getAttribute("href") === page.href) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
    }
  }, [data, page, pageKey]);

  const suggestions = q ? data?.searchSuggestions ?? [] : SEARCH_SUGGESTIONS;
  const canShowHelp = !q || (data && !available);
  const scope = recordsTab && data?.sessionTotal === 0 ? suggestCityScope(q, cities) : null;
  const split = recordsTab && data?.sessionTotal === 0 ? splitKanjiSuggestion(scope?.q ?? q) : null;
  const splitCity = scope?.city ?? city;
  const tabStyle = "inline-flex min-h-11 items-center gap-1.5 border-b-[3px] px-1 text-sm font-bold whitespace-nowrap sm:px-3 sm:text-base";
  const active = " border-[#F7C948] text-[#1B3A6B]";
  const inactive = " border-transparent text-[#4A5568] hover:border-[#CBD5E0]";

  return (
    <div className="min-w-0 scroll-mt-4 [overflow-wrap:anywhere]" ref={resultsHeaderRef}>
      <SearchControls options={options} cities={cities} response={data} update={update} />

      {q && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2 border-b border-[#CBD5E0]">
          <div className="flex gap-3" aria-label="検索結果の種類">
            <button type="button" className={tabStyle + (recordsTab ? active : inactive)}
              aria-pressed={recordsTab} onClick={() => update({ tab: "sessions" })}>
              議会記録
              {data && <span className="tabular-nums">{data.sessionTotal.toLocaleString()}件</span>}
            </button>
            <button type="button" className={tabStyle + (recordsTab ? inactive : active)}
              aria-pressed={!recordsTab} onClick={() => update({ tab: "members" })}>
              議員
              {data && <span className="tabular-nums">{data.memberTotal.toLocaleString()}名</span>}
            </button>
          </div>
          <select
            id="search-sort"
            aria-label="並び順"
            value={recordsTab ? sessionSort : memberSort}
            onChange={(event) => update(recordsTab
              ? { sessionSort: event.target.value as SessionSort }
              : { memberSort: event.target.value as MemberSort })}
            className="min-h-11 bg-transparent text-sm text-[#4A5568]"
          >
            <option value="relevance">関連度順</option>
            {recordsTab ? <option value="newest">新しい順</option> : (
              <>
                <option value="name">名前順</option>
                <option value="city">自治体順</option>
              </>
            )}
          </select>
        </div>
      )}

      <RelatedSearchLinks options={options} cities={cities} />
      {recordsTab && city?.hasMinutes && (sourceFilter === "all" || sourceFilter === "minutes")
        && speakerSource(getMunicipality(city.slug)) && (
        <Link href={`/${city.slug}/minutes/speakers`} prefetch={false}
          className="mb-2 inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4">
          {city.council}の発言者名・役職から探す
        </Link>
      )}
      {topic && (
        <Link href={topic.href} prefetch={false}
          className="mb-3 flex min-h-11 items-center justify-between gap-2 rounded-lg bg-[#E8EEF7] px-4 py-3 font-bold text-[#1B3A6B] hover:underline">
          <span>
            {topic.council}の「{topic.term}」の発言を読む
            <span className="whitespace-nowrap tabular-nums">（{topic.count.toLocaleString("ja-JP")}件）</span>
          </span>
          <span aria-hidden="true">→</span>
        </Link>
      )}
      <div role="status" className="text-sm text-[#4A5568]">
        {pending && <p className="py-3">「{q}」を検索しています…</p>}
        {data && (
          <p className={total > available ? "mb-3 tabular-nums" : "sr-only"}>
            {total > available
              ? `関連度上位${available.toLocaleString()}${unit}のうち${visible.toLocaleString()}${unit}を表示`
              : `${recordsTab ? "議会記録" : "議員"} ${total.toLocaleString()}${unit}`}
          </p>
        )}
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-[#F1DCAB] bg-[#FFF7E6] p-4 text-[#78451F]">
          <p>{joinedQuery ? "空白で区切る場合は、各キーワードを2文字以上にしてください。" : error}</p>
          {joinedQuery && (
            <button type="button" className="min-h-11 text-left font-bold text-[#1B3A6B] underline underline-offset-4"
              onClick={() => update({ q: joinedQuery })}>
              空白を除いて「{joinedQuery}」で検索
            </button>
          )}
        </div>
      )}
      {data && related && (
        <p className="mb-3 text-sm text-[#4A5568]">一致する結果がないため、関連語まで広げました。</p>
      )}
      {recordsTab && exactMember && (
        <Link className="mb-3 block rounded-lg border border-[#CBD5E0] bg-white px-4 py-3 font-bold text-[#1B3A6B] hover:underline"
          prefetch={false} href={memberDestination(exactMember).href}>
          {exactMember.name}（{exactMember.cityName}）の{memberDestination(exactMember).label}を見る
        </Link>
      )}

      {data && available > 0 && (
        <>
          {recordsTab && sessions.some((hit) => hit.sourceType === "minutes") && (
            <p className="mb-3 text-sm leading-relaxed text-[#4A5568]">
              議事録は日程・議題・質問ごとに検索します。
              {tokens.length > 1 ? "検索語が別々の発言に含まれる場合があります。" : "件数は発言回数を示すものではありません。"}
            </p>
          )}
          <ol ref={listRef} className="divide-y divide-[#D8DEE8] overflow-hidden rounded-xl border border-[#D8DEE8] bg-white">
            {recordsTab
              ? sessions.slice(0, limit).map((record, index) => (
                <li key={record.id}><RecordResult result={record} tokens={tokens} onNavigate={() => rememberPosition(index)} /></li>
              ))
              : members.slice(0, limit).map((member, index) => (
                <li key={`${member.city}-${member.name}-${index}`}><MemberResult member={member} tokens={tokens} onNavigate={() => rememberPosition(index)} /></li>
              ))}
          </ol>
          <div className="mt-4">
            <ResultPager
              remaining={available - visible}
              unit={unit}
              onMore={() => setPage({ key: pageKey, limit: limit + RESULT_PAGE_SIZE })}
              onBack={() => resultsHeaderRef.current?.scrollIntoView({ block: "start" })}
            />
          </div>
        </>
      )}

      {canShowHelp && (
        <section className="mt-3 space-y-4 rounded-xl border border-[#D8DEE8] bg-white p-4 sm:p-6">
          {q && (
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-[#1B3A6B]">該当する{recordsTab ? "議会記録" : "議員"}が見つかりませんでした</h2>
              {split && (
                <div className="rounded-lg bg-[#E8EEF7] px-3 py-2">
                  <button type="button" className="min-h-11 text-left font-bold text-[#1B3A6B] underline underline-offset-4"
                    onClick={() => update({
                      q: split.join(" "), op: "and",
                      ...(splitCity && { city: splitCity.slug, cityName: splitCity.name }),
                    })}>
                    {splitCity?.council ?? "全道の議会"}で「{split[0]}」と「{split[1]}」の両方を含む記録を探す
                  </button>
                  <p className="text-sm leading-relaxed text-[#35455B]">語を分けると、別々の発言や話題も検索に含まれます。</p>
                </div>
              )}
              {recordsTab && data && members.length > 0 && !exactMember && (
                <button type="button" onClick={() => update({ tab: "members" })}
                  className="inline-flex min-h-11 items-center font-semibold text-[#2A5298] underline underline-offset-4">
                  一致した議員を見る（{data.memberTotal.toLocaleString()}名） →
                </button>
              )}
              {recordsTab && city && !city.hasMinutes ? (
                <p>{city.council}の公式議事録は当サイトに未収録です。<Link prefetch={false} href={`/${city.slug}#members`} className="text-[#2A5298] underline">議員名簿を見る</Link></p>
              ) : <p>キーワードを短くするか、検索条件を変えてお試しください。</p>}
              {city && <button type="button" onClick={() => update({ city: "all", cityName: "", faction: "all" })} className="min-h-11 font-bold text-[#2A5298] underline">全道の議会で探す</button>}
            </div>
          )}
          {!q && recentQueries.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-[#1B3A6B]">最近の検索</h2>
                <button type="button" className="min-h-11 text-sm text-[#2A5298] underline underline-offset-4"
                  onClick={() => {
                    setRecentQueries([]);
                    try { window.localStorage.removeItem("gikai-search-recent"); } catch {}
                  }}>最近の検索をクリア</button>
              </div>
              <div className="flex flex-wrap gap-x-5">
                {recentQueries.map((word) => <button type="button" className="min-h-11 text-[#2A5298] hover:underline" key={word} onClick={() => update({ q: word })}>{word}</button>)}
              </div>
            </div>
          )}
          {suggestions.length > 0 && (
            <div>
              <h2 className="font-bold text-[#1B3A6B]">{q ? "関連するキーワード" : "検索例"}</h2>
              <div className="flex flex-wrap gap-x-5">
                {suggestions.map((word) => <button type="button" className="min-h-11 text-[#2A5298] hover:underline" key={word} onClick={() => update({ q: word })}>{word}</button>)}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-x-5 border-t border-[#D8DEE8] pt-2 text-sm">
            <Link prefetch={false} href="/topics" className="inline-flex min-h-11 items-center text-[#2A5298] underline">テーマから探す</Link>
            <Link prefetch={false} href="/sources" className="inline-flex min-h-11 items-center text-[#2A5298] underline">予算書・出典を見る</Link>
          </div>
        </section>
      )}
      {data && available > 0 && (
        <details className="mt-5 text-sm text-[#4A5568]">
          <summary className="min-h-11 cursor-pointer font-bold text-[#1B3A6B]">検索範囲と件数の見方</summary>
          <p>議会記録は、収録した議事録の議題・質問、速報や議決結果などの検索結果を数えます。同じ会議から複数件が表示されることがあります。議員の発言回数は表していません。</p>
          <p className="mt-2">関連度上位200件までを取得し、並べ替えはその範囲で行います。会議録速報は正式な議事録が公開される前の暫定記録です。</p>
          {data.exactExpandedTerms.length > 0 && <p className="mt-2">同義語　{data.exactExpandedTerms.join("、")}</p>}
          {related && data.relatedExpandedTerms.length > 0 && <p className="mt-2">関連語　{data.relatedExpandedTerms.join("、")}</p>}
          <Link prefetch={false} href="/sources" className="mt-2 inline-flex min-h-11 items-center text-[#2A5298] underline">予算書・出典を見る</Link>
        </details>
      )}
    </div>
  );
}
