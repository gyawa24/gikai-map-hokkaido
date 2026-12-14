import assert from "node:assert/strict";
import test from "node:test";
import { searchTopicCounts, searchTopicLink } from "../../site/src/lib/searchTopic.mjs";

import {
  appendSearchQueryToHref,
  MAX_SEARCH_ASSET_REQUESTS_PER_QUERY,
  MAX_SEARCH_QUERY_INPUT_LENGTH,
  runtimeAgendaResultId,
  splitKanjiSuggestion,
  suggestCityScope,
  submittedSearch,
  validateSearchAssetRequestPlan,
  validateSearchPostingPlan,
  validateSearchQueryLimits,
} from "../../site/src/lib/searchQueryLimits.mjs";

const cities = [
  { slug: "chitose", name: "千歳市", council: "千歳市議会" },
  { slug: "eniwa", name: "恵庭市", council: "恵庭市議会" },
];

test("公開された語句の件数を議会ごとに区別し、表記ゆれは同じ発言一覧に案内する", () => {
  const available = [
    { ...cities[0], ...searchTopicCounts([{ key: "multiculturalism", count: 16 }, { key: "childrens-cafeteria", count: 44 }]) },
    { ...cities[1], ...searchTopicCounts([{ key: "childrens-cafeteria", count: 8 }]) },
  ];
  const options = { q: "子ども食堂", city: "chitose", tab: "sessions", source: "all", year: "all", op: "and" };
  const expected = {
    href: "/chitose/minutes/topics/childrens-cafeteria", council: "千歳市議会", term: "子ども食堂", count: 44,
  };
  for (const query of [
    {}, { q: "こども食堂", source: "minutes" }, { q: "子供食堂" },
    { q: "千歳市　子ども食堂", city: "all" }, { q: "子ども食堂 千歳市議会", city: "all" },
  ]) assert.deepEqual(searchTopicLink({ ...options, ...query }, available), expected);
  assert.equal(searchTopicLink({ ...options, city: "eniwa" }, available).count, 8);
  assert.equal(searchTopicLink({ ...options, q: "多文化共生" }, available).count, 16);
  assert.deepEqual(searchTopicCounts([]), {});
  assert.equal(searchTopicLink(options, cities), null);
  for (const query of [
    { tab: "members" }, { source: "decision" }, { source: "session" }, { year: "2026" }, { op: "or" },
    { city: "all" }, { city: "unknown" }, { q: "多文化共生", city: "eniwa" },
    { q: "食堂" }, { q: "子ども食堂の運営" }, { q: "子ども食堂 助成" }, { q: "千歳市 子ども食堂 助成" },
    { q: "千歳 子ども食堂" }, { q: "恵庭市 子ども食堂" }, { q: "恵庭市 千歳市 子ども食堂" },
  ]) assert.equal(searchTopicLink({ ...options, ...query }, available), null, JSON.stringify(query));
});

test("自治体名と検索語は順序・全角空白・議会名・略称によらず一意な議会だけ候補にする", () => {
  for (const input of ["千歳市　分科調整", "分科調整 千歳市議会", "千歳 分科調整"]) {
    const scope = suggestCityScope(input, cities);
    assert.deepEqual(scope, { city: cities[0], q: "分科調整" });
    assert.deepEqual(splitKanjiSuggestion(scope.q), ["分科", "調整"]);
  }
  assert.deepEqual(suggestCityScope("恵庭市 除雪 防災", cities), { city: cities[1], q: "除雪 防災" });
  assert.deepEqual(suggestCityScope("恵庭市議会", cities), { city: cities[1], q: "" });
  assert.equal(suggestCityScope("千歳市 恵庭市", cities), null);
  assert.equal(suggestCityScope("新千歳空港", cities), null);
  assert.equal(suggestCityScope("千歳 除雪", [...cities, { name: "千歳町", council: "千歳町議会" }]), null);
});

test("4字の漢字1語だけを任意の再検索用に分け、元の検索・引用URLを保持する", () => {
  for (const word of ["", "文化", "分科会", "分科 調整", "多文化共生", "高齢者の", "防災防災"]) {
    assert.equal(splitKanjiSuggestion(word), null);
  }
  assert.deepEqual(splitKanjiSuggestion("子育支援"), ["子育", "支援"]);
  assert.deepEqual(splitKanjiSuggestion("𠮷田議員"), ["𠮷田", "議員"]);
  const q = "千歳市 分科調整";
  const href = appendSearchQueryToHref("/chitose/minutes/522#minute-4-14", q, { op: "or", scheduleId: 6 });
  assert.equal(href, `/chitose/minutes/522?q=${encodeURIComponent(q)}&op=or#minute-4-14`);
});

