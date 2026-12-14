// 文書の見出し・年月日・出典を検証した形式に限る。システムが同じ他市には波及させない。
const sources = {
  ebetsu: {
    system: "html_inhouse",
    label: "江別市公式サイトで会議録を読む",
    catalog: "https://www.city.ebetsu.hokkaido.jp/site/gijiroku1/list257.html",
    catalogLabel: "江別市公式サイトの本会議録一覧",
    notice: "発言者は江別市の会議録本文にある見出しの表記です。",
  },
  iwamizawa: {
    system: "gijiroku_com",
    label: "岩見沢市議会の会議録検索で読む",
    catalog: "https://iwamizawa-gikai.gijiroku.com/index.asp",
    catalogLabel: "岩見沢市議会の会議録検索",
    notice: "岩見沢市議会の会議録検索システムの掲載文を使っています。この掲載文は公式記録ではありません。人名や地名などの表記が異なる場合があります。",
  },
};

/** @param {{slug:string; active:boolean; system?:string; minutes_access?:string; minutes_status?:string} | null | undefined} m */
export function speakerSource(m) {
  if (!m?.active || m.minutes_access === "restricted" || m.minutes_status === "unavailable") return null;
  const source = sources[/** @type {keyof typeof sources} */ (m.slug)];
  return source && Object.hasOwn(sources, m.slug) && source.system === m.system ? source : null;
}

export function validSourceUrl(city, value, id, date) {
  if (typeof value !== "string") return false;
  if (city === "ebetsu") return /^https:\/\/www\.city\.ebetsu\.hokkaido\.jp\/site\/gijiroku1\/\d+\.html$/u.test(value);
  if (city !== "iwamizawa" || !value.startsWith("https://iwamizawa-gikai.gijiroku.com/voices/cgi/voiweb.exe?")) return false;
  const params = new URL(value).searchParams;
  const year = date.slice(0, 4);
  const prefix = "K_R" + String(Number(year) - 2018).padStart(2,"0") + date.slice(5).replace("-","");
  return params.get("ACT") === "200" && params.get("KGNO") === String(id) &&
    params.get("FYY") === year && params.get("TYY") === year &&
    /^\d+$/u.test(params.get("FINO") ?? "") && params.get("UNID")?.startsWith(prefix) === true;
}
