import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { minuteAnchor } from "../../site/src/components/MinutesNavigation.ts";
import { isMinutesSession } from "../../site/src/lib/minutesSessionValidation.ts";
import { recordPages } from "../../site/src/lib/recordPages.mjs";
import { validateSearchQueryLimits } from "../../site/src/lib/searchQueryLimits.mjs";

const siteData = fileURLToPath(new URL("../../site/data/", import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const normalize = text => text.normalize("NFKC").toLowerCase();
const validLabel = value => typeof value === "string" && !!value.trim() && value.length <= 100 &&
  !/[\u0000-\u001F<>]/u.test(value);

function getDate(name, year) {
  const value = normalize(name).replace(/\s+/gu, "");
  const match = /^(?:(\d{4})[-年]|令和(元|\d+)年)?(\d{1,2})[-月](\d{1,2})(?:日|$)/u.exec(value);
  assert(match, "開催日を特定できません");
  const [, gregorian, era, month, day] = match;
  assert((!gregorian || gregorian === year) && (!era || 2018 + Number(era === "元" ? 1 : era) === Number(year)),
    "開催年と台帳の不一致");
  const iso = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(iso);
  assert(Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso), "開催日が不正です");
  return iso;
}

// DNP の◆質問には委員長の報告も、◎答弁には冒頭の説明も含まれる。
// 前後関係から特定の質問と答弁を対応付けず、それぞれに語句がある発言だけを扱う。
function* speeches(city, row, session) {
  const id = row.council_id;
  assert(isMinutesSession(session, id) && id === session.council_id && validLabel(session.name) &&
    row.name === session.name && row.year === session.year && session.schedules.length > 0 &&
    row.schedule_count === session.schedules.length, "会議と公開台帳が一致しません");
  const dates = session.schedules.map(s => {
    assert(s.minutes.some(m => m.text.trim()), "発言本文のない日程です");
    return getDate(s.name, row.year);
  }).sort();
  assert(dates[0] === row.start_date && dates.at(-1) === row.end_date, "開催日と台帳の不一致");
  const pages = recordPages(session);
  let current, hasQuestion = false;
  for (const [index, {schedule, items}] of pages.entries()) {
    if (schedule !== current) {
      current = schedule;
      hasQuestion = false;
    }
    const date = getDate(schedule.name, row.year);
    for (const item of items) {
      if (item.minute_type === "○議長") continue;
      // 冒頭の発言者肩書（例：次世代半導体拠点推進室長）は本文に含めない。
      const prefix = item.minute_type[0] + item.title;
      const body = normalize(item.text.startsWith(prefix) ? item.text.slice(prefix.length) : item.text);
      const intro = body.slice(0, 150).replace(/\s/gu, "");
      if (item.minute_type === "◆質問") {
        hasQuestion = /(?:議員|委員)$/u.test(item.title) && !/(?:賛成|反対).{0,18}討論|討論を行|提案理由を/u.test(intro);
        if (!hasQuestion) continue;
      } else if (!hasQuestion || /(?:ただいま|只今).{0,10}(?:上程|議題)|提案理由|開会に当た/u.test(intro)) {
        continue;
      }
      assert(validLabel(item.title) && schedule.schedule_id > 0 && item.minute_id > 0, "発言者または発言番号が不正です");
      yield {body, link:{
        date, title:session.name, role:item.minute_type.slice(1), speaker:item.title,
        href:"/" + city + "/minutes/" + id + "/records/" + (index + 1) + "#" + minuteAnchor(schedule, item),
      }};
    }
  }
}

export function buildLinks(budget, municipality, entries, load) {
  const {city, year, projects} = budget;
  assert(municipality?.slug === city && /^[a-z][a-z0-9_-]*$/u.test(city) &&
    municipality.active && municipality.system === "dnp" &&
    municipality.minutes_access !== "restricted" && municipality.minutes_status !== "unavailable",
  "公開発言ページの対象外です");
  assert(Number.isInteger(year) && year >= 2000 && year <= 2099 && Array.isArray(projects) && projects.length);
  const ids = new Set();
  const records = [];
  for (const row of entries) {
    const id = row.council_id;
    assert(Number.isSafeInteger(id) && id > 0 && !ids.has(id) && row.file === id + ".json" &&
      typeof row.year === "string" && /^\d{4}$/u.test(row.year), "会議台帳が不正です");
    ids.add(id);
    // 年度開始前の当初予算審議を含め、翌年の次年度審議と混ぜない。
    if (row.year !== String(year)) continue;
    for (const speech of speeches(city, row, load(row.file))) records.push(speech);
  }
  assert(records.length, "当年の質問・答弁を確認できません");
  records.sort((a, b) => a.link.date === b.link.date ? 0 : a.link.date < b.link.date ? 1 : -1);
  const links = {};
  for (const project of projects) {
    const {id} = project;
    assert(typeof id === "string" && /^[a-z0-9][a-z0-9-]*$/iu.test(id) && !Object.hasOwn(links, id), "事業IDが不正または重複しています");
    const [query, context] = topicFor(project);
    assert(validLabel(query) && !/\s/u.test(query) && validateSearchQueryLimits(query).ok, "検索語が不正です");
    const term = normalize(query);
    const items = [];
    const counts = {質問:0, 答弁:0};
    for (const {body, link} of records) {
      if (counts[link.role] >= 2 || !body.includes(term)) continue;
      if (context && !nearby(body, term, context)) continue;
      items.push(link);
      counts[link.role]++;
      if (items.length === 4) break;
    }
    links[id] = {query, items};
  }
  return {city, year, links};
}

// 施設名や地名だけでは別事業を拾うため、必要に応じ近傍にも語句を要求する。
// 対象は市の事業名で識別。発言者や会派、特定の発言番号には依存しない。
const rules = new Map([
  ["給食センター費", ["給食センター"]],
  ["賄材料費（給食提供業務経費）", ["食材費", /給食/u]],
  ["給食費取扱業務経費", ["給食費", /徴収|取扱|支払|保護者|納付|手続/u]],
  ["給食センター施設管理業務経費", ["給食センター", /衛生管理|施設管理|修繕|老朽/u]],
  ["給食提供業務経費", ["給食費", /無償|負担|食材/u]],
  ["長都駅前遊びと学びの複合施設整備事業費", ["遊びと学びの複合施設"]],
  ["障害児給付事業費", ["障害児通所支援"]],
  ["保育士等確保支援事業費", ["保育士", /確保|人材|採用|不足/u]],
  ["子ども医療費助成事業費", ["子ども医療費"]],
  ["産前・産後ケア事業費", ["産後ケア"]],
  ["千歳美々ワールド周辺環境影響調査事業費", ["美々ワールド", /環境影響|環境計画|環境調査|水質/u]],
  ["千歳美々ワールド整備事業費", ["美々ワールド", /造成|整備|工事/u]],
  ["塵芥収集運搬業務経費", ["ごみ収集"]],
  ["焼却処理場煙突撤去事業費", ["煙突撤去"]],
  ["アイヌ政策推進関連予算", ["アイヌ文化"]],
  ["小中学校ICT機器等整備事業費", ["ICT機器", /学校|児童|生徒|授業|教育/u]],
  ["中学校冷房設備整備事業費", ["冷房設備", /中学校/u]],
  ["勇舞中学校校舎増築事業費", ["勇舞中学校", /増築|校舎|教室/u]],
  ["温水プール改修事業費", ["温水プール", /改修|工事|建て替|老朽/u]],
  ["市民球場改修事業費", ["市民球場", /改修|工事|整備/u]],
  ["経営安定化対策事業費", ["経営安定化対策"]],
  ["立地企業振興事業費", ["立地企業振興"]],
  ["中小企業対策支援事業費", ["中小企業", /融資|利子|保証料|支援/u]],
  ["バス路線確保対策補助事業費", ["バス路線", /確保|支援|運行|ダイヤ|再編|路線見直し/u]],
  ["自動運転社会実装推進事業費", ["自動運転バス"]],
  ["若年世帯・子育て世帯定住促進事業費", ["若年世帯", /住宅|定住/u]],
  ["根志越市有地売払い事業費", ["根志越市有地"]],
  ["町内会育成事業費", ["町内会育成"]],
  ["児童館冷房設備整備事業費", ["児童館", /冷房|エアコン/u]],
  ["防犯灯整備事業費", ["防犯灯"]],
  ["除雪車両等購入事業費", ["除雪車", /購入|増車|整備|更新|導入/u]],
  ["街路灯維持整備事業費", ["街路灯", /維持|塗装|整備|照度|設置/u]],
  ["街路灯LED化整備事業費", ["街路灯", /led/u]],
  ["青葉公園整備事業費", ["青葉公園", /整備|改修|工事/u]],
  ["千歳川河川緑地整備事業費", ["ハルニレ公園"]],
  ["地域公共交通利用促進事業費", ["地域公共交通計画"]],
  ["アイヌ文化担い手育成", ["アイヌ文化", /担い手|継承|講座/u]],
  ["水質環境調査業務委託料", ["水質調査", /pfas|pfos|美々川|千歳川|地下水/u]],
  ["町内会連合会運営事業補助金", ["町内会", /290円|500円|定額補助|補助金の増/u]],
  ["意思疎通支援事業委託料", ["手話通訳"]],
  ["子ども医療扶助費(子ども医療分)", ["子ども医療費"]],
  ["生活保護扶助費", ["生活保護", /扶助|予算|支給/u]],
  ["有害鳥獣駆除事業補助金", ["エゾシカ", /駆除|捕獲|農業|農作物|農地/u]],
  ["経営発展支援事業補助金", ["新規就農", /設備|機械|施設|投資/u]],
  ["経営開始資金支援金", ["新規就農", /資金|経営/u]],
  ["中小企業対策補助金", ["信用保証料"]],
  ["各種まつり事業補助金", ["花火大会"]],
  ["英語活動推進事業費", ["外国語指導助手"]],
  ["千歳市外国人児童生徒等就学日本語学習サポート謝礼", ["日本語学習", /児童|生徒|学校|就学/u]],
  ["公立千歳科学技術大学運営費交付金", ["公立千歳科学技術大学", /運営費|交付金/u]],
  ["水道事業繰出金", ["水道事業繰出金", /(?<!下)水道事業繰出金/u]],
]);

function topicFor({name, keywords}) {
  const keyword = keywords?.[0];
  if (rules.has(name)) return rules.get(name);
  if (typeof keyword === "string" && keyword.length >= 4 && name.includes(keyword)) return [keyword];
  return [name.replace(/\s+/gu, "")];
}

function nearby(body, term, context) {
  for (let i = body.indexOf(term); i !== -1; i = body.indexOf(term, i + term.length)) {
    const before = body.slice(Math.max(0, i - 48), i).split(/[。！？\n]/u).at(-1);
    const after = body.slice(i + term.length, i + term.length + 48).split(/[。！？\n]/u)[0];
    if (context.test(before + term + after)) return true;
  }
  return false;
}

export function syncLinks(args, data = siteData) {
  const {values, positionals} = parseArgs({
    args, options:{check:{type:"boolean"}, "minutes-dir":{type:"string"}}, allowPositionals:true,
  });
  const [city, year] = positionals;
  assert(positionals.length === 2 && /^[a-z][a-z0-9_-]*$/u.test(city) && /^20\d{2}$/u.test(year),
    "link-minutes.mjs CITY YEAR [--minutes-dir DIR] [--check]");
  const folder = path.join(data, city, "budget-projects");
  const source = values["minutes-dir"] ?? path.join(data, city, "minutes");
  const budget = read(path.join(folder, year + ".json"));
  assert(budget.city === city && budget.year === Number(year), "予算書の自治体・年度が一致しません");
  const municipality = read(path.join(data, "municipalities.json")).find(m => m.slug === city);
  const result = buildLinks(budget, municipality, read(path.join(source, "index.json")), file => read(path.join(source, file)));
  const output = path.join(folder, year + "-minutes.json");
  const text = JSON.stringify(result) + "\n";
  if (values.check) {
    assert(fs.readFileSync(output, "utf8") === text, "予算事業と会議録のリンクを再生成してください");
  } else {
    fs.writeFileSync(output + ".tmp", text);
    fs.renameSync(output + ".tmp", output);
  }
  const groups = Object.values(result.links);
  console.log(city, year, "発言あり", groups.filter(g => g.items.length).length + "/" + groups.length,
    "リンク延べ", groups.reduce((sum,g) => sum + g.items.length, 0), "件");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncLinks(process.argv.slice(2));
}