test("通常の全文検索語は共通query上限内に収まる", () => {
  assert.equal(MAX_SEARCH_ASSET_REQUESTS_PER_QUERY, 96);
  assert.equal(validateSearchQueryLimits("千歳市民の入院を受け入れた").ok, true);
  assert.equal(validateSearchQueryLimits("福祉 一般質問").ok, true);
});

test("1文字検索はruntime全shardを取得する前に拒否する", () => {
  assert.equal(validateSearchQueryLimits("市").ok, false);
  assert.equal(validateSearchQueryLimits("市 町").ok, false);
  assert.equal(validateSearchQueryLimits("A I").ok, false);
  assert.equal(validateSearchQueryLimits("議 会").ok, false);
  assert.equal(validateSearchQueryLimits("議会").ok, true);
});

test("数百文字pasteはposting取得を始める前に拒否する", () => {
  const query = "道路整備".repeat(100);
  let postingFetchCount = 0;

  if (validateSearchQueryLimits(query).ok) postingFetchCount += 1;

  assert.equal(postingFetchCount, 0);
  assert.equal(validateSearchQueryLimits(query).ok, false);
  assert.ok(query.length > MAX_SEARCH_QUERY_INPUT_LENGTH);
});

test("token数・展開term数・posting bucket数にも独立上限を設ける", () => {
  assert.equal(
    validateSearchQueryLimits("一 二 三 四 五 六 七 八 九").ok,
    false
  );
  assert.equal(
    validateSearchPostingPlan(
      Array.from({ length: 65 }, (_, index) => `term-${index}`),
      ["000.json.gz"]
    ).ok,
    false
  );
  assert.equal(
    validateSearchPostingPlan(
      ["道路整"],
      Array.from({ length: 33 }, (_, index) => `${index.toString(16).padStart(3, "0")}.json.gz`)
    ).ok,
    false
  );
});

test("検索assetはmanifest・posting・文書・Range合計96 requestでfail-closedにする", () => {
  const existing = new Set(Array.from({ length: 32 }, (_, index) => `posting:${index}`));
  assert.deepEqual(
    validateSearchAssetRequestPlan(
      existing,
      Array.from({ length: 64 }, (_, index) => `range:${index}`)
    ),
    { ok: true, requestCount: 96 }
  );
  assert.deepEqual(
    validateSearchAssetRequestPlan(existing, ["posting:0", ...Array.from(
      { length: 65 },
      (_, index) => `range:${index}`
    )]),
    { ok: false, requestCount: 97 }
  );
});

test("minutes全文検索結果はhashを保ったまま原文q導線を付ける", () => {
  assert.equal(
    appendSearchQueryToHref("/chitose/minutes/490#seg-2", "入院受入れ"),
    "/chitose/minutes/490?q=%E5%85%A5%E9%99%A2%E5%8F%97%E5%85%A5%E3%82%8C#seg-2"
  );
});

test("runtime client/APIも同一schedule内agenda_indexで結果IDを分離する", () => {
  const base = { city: "chitose", council_id: 490, schedule_index: 0 };
  assert.notEqual(
    runtimeAgendaResultId({ ...base, agenda_index: 0 }),
    runtimeAgendaResultId({ ...base, agenda_index: 1 })
  );
});

test("先頭の議会名を絞り込みに使い、地名の省略・複数市・OR・明示条件は保つ", () => {
  const q = "千歳市 多文化共生";
  assert.deepEqual(submittedSearch(q, cities), {city:cities[0].slug,cityName:"千歳市",q:"多文化共生"});
  for (const value of ["千歳 多文化共生", "多文化共生 千歳市", "千歳市 千歳市 防災", "千歳市"]) {
    assert.deepEqual(submittedSearch(value, cities), {q:value});
  }
  assert.deepEqual(submittedSearch(q, cities, "other"), {q});
  assert.deepEqual(submittedSearch(q, cities, "all", "or"), {q});
});
