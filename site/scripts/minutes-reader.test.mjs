import test from "node:test";
import { appendSearchQueryToHref, joinedQuerySuggestion, validateSearchQueryLimits } from "../src/lib/searchQueryLimits.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findMinutes, hasFollowingReply, locateMinute, minuteAnchor, readingRange, searchTerms } from "../src/components/MinutesNavigation.ts";
import { buildMinutesCitation, getMinutesCatalogSource, getMinutesSource, getMinutesStatusSource } from "../src/lib/minutesSource.ts";
import { latestKnownMeetingDate, minutesDateLabel } from "../src/lib/minutesIndexPresentation.ts";

function read(city, id) {
  return JSON.parse(readFileSync(new URL(`../data/${city}/minutes/${id}.json`, import.meta.url), "utf8"));
}

test("千歳571の照合で、検索語が不一致でも引用した質問と続く答弁を原順で表示する", () => {
  const { schedules } = read("chitose", 571);
  const matches = findMinutes(schedules, searchTerms("千歳市 除雪"));
  assert.equal(matches.some(x => x.id === "minute-4-99"), false);
  const { day, position, missing } = locateMinute(schedules, "#minute-4-99", matches);
  assert.equal(missing, false);
  const schedule = schedules[day];
  assert.equal(schedule.schedule_id, 4);
  const { start, end } = readingRange(position, schedule.minutes.length);
  const context = schedule.minutes.slice(start, end);
  assert.deepEqual(context.slice(0, 5).map(m => m.minute_id), [97, 98, 99, 100, 101]);
  const question = schedule.minutes[position];
  const answer = schedule.minutes[position + 1];
  assert.equal(question.title, "小川委員");
  assert.equal(answer.title, "小尾建設部長");
  assert.equal(hasFollowingReply(question, answer), true);
  assert.equal(hasFollowingReply(question, schedule.minutes[position - 1]), false);
  assert.equal(hasFollowingReply(answer, question), false);
  const reply = locateMinute(schedules, "#minute-4-100", matches);
  assert.equal(reply.position, position + 1);
  assert.equal(minuteAnchor(schedule, answer), "minute-4-100");
});

test("引用は本文の切り出しや検索条件ではなく、原文と当該資料の出典を保持する", () => {
  const session = read("chitose", 571);
  const schedule = session.schedules.find(s => s.schedule_id === 4);
  const item = schedule.minutes.find(m => m.minute_id === 100);
  const permalink = `https://example.org/chitose/minutes/571#${minuteAnchor(schedule, item)}`;
  const catalog = { scope: "catalog", label: "公式会議録の一覧・検索", url: "https://example.org/catalog" };
  const source = getMinutesSource({ item, schedule, session, fallback: catalog });
  const block = buildMinutesCitation({ cityName: "千歳市", councilName: session.name, scheduleName: schedule.name, item, permalink, source });
  assert.ok(block.includes(item.text));
  assert.ok(block.includes("公式会議録の一覧・検索: https://example.org/catalog"));
  assert.ok(block.endsWith("#minute-4-100"));
  const specific = getMinutesSource({ item: { ...item, source_url: "https://example.org/4.pdf" }, fallback: catalog });
  assert.equal(specific.scope, "document");
  assert.equal(specific.url, "https://example.org/4.pdf");
});

test("欠番と未収録の日程を別の記録に置き換えず、原IDで名簿・議題も開く", () => {
  const { schedules } = read("tomakomai", 298);
  const matches = findMinutes(schedules, searchTerms("ただいま"));
  const id = schedules[0].schedule_id;
  for (const hash of [`#minute-${id}-2`, "#minute-88888-1", "#minute-1-3-invalid"]) {
    const location = locateMinute(schedules, hash, matches);
    assert.equal(location.missing, true);
    assert.equal(location.position, -1);
  }
  assert.equal(locateMinute(schedules, `#minute-${id}-3`, matches).position, 1);
  const sample = read("eniwa", 265).schedules;
  for (const minute of sample[0].minutes) {
    const hash = `#${minuteAnchor(sample[0], minute)}`;
    const entry = locateMinute(sample, hash, []);
    assert.equal(sample[entry.day].minutes[entry.position], minute);
  }
});

