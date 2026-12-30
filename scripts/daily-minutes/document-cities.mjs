// 一覧・出典・本文が二度一致した文書だけを追加する。旧会議の再生成はしない。
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { verifyMinutesPublicationIntegrity } from "../verify-minutes-publication-integrity.mjs";
import { speakerSource, validSourceUrl } from "../../site/src/lib/speakerConfig.mjs";
import { ebetsuSpeakers } from "../../site/scripts/ebetsu-speakers.mjs";
import { iwamizawaSpeakers } from "../../site/scripts/iwamizawa-speakers.mjs";

const cities = { ebetsu:"江別市", iwamizawa:"岩見沢市" };
const prefixes = ["data", "site/data"];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const json = value => JSON.stringify(value, null, 2);
const stat = path => fs.lstatSync(path, {throwIfNoEntry:false});
const compact = text => text.normalize("NFKC").replace(/\s+/gu, "");
function check(ok, message) {
  if (!ok) throw Error(message);
}

function read(path) {
  const info = stat(path);
  check(info?.isFile() && info.nlink === 1 && info.size <= 32 * 1024 * 1024 && fs.realpathSync(path) === path,
    "通常ファイルの場所・容量を確認してください");
  return fs.readFileSync(path);
}

// 索引には進行役を除く発言の原文だけを載せる。質問・答弁や会派は推定しない。
function segmentsFor(slug, meeting, schedule, date) {
  const {text} = schedule.minutes[0];
  const parse = slug === "ebetsu" ? ebetsuSpeakers : iwamizawaSpeakers;
  const rows = parse(text);
  const results = [];
  let end = 0;
  for (const row of rows) {
    check(row.start >= end && row.end > row.start && row.title && text.slice(row.start, row.end) === row.text,
      "発言区間が会議録と不一致");
    end = row.end;
    if (row.chair) continue;
    const id = [slug, meeting.id, schedule.schedule_id, String(results.length + 1).padStart(3,"0")].join("-");
    results.push({
      id, municipality:slug, council_id:meeting.id, council_name:meeting.name,
      schedule_id:schedule.schedule_id, schedule_name:schedule.name, date,
      speaker:row.title, speaker_role:"発言", is_procedural:false, member_name:null, member_faction:null,
      text:row.text, text_length:row.text.length,
      source:{minutes_file:"data/" + slug + "/minutes/" + meeting.id + ".json", schedule_id:schedule.schedule_id,
        minute_ids:[1], start:row.start, end:row.end},
    });
  }
  check(results.length > 0 && rows.some(row => row.chair), "発言者を確認できない日程");
  return results;
}

