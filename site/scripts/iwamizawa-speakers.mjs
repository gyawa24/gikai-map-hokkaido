// 岩見沢市の本会議は発言者が行頭、本文の続きが全角一字下げ。
// 目次の人名、登壇の注記、議場からの声は発言の見出しに使わない。
const speaker = /^((?:○副?議長|◆議員|◎[\p{L}]{1,30})（[\p{L}]{1,30}君）)(?=[　 ]|〔登壇〕|［登壇］)[　 ]*(?:(?:〔登壇〕|［登壇］)[　 ]*)?/u;
const boundary = /^(?:[○◯〇◆◇◎●△▲□■─━【〔［]|（(?![０-９0-9]+）)|[^（）]{1,30}（[^（）]{1,30}君）|地方自治法第[１２３123]+条.*署名|署名議員|(?:休\s*憩|再\s*開|散\s*会|閉\s*会|開\s*議)\s*午[前後])/u;

// 議長の投票結果報告だけは表形式の継続行がある。閉会後の記名投票表とは区別する。
const vote = /^　{2,}(?:無効投票|反対)　+[０-９0-9]+票$/u;

export function iwamizawaSpeakers(text) {
  const rows = [];
  let current;
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const raw = line[0];
    const heading = speaker.exec(raw);
    if (heading) {
      const title = heading[1];
      const body = raw.slice(heading[0].length);
      current = undefined;
      if (!body || boundary.test(body)) continue;
      const start = line.index + heading[0].length;
      const chair = title.startsWith("○") || title.startsWith("◎委員長（");
      current = { title, chair, start, end: start + body.length };
      rows.push(current);
    } else if (current) {
      const adjacent = /^\r?\n$/u.test(text.slice(current.end, line.index));
      const paragraph = /^　\S/u.test(raw) && !boundary.test(raw.slice(1));
      if (adjacent && (paragraph || (current.chair && vote.test(raw)))) {
        current.end = line.index + raw.length;
      } else {
        // 曖昧な境界を越えて後続行の話者を推定しない。
        current = undefined;
      }
    }
  }
  return rows.map(row => ({ ...row, text: text.slice(row.start, row.end) }));
}