test("本文検索で該当箇所を選び、明示した日程を優先する", () => {
  const schedules = [
    { schedule_id: 10, minutes: [{ minute_id: 25, title: "資料", text: "あいさつ" }] },
    { schedule_id: 90, minutes: [{ minute_id: 13, title: "行政運営", text: "ＡＩを活用" }] },
  ];
  const matches = findMinutes(schedules, searchTerms("AI　行政運営"));
  assert.deepEqual(matches, [{ id: "minute-90-13", day: 1, position: 0 }]);
  assert.deepEqual(locateMinute(schedules, "", matches), { day: 1, position: 0, missing: false });
  assert.deepEqual(locateMinute(schedules, "#schedule-10", matches), { day: 0, position: -1, missing: false });
  assert.deepEqual(locateMinute([], "", []), { day: 0, position: -1, missing: false });
  assert.equal(minutesDateLabel({ start_date: "2026-03-01", end_date: "2026-03-31", date_precision: "month" }), "2026年3月");
  assert.equal(minutesDateLabel({}), "開催日未確認");
});

test("公開台帳の全原記録を日程・原IDへ戻し、直前と直後も同じ表示範囲に収める", (t) => {
  const json = name => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));
  const capabilities = json("_city-capabilities.json").cities;
  let councils = 0;
  let sessions = 0;
  let records = 0;
  for (const city of json("municipalities.json")) {
    if (!city.active || city.minutes_access === "restricted" || !capabilities[city.slug]?.capabilities.minutes) continue;
    councils++;
    const folder = `${city.slug}/minutes/`;
    for (const entry of json(`${folder}index.json`)) {
      const { schedules } = json(folder + entry.file);
      sessions++;
      for (const [day, schedule] of schedules.entries()) {
        for (const [i, item] of schedule.minutes.entries()) {
          const hash = `#${minuteAnchor(schedule, item)}`;
          const target = locateMinute(schedules, hash, []);
          const { start, end } = readingRange(target.position, schedule.minutes.length);
          if (target.missing || day !== target.day || i !== target.position
            || start > Math.max(i - 1, 0) || end < Math.min(i + 2, schedule.minutes.length)) {
            assert.fail(`引用位置または前後の表示不一致 ${folder}${entry.file}${hash}`);
          }
          records++;
        }
      }
    }
  }
  assert.ok(records > 0);
  t.diagnostic(`${councils}議会 ${sessions}会議 ${records}記録。掲載制限中の議会を除外。`);
});

test("開催日単位の検索は同じ会議の別日の一致を優先しない", () => {
  const { schedules } = read("chitose", 578);
  const href = appendSearchQueryToHref("/chitose/minutes/578", "除雪", { scheduleId: 5 });
  const { searchParams, hash } = new URL(href, "https://example.org");
  const matches = findMinutes(schedules, searchTerms(searchParams.get("q")));
  assert.equal(matches[0].id, "minute-2-30");
  const { day, position } = locateMinute(schedules, hash, matches, searchParams.get("schedule"));
  assert.equal(minuteAnchor(schedules[day], schedules[day].minutes[position]), "minute-5-17");
  assert.deepEqual(locateMinute(schedules, "", matches, "3"), { day: 1, position: -1, missing: false });
  assert.equal(locateMinute(schedules, "", matches, "999999").missing, true);
  assert.equal(locateMinute(schedules, "#minute-2-30", matches, "5").day, 0);
  assert.equal(locateMinute(schedules, "#schedule-6", matches, "5").day, 4);
});

