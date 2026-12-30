/** @param {string} value */
export const noticeKey = value => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

/** @param {import("./questionNotices").Notice} row */
export const noticeAnchor = row => "notice-" + row.date + "-" + row.order;

/**
 * 複数の語は同じ通告書の中で照合する。氏名の空白や全角英数は表示する原文には反映しない。
 * @param {import("./questionNotices").Notice} row
 * @param {string} query
 * @param {"and"|"or"} [op]
 */
export function matchesNotice(row, query, op = "and") {
  const tokens = query.split(/\s+/u).map(noticeKey).filter(Boolean);
  const fields = [row.name, ...row.items.flatMap(item => [item.title, ...item.details])].map(noticeKey);
  const hit = word => fields.some(value => value.includes(word));
  return !tokens.length || (op === "or" ? tokens.some(hit) : tokens.every(hit));
}

/**
 * 議員ページでは氏名の一部や同姓で結び付けない。話題には項目中に語句が現れる通告だけを返す。
 * @param {import("./questionNotices").Notice} row
 * @param {string | undefined} member
 * @param {readonly string[] | undefined} terms
 */
export function noticeItems(row, member, terms) {
  if (member !== undefined && noticeKey(row.name) !== noticeKey(member)) return [];
  if (terms === undefined) return row.items;
  const words = terms.map(noticeKey).filter(Boolean);
  return row.items.filter(item => [item.title, ...item.details].some(text =>
    words.some(word => noticeKey(text).includes(word))));
}
