import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { ingest } from "./ingest.mjs";
import { prepare } from "./prepare.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const year = new Date(Date.now() + 9 * 3600000).getUTCFullYear() - 1;
const city = { slug: "sample", council_name: "試験市議会", system: "dnp", tenant_id: 123, active: true };
function put(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
}
function body(id) {
  return {
    council_id: id, year: String(year), japanese_year: "令和" + (year - 2018) + "年",
    name: "第" + id + "回定例会", type_label: "全会議 > 本会議 > 定例会",
    schedules: [{
      schedule_id: id + 10, name: "03月0" + id + "日－01号", page_no: 1,
      minutes: [{ minute_id: id + 20, title: "議員", minute_type: "◆質問", text: "試験市の交通政策について伺います。" }],
    }],
  };
}
const builder = `
import { writeFileSync } from "node:fs";
for (const dir of ["../../data/", "../data/"]) {
  writeFileSync(new URL(dir + "sample/members_activity.json", import.meta.url), '{"total":1}');
}
`;

function fixture(t, { fail = false } = {}) {
  // 親リポジトリの作業ツリーやインデックスを継承しない。
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY"]) {
    assert.equal(process.env[name], undefined);
  }
  const tmp = mkdtempSync(join(import.meta.dirname, "prepare-fixture-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, "repo");
  const input = join(tmp, "incoming");
  mkdirSync(root);
  const git = (...args) => execFileSync("git", args, {
    cwd: root, encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: tmp, GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: tmp },
  }).trim();
  git("init", "--quiet", "--template=", "-b", "test");
  assert.equal(realpathSync(git("rev-parse", "--show-toplevel")), realpathSync(root));
  git("config", "--local", "core.hooksPath", "/dev/null");
  const { schedules, ...old } = body(1);
  const date = year + "-03-01";
  const index = [{
    ...old, file: "1.json", schedule_count: schedules.length,
    start_date: date, end_date: date, sort_date: date, date_precision: "day",
  }];
  for (const prefix of ["data", "site/data"]) {
    const dir = join(root, prefix);
    put(join(dir, "municipalities.json"), [city]);
    put(join(dir, "news.json"), []);
    put(join(dir, "sample/minutes/index.json"), index);
    put(join(dir, "sample/minutes/1.json"), body(1));
    put(join(dir, "sample/members.json"), []);
    put(join(dir, "sample/segments/_index.json"), []);
    put(join(dir, "sample/members_activity.json"), {});
  }
  put(join(root, "site/data/_city-capabilities.json"), {
    cities: { sample: { capabilities: { minutes: true }, paths: { minutes: "minutes/index.json" } } },
  });
  put(join(root, "site/scripts/build-member-activity.mjs"), builder);
  put(join(root, "scripts/verify-member-activity.mjs"), fail ? "process.exit(2);" : "process.exit(0);");
  git("add", "--", "data", "site", "scripts");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture");
  const hash = sha(city.tenant_id + ":" + JSON.stringify(body(2)));
  put(join(input, "sample/2.json"), body(2));
  put(join(input, "sample/.2.sha256"), hash);
  put(join(input, "report.json"), {
    checkedAt: new Date().toISOString(),
    rows: [{
      slug: city.slug, tenant_id: city.tenant_id, kind: "dnp", status: "checked", ids: [2], stored: [2],
      hashes: { 2: hash }, index_sha256: sha(JSON.stringify(index)),
    }],
  });
  assert.deepEqual(ingest({ root, input }).added, [{ slug: city.slug, id: 2, records: 1 }]);
  const staged = () => git("diff", "--cached", "--name-only").split("\n").filter(Boolean).sort();
  return { root, input, staged, git };
}

test("検証後の会議録・発言検索・議員集計だけをステージする", async t => {
  const env = fixture(t);
  const files = await prepare(env);
  const expected = ["site/data/news.json"];
  for (const prefix of ["data", "site/data"]) {
    for (const suffix of ["minutes/index.json", "minutes/2.json", "members_activity.json", "segments/2.json", "segments/_index.json"]) {
      expected.push(prefix + "/sample/" + suffix);
    }
    const dir = join(env.root, prefix, "sample/segments");
    const [segment] = read(join(dir, "2.json"));
    assert.deepEqual(segment.source.minute_ids, [22]);
    assert.equal(segment.text, body(2).schedules[0].minutes[0].text);
    assert.equal(read(join(dir, "_index.json"))[0].id, segment.id);
  }
  assert.deepEqual(env.staged(), expected.sort());
  assert.deepEqual(files.sort(), expected);
  assert.match(read(join(env.root, "site/data/news.json"))[0].title, /試験市議会.*1件/);
  assert.deepEqual(read(join(env.root, "data/sample/minutes/1.json")), body(1));
  assert.equal(env.git("diff", "--name-only"), "");
  assert.equal(env.git("ls-files", "--others", "--exclude-standard"), "");
});

test("関係のない未追跡ファイルがあればステージせず、元のファイルも残す", async t => {
  const env = fixture(t);
  const extra = join(env.root, "data/sample/unknown.json");
  put(extra, { keep: true });
  await assert.rejects(prepare(env), /許可範囲外/);
  assert.deepEqual(env.staged(), []);
  assert.deepEqual(read(extra), { keep: true });
});

test("公開用本文が欠けた場合に収集元だけをステージしない", async t => {
  const env = fixture(t);
  rmSync(join(env.root, "site/data/sample/minutes/2.json"));
  await assert.rejects(prepare(env), /通常のファイル/);
  assert.deepEqual(env.staged(), []);
});

test("議員集計の検証が失敗したら何もステージしない", async t => {
  const env = fixture(t, { fail: true });
  await assert.rejects(prepare(env), /verify-member-activity/);
  assert.deepEqual(env.staged(), []);
});

test("取り込み後に収集元と公開側の両方で本文を書き換えても公式データとの差を検出する", async t => {
  const env = fixture(t);
  for (const prefix of ["data", "site/data"]) {
    const changed = body(2);
    changed.schedules[0].minutes[0].text = "変更後の文面";
    put(join(env.root, prefix, "sample/minutes/2.json"), changed);
  }
  await assert.rejects(prepare(env), /会議本文/);
  assert.deepEqual(env.staged(), []);
});