test("OR検索を本文に引き継ぎ、ANDと区別し、引用の原IDを保持する", () => {
  const { schedules } = read("chitose", 580);
  const url = new URL(appendSearchQueryToHref("/chitose/minutes/580", "除雪 防災", {
    op: "or", scheduleId: 5,
  }), "https://example.org");
  const terms = searchTerms(url.searchParams.get("q"));
  assert.equal(findMinutes(schedules, terms).length, 0);
  assert.equal(url.searchParams.get("op"), "or");
  const matches = findMinutes(schedules, terms, url.searchParams.get("op"));
  assert.ok(matches.length > 0);
  const entry = locateMinute(schedules, "", matches, url.searchParams.get("schedule"));
  assert.equal(schedules[entry.day].schedule_id, 5);
  assert.ok(entry.position >= 0);
  const href = appendSearchQueryToHref("/chitose/minutes/571#minute-4-99", "除雪 防災", {op:"or", scheduleId: 5});
  assert.ok(href.endsWith("&op=or#minute-4-99"));
  assert.ok(!href.includes("schedule="));
});

test("議員名に空白があり1文字の語で止まる場合は、入力を変えず再検索の候補を示す", () => {
  assert.equal(joinedQuerySuggestion("工藤　篤"), "工藤篤");
  assert.equal(joinedQuerySuggestion("除雪 防災"), null);
  assert.equal(joinedQuerySuggestion("市"), null);
  assert.equal(joinedQuerySuggestion("市 ".repeat(9)), null);
  const cities = JSON.parse(readFileSync(new URL("../data/municipalities.json", import.meta.url), "utf8"));
  for (const city of cities.filter(c => c.active)) {
    const file = new URL(`../data/${city.slug}/members.json`, import.meta.url);
    for (const { name } of JSON.parse(readFileSync(file, "utf8"))) {
      const input = name.trim();
      assert.ok(validateSearchQueryLimits(joinedQuerySuggestion(input) ?? input).ok, city.slug + " " + name);
    }
  }
});

test("直近の開催日は一覧の順序・検索データの生成日によらず、明示された精度を保つ", () => {
  assert.equal(latestKnownMeetingDate([]), null);
  assert.equal(latestKnownMeetingDate([{ year: "2027" }, { end_date: "2026-02-31" }]), null);
  const entries = [{ start_date: "2026-03-02", end_date: "2026-03-26" }, { start_date: "2026-06-01", end_date: "2026-06-16" }];
  assert.equal(latestKnownMeetingDate(entries), "2026年6月16日");
  assert.equal(latestKnownMeetingDate([...entries, {end_date:"2026-09-30",date_precision:"month"}]), "2026年9月");
});

test("日高町の出典は北海道日高町が案内する会議録検索へつながる", () => {
  const catalog = JSON.parse(readFileSync(new URL("../data/municipalities.json", import.meta.url), "utf8"));
  const row = catalog.find(entry => entry.slug === "hidaka");
  assert.equal(getMinutesCatalogSource(row).url, "https://ssp.kaigiroku.net/tenant/hidakahokkaido/pg/index.html");
});

test("会議録の公開を確認できない町は同名の別議会へ誘導せず、公式の閲覧・配信案内を原典と区別する", () => {
  const catalogs = ["../../data/", "../data/"].map(prefix =>
    JSON.parse(readFileSync(new URL(prefix + "municipalities.json", import.meta.url), "utf8")));
  const towns = {
    kamikawa: "www.town.hokkaido-kamikawa.lg.jp",
    ikeda: "www.town.hokkaido-ikeda.lg.jp",
    nakagawa: "www.town.nakagawa.hokkaido.jp",
  };
  for (const [slug, host] of Object.entries(towns)) {
    const [source, row] = catalogs.map(entries => entries.find(entry => entry.slug === slug));
    assert.deepEqual(row, source);
    assert.equal(row.minutes_status, "unavailable");
    assert.equal(row.tenant_id, undefined);
    assert.notEqual(row.system, "dnp");
    assert.equal(getMinutesCatalogSource(row), null);
    assert.equal(getMinutesCatalogSource({ ...row, system: "dnp", tenant_id: 1 }), null);
    const status = getMinutesStatusSource(row);
    assert.equal(status.label, "議会の公式案内");
    assert.equal(new URL(status.url).origin, "https://" + host);
    assert.equal(getMinutesStatusSource({ ...row, minutes_status: "available" }), null);
    assert.equal(getMinutesStatusSource({ ...row, minutes_status_url: "javascript:void(0)" }), null);
  }
});
