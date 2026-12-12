// CI 取り込み専用。手元の未公開ファイルを候補に加えず、公式の二重取得分だけを使う。
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

const positive = id => Number.isSafeInteger(id) && id > 0;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const present = path => lstatSync(path, {throwIfNoEntry: false});
const format = obj => JSON.stringify(obj, null, 2) + "\n";
function requireThat(ok, message) {
  if (!ok) throw Error(message);
}

function safeRead(path, limit = 32 * 1024 * 1024) {
  const stat = lstatSync(path);
  requireThat(stat.isFile() && stat.size <= limit && realpathSync(path) === path, "入力ファイルの場所または容量が不正");
  return readFileSync(path);
}

const read = path => JSON.parse(safeRead(path));
const exactKeys = (entry, keys) => entry && isDeepStrictEqual(Object.keys(entry).sort(), keys.split(" ").sort());

function table(rows, key, label) {
  if (!Array.isArray(rows)) throw new Error(`${label} が配列ではありません`);
  const result = new Map();
  for (const row of rows) {
    const id = row?.[key];
    if (result.has(id) || (key === "slug" ? !/^[a-z][a-z0-9_-]*$/.test(id ?? "") : !positive(id))) {
      throw new Error(`${label} の ${key} が不正または重複しています`);
    }
    result.set(id, row);
  }
  return result;
}

function scheduleDate(schedule, year) {
  const text = String(schedule.date || schedule.name || "").normalize("NFKC").replace(/\s+/gu, "");
  const match = text.match(/(?:(\d{4})[-年]|令和(元|\d+)年)?(\d{1,2})[-月](\d{1,2})(?:日|$)/u);
  if (!match) throw new Error("日程の開催日を確認できません");
  const [, gregorian, era, month, day] = match;
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  if ((gregorian && gregorian !== year) || (era && 2018 + Number(era === "元" ? 1 : era) !== Number(year))
      || new Date(Date.UTC(+year, +month - 1, +day)).toISOString().slice(0, 10) !== date) {
    throw new Error("日程の年または日付が不正です");
  }
  return date;
}

function describe(body, id, today) {
  const { council_id, name, year, japanese_year, type_label, schedules } = body;
  const current = Number(today.slice(0, 4));
  if (council_id !== id || ![String(current), String(current - 1)].includes(year)
      || ![name, japanese_year, type_label].every((s) => typeof s === "string" && s.trim())) {
    throw new Error("会議番号・年・名称または種別を確認できません");
  }
  const expectedEra = Number(year) - 2018;
  for (const label of [name, japanese_year]) {
    const era = label.normalize("NFKC").replace(/\s/g, "").match(/令和(\d+)年/u);
    if (era && Number(era[1]) !== expectedEra) throw new Error("和暦と西暦が一致しません");
  }
  if (!table(schedules, "schedule_id", "日程").size) throw new Error("日程が空です");
  let records = 0;
  const dates = schedules.map((schedule) => {
    const { minutes } = schedule;
    if (!table(minutes, "minute_id", "記録").size || minutes.some((m) => typeof m.text !== "string")
        || !minutes.some((m) => m.text.trim())) throw new Error("日程の本文がありません");
    records += minutes.length;
    return scheduleDate(schedule, year);
  }).sort();
  const start_date = dates[0], end_date = dates.at(-1);
  if (end_date > today || Date.parse(end_date) - Date.parse(start_date) > 45 * 86400000) {
    throw new Error("開催期間の確認が必要です");
  }
  return {
    records,
    entry: {
      council_id, name, year, japanese_year, type_label, file: `${id}.json`,
      schedule_count: schedules.length, start_date, end_date, sort_date: end_date, date_precision: "day",
    },
  };
}

function validateShape(body) {
  requireThat(exactKeys(body, "council_id name year japanese_year type_label schedules")
    && Array.isArray(body.schedules) && body.schedules.length <= 40, "会議の形式が不正");
  for (const day of body.schedules) {
    requireThat(exactKeys(day, "schedule_id name page_no minutes") && positive(day.page_no) && typeof day.name === "string"
      && Array.isArray(day.minutes) && day.minutes.every(m => exactKeys(m, "minute_id title minute_type text")
        && typeof m.title === "string" && typeof m.minute_type === "string" && typeof m.text === "string" && m.text.trim()),
    "日程または発言の形式が不正");
  }
}

function eligible(root) {
  const cities = new Map();
  const source = table(read(join(root, "data/municipalities.json")), "slug", "収集台帳");
  const site = table(read(join(root, "site/data/municipalities.json")), "slug", "公開台帳");
  const caps = read(join(root, "site/data/_city-capabilities.json")).cities;
  const tenants = new Set();
  for (const [slug, m] of site) {
    if (caps[slug]?.capabilities?.minutes !== true || caps[slug]?.paths?.minutes !== "minutes/index.json") continue;
    if (![m, source.get(slug)].every(city => city?.active === true && city.system === "dnp"
        && city.minutes_access == null && positive(city.tenant_id) && city.tenant_id === m.tenant_id)) continue;
    requireThat(!tenants.has(m.tenant_id), "議会番号が重複");
    tenants.add(m.tenant_id);
    cities.set(slug, m.tenant_id);
  }
  return cities;
}

