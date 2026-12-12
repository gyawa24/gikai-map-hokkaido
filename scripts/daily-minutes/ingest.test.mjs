import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { ingest } from "./ingest.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const year = new Date(Date.now() + 9 * 3600000).getUTCFullYear() - 1;
const city = { slug: "sample", system: "dnp", tenant_id: 123, active: true };
const previous = {
  council_id: 1, year: String(year - 1), name: "第１回定例会", file: "1.json",
  body_source: { format: "council-record.v2", publication_path: "publications/minutes/1.json" },
};
const body = {
  council_id: 2, year: String(year), japanese_year: "令和" + (year - 2018) + "年",
  name: "第２回定例会", type_label: "全会議 > 本会議 > 定例会",
  schedules: [{
    schedule_id: 3, name: "03月02日－01号", page_no: 1,
    minutes: [{ minute_id: 7, title: "議員", minute_type: "◆質問", text: "議事録　原文" }],
  }],
};
const read = path => JSON.parse(readFileSync(path, "utf8"));
function put(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
}

function setup(t, cities = [city]) {
  const tmp = mkdtempSync(join(import.meta.dirname, "fixture-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, "repo");
  const input = join(tmp, "incoming");
  const data = [join(root, "data"), join(root, "site/data")];
  const dirs = data.map(dir => join(dir, "sample/minutes"));
  const report = { checkedAt: new Date().toISOString(), rows: [] };
  const save = () => put(join(input, "report.json"), report);
  const caps = { cities: {} };
  for (const dir of data) put(join(dir, "municipalities.json"), cities);
  for (const { slug, tenant_id } of cities) {
    caps.cities[slug] = { slug, capabilities: { minutes: true }, paths: { minutes: "minutes/index.json" } };
    for (const dir of data) {
      put(join(dir, slug, "minutes/index.json"), [previous]);
      put(join(dir, slug, "minutes/1.json"), { original: true });
    }
    const hash = sha(tenant_id + ":" + JSON.stringify(body));
    put(join(input, slug, "2.json"), body);
    put(join(input, slug, ".2.sha256"), hash);
    report.rows.push({
      slug, tenant_id, kind: "dnp", status: "checked", ids: [2], stored: [2],
      hashes: { 2: hash }, index_sha256: sha(JSON.stringify([previous])),
    });
  }
  put(join(data[1], "_city-capabilities.json"), caps);
  save();
  return { root, input, data, dirs, row: report.rows[0], save };
}

function unchanged(dirs) {
  for (const dir of dirs) {
    assert.deepEqual(read(join(dir, "index.json")), [previous]);
    assert.deepEqual(read(join(dir, "1.json")), { original: true });
    assert.equal(existsSync(join(dir, "2.json")), false);
  }
}

test("公式本文を両方に同じバイト列で追加し、既存のv2出典を保持する", t => {
  const env = setup(t);
  const result = ingest(env);
  assert.deepEqual(result.added, [{ slug: "sample", id: 2, records: 1 }]);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(read(join(env.input, "changes.json")).added, result.added);
  for (const dir of env.dirs) {
    const rows = read(join(dir, "index.json"));
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.find(row => row.council_id === 1), previous);
    assert.equal(rows.find(row => row.council_id === 2).sort_date, year + "-03-02");
    assert.deepEqual(readFileSync(join(dir, "2.json")), readFileSync(join(env.input, "sample/2.json")));
    assert.deepEqual(read(join(dir, "1.json")), { original: true });
  }
});

test("取得に失敗した議会を保留し、他の議会の追加は進める", t => {
  const env = setup(t, [city, { ...city, slug: "other", tenant_id: 124 }]);
  Object.assign(env.row, { status: "failed", ids: [], stored: [], hashes: {}, detail: "取得失敗" });
  rmSync(join(env.input, "sample"), { recursive: true });
  env.save();
  const result = ingest(env);
  assert.deepEqual(result.added, [{ slug: "other", id: 2, records: 1 }]);
  assert.ok(result.skipped.some(item => item.slug === "sample"));
  unchanged(env.dirs);
});

test("新着がない議会では手元にある一覧外の本文を追加しない", t => {
  const env = setup(t);
  Object.assign(env.row, { ids: [], stored: [], hashes: {} });
  rmSync(join(env.input, "sample"), { recursive: true });
  put(join(env.dirs[0], "3.json"), { ...body, council_id: 3 });
  env.save();
  const result = ingest(env);
  assert.deepEqual(result.added, []);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.checked, 1);
  unchanged(env.dirs);
  assert.equal(existsSync(join(env.dirs[1], "3.json")), false);
});

function rejected(env) {
  let result;
  try { result = ingest(env); } catch (error) { assert.ok(error instanceof Error); return; }
  assert.deepEqual(result.added, []);
}

for (const [label, mutate] of [
  ["対象外の議会コード", e => { e.row.slug = "../sample"; }],
  ["非稼働の議会", e => { for (const dir of e.data) put(join(dir, "municipalities.json"), [{ ...city, active: false }]); }],
  ["収集元の掲載制限", e => put(join(e.data[0], "municipalities.json"), [{ ...city, minutes_access: "restricted" }])],
  ["公開側の掲載制限", e => put(join(e.data[1], "municipalities.json"), [{ ...city, minutes_access: "restricted" }])],
  ["テナントの不一致", e => { e.row.tenant_id++; }],
  ["照合後の一覧変更", e => { e.row.index_sha256 = "0".repeat(64); }],
  ["取得失敗の報告に残った本文", e => { e.row.status = "failed"; }],
  ["照合対象にないファイル", e => put(join(e.input, "sample/3.json"), body)],
  ["v2台帳に登録済みの会議", e => put(join(e.data[0], "sample/council-records/index.json"), { records: [{ council_id: 2 }] })],
  ["v2公開用に保存済みの会議", e => put(join(e.data[1], "sample/publications/minutes/2.json"), { original: true })],
  ["候補の一部しかない報告", e => { e.row.ids.push(3); }],
  ["ハッシュの不一致", e => put(join(e.input, "sample/.2.sha256"), "a".repeat(64))],
  ["本文の差し替え", e => put(join(e.input, "sample/2.json"), { ...body, name: "別の会議" })],
  ["ハッシュが正しくても日付が不正な日程", e => {
    const changed = { ...body, schedules: [{ ...body.schedules[0], name: "02月30日－01号" }] };
    const hash = sha(city.tenant_id + ":" + JSON.stringify(changed));
    e.row.hashes[2] = hash;
    put(join(e.input, "sample/2.json"), changed);
    put(join(e.input, "sample/.2.sha256"), hash);
  }],
  ["本文へのシンボリックリンク", e => {
    const target = join(e.input, "sample/2.json");
    const outside = join(dirname(e.input), "outside.json");
    put(outside, body);
    rmSync(target);
    symlinkSync(outside, target);
  }],
]) {
  test(label + "を拒み、収集元と公開側のどちらも変更しない", t => {
    const env = setup(t);
    mutate(env);
    env.save();
    rejected(env);
    unchanged(env.dirs);
  });
}

test("公開側に一覧外のファイルがある場合、先に収集元だけを変更しない", t => {
  const env = setup(t);
  const existing = join(env.dirs[1], "2.json");
  put(existing, { original: true });
  rejected(env);
  unchanged([env.dirs[0]]);
  assert.deepEqual(read(join(env.dirs[1], "index.json")), [previous]);
  assert.deepEqual(read(existing), { original: true });
});