function build(slug, meeting, today, refs, seen) {
  const {id, name, days} = meeting;
  const iw = slug === "iwamizawa";
  const label = name.match(/^令和([1-9]\d?)年第([1-9]\d?)回(定例会|臨時会)$/u);
  check(Number.isSafeInteger(id) && id > 0 && label && days.length > 0 && days.length <= 15,
    "会議ID・会議名・日数が不正");
  const [, era, seq, kind] = label;
  const year = String(2018 + Number(era));
  const japanese_year = "令和" + era + "年";
  check(+year >= +today.slice(0,4)-2 && (iw || id === +year*10000 + (kind === "定例会" ? 1000 : 2000) + Number(seq)),
    "対象年または会議番号が不一致");
  const council = {council_id:id, name, year, japanese_year, type_label:"全会議 > 本会議 > " + kind};
  const schedules = [], segments = [];
  for (const [i, day] of days.entries()) {
    const {date, url, text} = day;
    check(/^\d{4}-\d\d-\d\d$/u.test(date) && date.startsWith(year) && new Date(date).toISOString().slice(0,10) === date
      && date <= today && (!i || date > days[i-1].date) && !seen.has(date) && !seen.has(url), "開催日の欠落・重複");
    seen.add(date);
    seen.add(url);
    const [, mm, dd] = date.split("-");
    const jp = japanese_year + Number(mm) + "月" + Number(dd) + "日";
    const no = String(i+1).padStart(2,"0");
    const header = iw ? name + name + "岩見沢市議会会議録" + jp + "岩見沢市議会議場"
      : japanese_year + "第" + seq + "回江別市議会" + kind + "会議録(第" + (i+1) + "号)" + jp;
    const end = i === days.length-1 ? "閉会" : "散会";
    const normal = compact(text);
    check(text.length >= 1000 && !/[\u0000\ufffd]|<\/?[a-zA-Z][^>]*>/u.test(text) && normal.startsWith(header)
      && (iw ? normal.endsWith("署名議員署名議員") && normal.includes(end + "午") : normal.endsWith(end)),
    "本文の議会・会議名・日付・末尾・文字コードが不正");
    check(validSourceUrl(slug, url, id, date), "出典の議会・会議・日付が不正");
    // 岩見沢の1番は目次。検索システム上の並び・既存の出典キーに揃える。
    const schedule_id = i + (iw ? 2 : 1);
    const minute = {minute_id:1, title:day.name, minute_type:"本会議", text};
    if (iw) {
      const key = id + "/" + schedule_id;
      const unid = "K_R" + era.padStart(2,"0") + mm + dd + "00" + no + "1";
      const params = new URL(url).searchParams;
      const expected = "https://iwamizawa-gikai.gijiroku.com/voices/cgi/voiweb.exe?ACT=200&KTYP=0,1,2,3&KGTP=1&FYY="
        + year + "&TYY=" + year + "&KGNO=" + id + "&FINO=" + params.get("FINO") + "&UNID=" + unid;
      check(!Object.hasOwn(refs,key) && day.name === mm + "月" + dd + "日-" + no + "号" && url === expected,
        "岩見沢の出典・号数・日付が不一致");
      refs[key] = {date,url};
    } else {
      check(day.name === jp || (day.name.startsWith(jp) && /^（[^（）\r\n<>]{1,20}）$/u.test(day.name.slice(jp.length))),
        "江別の会議名と日程が不一致");
      minute.source_url = url;
    }
    const schedule = {schedule_id, name:day.name, page_no:schedule_id, minutes:[minute]};
    schedules.push(schedule);
    segments.push(...segmentsFor(slug, meeting, schedule, date));
  }
  const end_date = days.at(-1).date;
  const entry = {...council, file:id + ".json", schedule_count:days.length,
    start_date:days[0].date, end_date, sort_date:end_date, date_precision:"day"};
  return {entry, body:{...council,schedules}, segments};
}

function plan(root, row, today) {
  const {slug, meetings} = row;
  check(row.status === "checked" && Array.isArray(meetings) && meetings.length <= 3 && row.digest === sha(json(meetings)),
    "取得・二重照合結果が不正");
  const dirs = prefixes.map(prefix => {
    const city = JSON.parse(read(join(root, prefix, "municipalities.json"))).filter(c => c.slug === slug);
    check(city.length === 1 && speakerSource(city[0]) && city[0].minutes_access == null
      && city[0].council_name === cities[slug] + "議会", "収録対象の議会でない");
    return join(root, prefix, slug, "minutes");
  });
  const baseline = dirs.map(dir => read(join(dir,"index.json")));
  check(baseline[0].equals(baseline[1]) && sha(baseline[0]) === row.index_sha256, "会議索引が照合後に変更");
  if (!meetings.length) return [];
  const changes = [];
  const index = JSON.parse(baseline[0]);
  const segDir = join(root,"data",slug,"segments");
  const segPath = join(segDir,"_index.json");
  const segOld = read(segPath);
  const refsPath = join(root,"site/scripts/iwamizawa-sources.json");
  const refsOld = slug === "iwamizawa" ? read(refsPath) : null;
  const refs = refsOld ? JSON.parse(refsOld) : {};
  const seen = new Set(Object.values(refs).flatMap(ref => [ref.date,ref.url]));
  const summaries = [];
  for (const meeting of meetings) {
    const {entry, body, segments} = build(slug,meeting,today,refs,seen);
    check(!index.some(x => x.council_id === entry.council_id || x.name === entry.name
      || (x.start_date <= entry.end_date && x.end_date >= entry.start_date)), "既存会議と重複");
    index.push(entry);
    for (const dir of dirs) changes.push({path:join(dir,entry.file), data:json(body)});
    changes.push({path:join(segDir,entry.file), data:json(segments) + "\n"});
    for (const {municipality,schedule_id,schedule_name,text,source,...rest} of segments) {
      summaries.push({...rest,excerpt:Array.from(text.replace(/\s+/gu," ")).slice(0,100).join("")});
    }
  }
  index.sort((a,b) => b.sort_date.localeCompare(a.sort_date));
  summaries.sort((a,b) => b.date.localeCompare(a.date));
  for (const dir of dirs) changes.push({path:join(dir,"index.json"),old:baseline[0],data:json(index)+"\n"});
  changes.push({path:segPath,old:segOld,data:json([...summaries,...JSON.parse(segOld)])+"\n"});
  if (refsOld) changes.push({path:refsPath,old:refsOld,data:json(refs)+"\n"});
  for (const {path,old} of changes) {
    check(fs.realpathSync(dirname(path)) === dirname(path) && (old || !stat(path)), "出力先の重複またはリンク");
  }
  return changes;
}

