// CI の新規会議を検索・議員別表示に反映し、検証に通ったファイルだけをステージする。
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { buildSegmentsForCouncil } from "../build-segments.mjs";
import { verifyMinutesPublicationIntegrity } from "../verify-minutes-publication-integrity.mjs";

const positive = n => Number.isSafeInteger(n) && n > 0;
const prefixes = ["data", "site/data"];
const newsPath = "site/data/news.json";
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const stat = path => fs.lstatSync(path, { throwIfNoEntry: false });
const json = value => JSON.stringify(value, null, 2) + "\n";

function check(ok, reason) {
  if (!ok) throw Error(reason);
}

function bytes(path) {
  const info = stat(path);
  check(info?.isFile() && info.nlink === 1 && fs.realpathSync(path) === path, "通常のファイルが必要です " + path);
  return fs.readFileSync(path);
}

const read = path => JSON.parse(bytes(path));
const git = (cwd, ...args) => execFileSync("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });

// 通常の管理ファイル変更と新規ファイルのみ。リネーム、削除、既存のステージ分も拒む。
function diff(root, allowed, staged = false) {
  const files = new Set();
  const status = git(root, "status", "--porcelain=v1", "--no-renames", "-z", "--untracked-files=all");
  for (const entry of status.toString().split("\0").filter(Boolean)) {
    const path = entry.slice(3);
    check((staged ? ["M ", "A "] : [" M", "??"]).includes(entry.slice(0, 2)) && allowed.has(path),
      "許可範囲外の変更があるため中止します");
    bytes(join(root, path));
    files.add(path);
  }
  return files;
}

function grouped(additions) {
  const groups = new Map();
  check(Array.isArray(additions), "追加対象の形式が不正です");
  for (const { slug, id, records } of additions) {
    check(typeof slug === "string" && /^[a-z][a-z0-9_-]*$/.test(slug) && positive(id) && positive(records),
      "会議の識別情報または記録数が不正です");
    const entries = groups.get(slug) ?? new Map();
    check(!entries.has(id) && entries.size < 20, "同一会議の重複または件数超過");
    entries.set(id, records);
    groups.set(slug, entries);
  }
  return groups;
}

function verifyAddition(root, input, slug, entries, row, allowed) {
  const municipalities = prefixes.map(dir => read(join(root, dir, "municipalities.json")).find(m => m.slug === slug));
  check(row?.status === "checked" && row.kind === "dnp" && positive(row.tenant_id)
    && municipalities.every(m => m?.system === "dnp" && m.active === true && m.minutes_access == null
      && m.tenant_id === row.tenant_id) && isDeepStrictEqual(row.stored, [...entries.keys()])
    && isDeepStrictEqual(row.stored, row.ids), "公式の照合結果が追加対象と一致しません");
  const relative = slug + "/minutes/";
  const indexPath = relative + "index.json";
  const current = bytes(join(root, "data", indexPath));
  const previous = git(root, "show", "HEAD:data/" + indexPath);
  check(sha(previous) === row.index_sha256, "照合前の索引が一致しません");
  const old = JSON.parse(previous), index = JSON.parse(current);
  check(index.length === old.length + entries.size
    && isDeepStrictEqual(index.filter(e => !entries.has(e.council_id)), old), "既存の会議が変更されています");
  for (const prefix of prefixes) {
    const key = prefix + "/" + indexPath;
    check(current.equals(bytes(join(root, key))) && previous.equals(git(root, "show", "HEAD:" + key)),
      "収集用と公開用の索引が一致しません");
    allowed.add(key);
  }
  for (const [id, records] of entries) {
    const file = id + ".json";
    const source = bytes(join(input, slug, file));
    const hash = createHash("sha256").update(row.tenant_id + ":").update(source).digest("hex");
    check(hash === row.hashes[id] && hash === bytes(join(input, slug, "." + id + ".sha256")).toString(),
      "公式の二重取得データと不一致");
    const body = JSON.parse(source);
    const entry = index.find(e => e.council_id === id);
    check(entry?.file === file && body.council_id === id && entry.schedule_count === body.schedules.length
      && ["name", "year", "japanese_year", "type_label"].every(key => entry[key] === body[key])
      && body.schedules.reduce((n, day) => n + day.minutes.length, 0) === records, "会議の索引と本文が不一致");
    for (const prefix of prefixes) {
      const path = prefix + "/" + relative + file;
      check(source.equals(bytes(join(root, path))) && git(root, "ls-files", "--", path).length === 0,
        "会議本文が変更済みまたは既存ファイルです");
      allowed.add(path);
    }
  }
  const name = municipalities[1].council_name;
  check(typeof name === "string" && name.trim(), "議会名が不明です");
  return name;
}

function appendSegments(root, slug, entries, allowed) {
  const members = read(join(root, "site/data", slug, "members.json"));
  check(isDeepStrictEqual(members, read(join(root, "data", slug, "members.json"))), "議員台帳が一致しません");
  const indexes = [];
  for (const prefix of prefixes) {
    const dir = prefix + "/" + slug + "/segments";
    const path = join(root, dir);
    if (prefix === "site/data" && !stat(path)) continue;
    check(stat(path)?.isDirectory() && fs.realpathSync(path) === path, "発言データのディレクトリが不正");
    const key = dir + "/_index.json";
    const rows = read(join(root, key));
    check(Array.isArray(rows) && !rows.some(row => entries.has(Number(row.council_id))), "発言索引に既存の対象会議があります");
    indexes.push({ dir, key, rows });
  }
  for (const id of entries.keys()) {
    const file = id + ".json";
    const body = read(join(root, "data", slug, "minutes", file));
    const result = buildSegmentsForCouncil(slug, body, { members, file });
    for (const { dir, rows } of indexes) {
      const path = dir + "/" + file;
      fs.writeFileSync(join(root, path), json(result.segments), { flag: "wx" });
      allowed.add(path);
      rows.push(...result.indexEntries);
    }
  }
  for (const { key, rows } of indexes) {
    rows.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.id.localeCompare(b.id));
    fs.writeFileSync(join(root, key), json(rows));
    allowed.add(key);
  }
}