function candidates({ root, input, row, tenant, today }) {
  const { slug, stored, ids, hashes } = row;
  requireThat(row.kind === "dnp" && row.tenant_id === tenant && row.status === "checked", "公式照合未完了");
  requireThat(Array.isArray(ids) && ids.every(positive) && ids.length <= 20 && new Set(ids).size === ids.length
    && isDeepStrictEqual(ids, stored) && isDeepStrictEqual(Object.keys(hashes).sort(), ids.map(String).sort()),
  "候補が不完全です");
  const dirs = ["data", "site/data"].map(prefix => join(root, prefix, slug));
  const indexes = dirs.map(dir => join(dir, "minutes/index.json"));
  const old = safeRead(indexes[0]);
  requireThat(sha(old) === row.index_sha256 && old.equals(safeRead(indexes[1])), "照合時から会議一覧が変更されています");
  const current = table(JSON.parse(old), "council_id", slug);
  requireThat(current.size, "既存の会議一覧が空です");
  const folder = join(input, slug);
  if (!ids.length) {
    requireThat(!present(folder), "対象外の入力データがあります");
    return null;
  }
  const names = ids.flatMap(id => [id + ".json", "." + id + ".sha256"]);
  requireThat(realpathSync(folder) === folder && isDeepStrictEqual(readdirSync(folder).sort(), names.sort()),
    "取得フォルダに対象外のファイルまたは欠落があります");
  const registry = join(dirs[0], "council-records/index.json");
  const managed = present(registry) ? table(read(registry).records, "council_id", "v2台帳") : new Map();
  const additions = [];
  for (const id of ids) {
    requireThat(!current.has(id) && !managed.has(id), "既存会議またはv2管理対象に重複があります");
    const file = id + ".json";
    for (const dir of dirs) {
      for (const path of ["minutes/" + file, "publications/minutes/" + file, "council-records/" + id, "segments/" + file]) {
        requireThat(!present(join(dir, path)), "同じIDのファイルが既にあります");
      }
    }
    const bytes = safeRead(join(folder, file));
    const hash = createHash("sha256").update(tenant + ":").update(bytes).digest("hex");
    requireThat(hash === hashes[id] && hash === safeRead(join(folder, "." + id + ".sha256"), 64).toString("utf8"),
      "二重取得分のSHA-256が一致しません");
    const body = JSON.parse(bytes);
    validateShape(body);
    const { records, entry } = describe(body, id, today);
    current.set(id, entry);
    additions.push({ id, records, bytes, file });
  }
  const rows = [...current.values()].sort((a, b) =>
    String(b.sort_date || b.year).localeCompare(String(a.sort_date || a.year)));
  return { indexes, old, updated: format(rows), additions };
}

function replaceIndex(index, bytes) {
  const temp = join(dirname(index), ".index-" + randomUUID());
  writeFileSync(temp, bytes, { flag: "wx" });
  try {
    renameSync(temp, index);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

function persist({ indexes, old, updated, additions }) {
  const created = [], replaced = [];
  // 1議会の全候補が揃ってから書く。I/O障害は運用上の異常なので、実行自体を失敗させる。
  try {
    for (const index of indexes) {
      for (const { bytes, file } of additions) {
        const path = join(dirname(index), file);
        writeFileSync(path, bytes, { flag: "wx" });
        created.push(path);
      }
    }
    for (const index of indexes) {
      requireThat(safeRead(index).equals(old), "会議一覧の同時更新を検出");
      replaceIndex(index, updated);
      replaced.push(index);
    }
  } catch (error) {
    for (const index of replaced) replaceIndex(index, old);
    for (const file of created) unlinkSync(file);
    throw error;
  }
}

export function ingest({ root, input }) {
  root = realpathSync(root);
  requireThat(!lstatSync(input).isSymbolicLink(), "リンクは指定できません");
  input = realpathSync(input);
  requireThat(!(input + sep).startsWith(root + sep) && !(root + sep).startsWith(input + sep), "入力と作業ツリーを分離してください");
  const report = read(join(input, "report.json"));
  const age = Date.now() - Date.parse(report.checkedAt);
  requireThat(age >= -60000 && age <= 2 * 3600000, "公式照合日時が不正または期限切れ");
  const rows = table(report.rows, "slug", "取得報告");
  const cities = eligible(root);
  requireThat(cities.size && rows.size === cities.size && [...rows.keys()].every(slug => cities.has(slug)),
    "対象議会と照合結果が一致しません");
  requireThat(readdirSync(input).every(name => name === "report.json" || rows.has(name)), "想定外のファイルがあります");
  const result = { added: [], skipped: [], checked: 0, total: rows.size };
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  for (const [slug, row] of rows) {
    let plan;
    try {
      plan = candidates({ root, input, row, tenant: cities.get(slug), today });
    } catch (error) {
      result.skipped.push({ slug, reason: error instanceof SyntaxError ? "JSONの形式が不正" : error.message });
      continue;
    }
    result.checked++;
    if (!plan) continue;
    persist(plan);
    for (const { id, records } of plan.additions) result.added.push({ slug, id, records });
  }
  writeFileSync(join(input, "changes.json"), format(result), { flag: "wx" });
  return result;
}

if (import.meta.main ?? (process.argv[1] && import.meta.filename === realpathSync(process.argv[1]))) {
  if (process.argv.length !== 4 || process.argv[2] !== "--input") throw Error("ingest.mjs --input <directory>");
  const result = ingest({ root: resolve(import.meta.dirname, "../.."), input: process.argv[3] });
  console.log(JSON.stringify(result));
  if (!result.checked) process.exitCode = 1;
}