function store(path, data, replace) {
  const tmp = join(dirname(path),".document-" + randomUUID());
  try {
    fs.writeFileSync(tmp,data,{flag:"wx"});
    if (replace) fs.renameSync(tmp,path);
    else fs.linkSync(tmp,path); // 新規会議を既存のパスに上書きしない。
  } finally {
    fs.rmSync(tmp,{force:true});
  }
}

async function commitFiles(root, changes, slugs) {
  const applied = [];
  try {
    for (const change of changes) {
      const {path,data,old} = change;
      if (old) check(read(path).equals(old), "索引の同時更新を検出");
      store(path,data,Boolean(old));
      applied.push(change);
    }
    for (const prefix of prefixes) {
      const result = await verifyMinutesPublicationIntegrity({dataDir:join(root,prefix), slugs});
      check(!result.errors.length && result.municipalityCount === slugs.length
        && !result.skippedRestrictedSlugs.length, "追加後の会議録整合性検証に失敗");
    }
  } catch (error) {
    for (const {path, old} of applied.reverse()) {
      if (old) store(path,old,true);
      else fs.unlinkSync(path);
    }
    throw error;
  }
}

export async function applyDocuments(root, report, now = Date.now()) {
  root = fs.realpathSync(root);
  const age = now - Date.parse(report.checkedAt);
  const today = new Date(now + 9 * 3600000).toISOString().slice(0,10);
  check(age >= -60000 && age <= 3600000 && report.date <= today && /^\d{4}-\d\d-\d\d$/u.test(report.date)
    && Date.parse(report.date) >= Date.parse(today)-86400000, "照合日時が不正または期限切れ");
  check(report.rows.length === 2 && Object.keys(cities).every(slug => report.rows.filter(r => r.slug === slug).length === 1),
    "照合対象の議会が不一致");
  const changes = [], added = [], held = [], unreachable = [], deferred = {};
  for (const row of report.rows) {
    if (row.status === "unreachable" || row.status === "held") {
      check(!row.meetings, "保留対象に会議データが混在");
      if (row.status === "unreachable") unreachable.push(row.slug);
      held.push(row.slug);
      continue;
    }
    if (row.deferred) {
      check(Number.isSafeInteger(row.deferred) && row.deferred > 0 && row.meetings.length, "繰越件数が不正");
      deferred[row.slug] = row.deferred;
    }
    changes.push(...plan(root,row,report.date));
    for (const m of row.meetings) added.push({slug:row.slug,id:m.id,days:m.days.length});
  }
  if (changes.length) await commitFiles(root, changes, [...new Set(added.map(a => a.slug))]);
  return {added,held,unreachable,deferred};
}

if (import.meta.main) {
  check(process.argv.length === 4 && process.argv[2] === "--input", "document-cities.mjs --input <directory>");
  const input = fs.realpathSync(process.argv[3]);
  const result = await applyDocuments(resolve(import.meta.dirname,"../.."), JSON.parse(read(join(input,"report.json"))));
  console.log(JSON.stringify(result));
  const {GITHUB_OUTPUT, GITHUB_STEP_SUMMARY} = process.env;
  if (GITHUB_STEP_SUMMARY) {
    const lines = Object.entries(cities).map(([slug,city]) => {
      const rows = result.added.filter(a => a.slug === slug);
      const status = result.unreachable.includes(slug) ? "接続できず保留"
        : result.held.includes(slug) ? "照合保留" : rows.length
        ? rows.length + "会議・" + rows.reduce((n,r) => n + r.days, 0) + "日分を追加候補に反映" : "一覧を二度照合、新着なし";
      const next = result.deferred[slug] ? "、残り" + result.deferred[slug] + "会議は次回以降に照合" : "";
      return "- " + city + "　" + status + next;
    });
    fs.appendFileSync(GITHUB_STEP_SUMMARY,"\n### 江別・岩見沢の本会議録\n\n" + lines.join("\n") + "\n");
  }
  if (result.added.length && GITHUB_OUTPUT) fs.appendFileSync(GITHUB_OUTPUT,"changed=yes\n");
  if (result.unreachable.length === 2) {
    console.warn("::warning::江別・岩見沢とも会議録掲載元に接続できず、既存の掲載を維持します。");
  } else if (result.held.length === 2) process.exitCode = 1;
}
