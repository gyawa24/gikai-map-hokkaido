/** @typedef {import("./loadCityTopic").QuotedRecord} Quote */
/**
 * 年・全期間の集計は元の発言から直接作る。語句の数ではなく発言単位で集計する。
 * 同日の場合は原資料の掲載順。答弁がなければ質問・発言をそのまま示す。
 * @param {Quote[]} rows
 * @param {{count:number, meetings:number}} expected
 */
export function summarizeComparison(rows, expected) {
  if (!rows.length || rows.length !== expected.count || new Set(rows.map(r => r.id)).size !== expected.meetings)
    throw Error("比較対象の件数が公開台帳と一致しません");
  const years = new Set();
  let last = "9999-12-31";
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || r.date > last ||
        new Date(r.date).toISOString().slice(0,10) !== r.date) throw Error("発言の日付または掲載順を確認できません");
    last = r.date;
    years.add(r.date.slice(0,4));
  }
  return ["all", ...years].map(year => {
    const hits = year === "all" ? rows : rows.filter(r => r.date.startsWith(year));
    const example = hits.find(r => r.kind === "答弁") ?? hits[0];
    return {
      year, count:hits.length, days:new Set(hits.map(r => r.date)).size,
      first:hits[hits.length-1].date, last:hits[0].date, example,
    };
  });
}
