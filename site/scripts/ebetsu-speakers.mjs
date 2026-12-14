// 江別市の本会議録は、名簿・議事日程・発言・サイトの案内を日ごとに収めた文書。
// 肩書きのない「氏名君」は当日の出席議員だけを採用し、発言種別や党派は推定しない。
const member = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー 　]{2,24}君$/u;
const titled = /^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]{1,30}(?:長|管理者|監|議員))（[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー 　]{2,24}君）(?=$|[ 　\t])/u;
const compact = s => s.replace(/[ 　\t]/gu, "");
const trim = s => s.replace(/^[\s\u200b]+|[\s\u200b]+$/gu, "");

export function ebetsuSpeakers(text) {
  if (typeof text !== "string") return [];
  const opening = text.search(/^[ 　]*◎[ 　]*開[議会]宣告/mu);
  if (opening < 0 || !text.slice(0, opening).includes("江別市議会")) return [];
  const attendance = text.slice(0, opening).match(/^[1１][ 　]*出席議員([\s\S]*?)^[2２][ 　]*欠席議員/mu);
  const present = new Set((attendance?.[1] ?? "").split(/[\r\n]/u).map(trim).filter(l => member.test(l)).map(compact));
  const rows = [];
  let title = "", chair = false, start = -1, end = -1;

  function flush() {
    if (title && start >= 0) rows.push({ title, chair, start, end, text:text.slice(start, end) });
    start = -1;
    end = -1;
  }

  // 本文の文字や改行を置換せず、元の文字列に対する UTF-16 の位置を記録する。
  for (const match of text.matchAll(/[^\r\n]+/gu)) {
    if (match.index < opening) continue;
    const line = trim(match[0]);
    if (!line) continue;
    if (/^このページに関するお問い合わせ先|^午[前後][ 　]*[0-9０-９]+時[ 　]*[0-9０-９]+分[ 　]*(?:閉会|散)/u.test(line)) break;

    const header = line.match(titled);
    let body = line;
    if (header || member.test(line)) {
      flush();
      title = header?.[0] ?? (present.has(compact(line)) ? line : "");
      chair = header?.[1] === "議長" || header?.[1] === "副議長";
      body = trim(line.slice(title.length));
    } else if (/^（「[^」]+」の声あり）$|^（(?:賛成者起立|議場閉鎖|投票用紙配付|投票箱点検|投票|議場開鎖|開票)）$/u.test(line)) {
      // 議場の応答は議長の発言に含めず、直後の進行部分も原文の連続区間ごとに分ける。
      flush();
      if (!chair) title = "";
      continue;
    } else if (/^[◎○◯◆─〔［]|^（.*）$|^午[前後].*時.*分[ 　]*(?:休憩|再開)|^.{0,32}（.{1,25}君）|^.{1,25}君$/u.test(line)) {
      flush();
      title = "";
      continue;
    }
    if (!title || !body) continue;
    const pos = match.index + match[0].lastIndexOf(body);
    if (start < 0) start = pos;
    end = pos + body.length;
  }
  flush();
  return rows;
}