function activities(root, slug, allowed) {
  const paths = prefixes.map(prefix => prefix + "/" + slug + "/members_activity.json");
  for (const path of paths) {
    bytes(join(root, path));
    allowed.add(path);
  }
  for (const script of ["site/scripts/build-member-activity.mjs", "scripts/verify-member-activity.mjs"]) {
    execFileSync(process.execPath, [script, "--city", slug], { cwd: root, stdio: "inherit" });
  }
  check(bytes(join(root, paths[0])).equals(bytes(join(root, paths[1]))), "議員別活動が一致しません");
}

export async function prepare({ root, input }) {
  root = fs.realpathSync(root);
  check(!stat(input)?.isSymbolicLink(), "入力リンクは使用できません");
  input = fs.realpathSync(input);
  check(!(input + sep).startsWith(root + sep) && !(root + sep).startsWith(input + sep), "作業ツリー外の入力が必要です");
  check(fs.realpathSync(git(root, "rev-parse", "--show-toplevel").toString().trim()) === root, "リポジトリの場所が不正");
  const { added } = read(join(input, "changes.json"));
  const groups = grouped(added);
  const slugs = [...groups.keys()];
  const report = read(join(input, "report.json"));
  const allowed = new Set(), names = [];
  for (const [slug, entries] of groups) {
    const row = report.rows.find(row => row.slug === slug);
    names.push(verifyAddition(root, input, slug, entries, row, allowed));
  }
  check(diff(root, allowed).size === allowed.size, "取り込み対象の一部がGit差分にありません");
  if (!groups.size) return [];
  for (const prefix of prefixes) {
    const result = await verifyMinutesPublicationIntegrity({ dataDir: join(root, prefix), slugs });
    check(result.municipalityCount === groups.size && !result.errors.length,
      "議事録の整合性を確認できません " + prefix + "\n" + result.errors.slice(0, 3).join("\n"));
  }
  for (const [slug, entries] of groups) {
    appendSegments(root, slug, entries, allowed);
    activities(root, slug, allowed);
  }
  const news = read(join(root, newsPath));
  const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const title = (names.length <= 2 ? names.join("・") : names.length + "議会") + "の議事録を" + added.length + "件追加しました";
  news.unshift({ date, category: "お知らせ", title, body: names.join("、") + "の新着議事録を検索できるようになりました。" });
  fs.writeFileSync(join(root, newsPath), json(news));
  allowed.add(newsPath);
  const files = diff(root, allowed);
  for (const { slug, id } of added) {
    check(files.has("data/" + slug + "/segments/" + id + ".json"), "発言ファイルがGit差分にありません");
  }
  check(files.has(newsPath), "更新情報がGit差分にありません");
  git(root, "add", "--", ...files);
  check(diff(root, files, true).size === files.size, "ステージ済みファイルの照合に失敗しました");
  return [...files];
}

if (import.meta.main ?? (process.argv[1] && import.meta.filename === fs.realpathSync(process.argv[1]))) {
  if (process.argv.length !== 4 || process.argv[2] !== "--input") throw Error("prepare.mjs --input <directory>");
  const files = await prepare({ root: resolve(import.meta.dirname, "../.."), input: process.argv[3] });
  console.log("公開対象の検証とステージが完了しました。", files.length, "ファイル");
}
