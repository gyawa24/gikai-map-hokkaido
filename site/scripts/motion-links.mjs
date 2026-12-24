// A speaker's question and a subsequent decision do not establish causation.
// Only join a single proposal explanation to a later explicit chair's vote in the same sitting.
const normalize = text => text.normalize("NFKC").replace(/\s/gu, "");
export function motionLinks(pages) {
  const links = new Map();
  let pending = new Map(), decided = new Set(), previous;
  for (const [index, {schedule, items}] of pages.entries()) {
    if (schedule !== previous) {
      pending = new Map();
      decided = new Set();
      previous = schedule;
    }
    for (const item of items) {
      if (!/議案/.test(item.text)) continue;
      const text = normalize(item.text);
      const ids = new Set([...text.matchAll(/(?<![意決請陳])議案第(\d{1,4})号/gu)].map(m=>m[1]));
      if (ids.size !== 1 || /(?:、|及び|から|並びに)第\d+号|一括|から第?\d+号まで/u.test(text)) continue;
      const [number] = ids;
      if (item.minute_type === "◎答弁" && /^(?:.{0,45})(?:ただいま|只今)(?:上程|議題|提案).{0,18}議案第\d+号.{1,110}(?:説明|提案理由)/u.test(text)) {
        pending.set(number, pending.has(number) ? null : item);
      }
      if (item.minute_type !== "○議長") continue;
      const match = text.match(/議案第(\d+)号は[、,]?(?:原案の(?:とおり|通り))?(可決|否決)されました[。.]?$/u);
      const proposal = pending.get(number);
      if (!proposal || !match || match[1]!==number || decided.has(number)) continue;
      links.set(proposal,{number:Number(number),result:match[2],part:index+1,minute:item.minute_id});
      decided.add(number);
    }
  }
  return links;
}
