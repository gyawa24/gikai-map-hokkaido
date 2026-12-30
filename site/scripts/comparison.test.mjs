import test from "node:test";
import assert from "node:assert/strict";
import { summarizeComparison } from "../src/lib/comparison.mjs";

const rows = [
  {id:2,date:"2026-11-15",kind:"質問"},
  {id:2,date:"2026-11-15",kind:"答弁"},
  {id:2,date:"2026-11-15",kind:"答弁"},
  {id:1,date:"2025-12-02",kind:"発言"},
];
test("開催年単位で件数と日数を分け、最新日の最初の答弁を優先し発言を答弁に変えない", () => {
  const periods = summarizeComparison(rows,{count:4,meetings:2});
  assert.deepEqual(periods.map(p => [p.year,p.count,p.days,p.example]),[
    ["all",4,2,rows[1]],["2026",3,1,rows[1]],["2025",1,1,rows[3]],
  ]);
  assert.equal(periods[0].first,"2025-12-02");
  assert.equal(periods[0].last,"2026-11-15");
});
test("順序・日付・発言件数・会議数の不一致を公開しない", () => {
  const expected = {count:4,meetings:2};
  assert.throws(() => summarizeComparison(rows.toReversed(),expected));
  assert.throws(() => summarizeComparison(rows.with(3,{...rows[3],date:"2025-02-29"}),expected));
  assert.throws(() => summarizeComparison(rows.slice(1),expected));
  assert.throws(() => summarizeComparison(rows,{...expected,meetings:1}));
});
