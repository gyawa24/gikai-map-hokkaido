import { getQuestionNotices } from "@/lib/questionNotices";
import { noticeAnchor, noticeItems } from "@/lib/noticeSearch.mjs";

const link = "inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] underline underline-offset-4";

export default function NoticeLinks({ city, member, terms }: {
  city: string;
  member?: string;
  terms?: readonly string[];
}) {
  const archive = getQuestionNotices(city);
  if (!archive) return null;
  const href = "/" + city + "/notices";
  if (member === undefined && terms === undefined) {
    return <a href={href} className={link}>一般質問の通告を探す（{archive.sessions[0].meeting}{archive.sessions.length > 1 ? "ほか" : ""}） →</a>;
  }
  const matching = archive.sessions.flatMap(session => session.rows.flatMap(row => {
    const items = noticeItems(row, member, terms);
    return items.length ? [{ row, items }] : [];
  }));
  if (!matching.length) return null;
  return (
    <section className="my-4 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 [overflow-wrap:anywhere]">
      <h2 className="border-l-4 border-[#F7C948] pl-3 font-bold text-[#1B3A6B]">
        {terms ? "この話題に関する一般質問の通告" : "一般質問の通告"}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">事前に届け出た項目です。実際の発言や答弁は議事録でご確認ください。</p>
      <ul className="mt-1 divide-y divide-[#E2E8F0]">
        {matching.slice(0, 3).map(({ row, items }) => (
          <li key={noticeAnchor(row)}>
            <a className="block py-2 leading-relaxed text-[#1B3A6B] hover:underline" href={href + "#" + noticeAnchor(row)}>
              <span className="block text-sm text-[#4A5568]">通告上の質問日 {row.date}　{row.order}番目　{row.name}</span>
              {items.map(item => item.title).join("／")} →
            </a>
          </li>
        ))}
      </ul>
      <a href={href} className={link}>収録した通告をすべて見る →</a>
    </section>
  );
}
