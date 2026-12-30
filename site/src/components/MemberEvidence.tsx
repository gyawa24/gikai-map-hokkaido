import { getCityTopics } from "@/lib/cityTopics";
import { directory, questions, speeches } from "@/lib/memberEvidence";
import { getMinutesCatalogSource, getMinutesStatusSource, safeMinutesSourceUrl } from "@/lib/minutesSource";
import type { Municipality } from "@/lib/municipalities";
import type { Member } from "@/types/member";

const link = "inline-flex min-h-11 items-center py-2 text-sm font-medium text-[#2A5298] underline underline-offset-4";
const caption = "text-sm leading-relaxed text-[#4A5568]";
const heading = "mb-2 border-l-4 border-[#F7C948] pl-3 font-bold text-[#1B3A6B]";

export function DirectoryNotice({ city, personal = false }: { city: string; personal?: boolean }) {
  const { links, checked, notices } = directory(city);
  const url = safeMinutesSourceUrl(links[0]?.url);
  if (!notices.length || !url) return null;
  return <div className="my-3 rounded-lg bg-[#FFF8DC] px-4 pt-3 text-sm leading-6 text-[#1A202C]">
    <p>{personal
      ? "過去の記録です。照合時の公式名簿に同じ氏名を確認できなかったため、現在の所属や役職は表示していません。"
      : "掲載人数とCSVには、照合時の公式名簿に同じ氏名を確認できなかった方の過去の記録も含まれます。"}</p>
    <a className={link} href={url} target="_blank" rel="noopener noreferrer">公式名簿を見る ↗</a>　{checked} 照合
  </div>;
}

export default async function MemberEvidence({ municipality, member, classified }: {
  municipality: Municipality; member: Member; classified: boolean;
}) {
  const city = municipality.slug;
  const restricted = municipality.minutes_access === "restricted";
  const curated = restricted ? [] : questions(city, member);
  const quotes = restricted || municipality.minutes_status === "unavailable" ? [] : await speeches(city, member);
  const hasAnswers = quotes.some(q => q.answer);
  const topics = hasAnswers ? getCityTopics(city) : [];
  const { links } = directory(city);
  const catalog = getMinutesCatalogSource(municipality) ?? getMinutesStatusSource(municipality);
  const sources = catalog && !links.some(l => l.url === catalog.url) ? [...links, catalog] : links;
  return <>
    {curated.length > 0 && <section className="mb-4 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 sm:px-6">
      <h3 className={heading}>質問と答弁の要点</h3>
      <p className={caption}>公式資料から一部を選び、AIで要約しました。各項目から該当ページを開けます。</p>
      {curated.map(q => <article key={q.url} className="mt-3 border-t border-[#E2E8F0] pt-3">
        <p className={caption}><time dateTime={q.date}>{q.date}</time>　{q.type}</p>
        <h4 className="my-1 font-bold text-[#1B3A6B]">{q.title}</h4>
        <p className="leading-7 text-[#1A202C]">{q.text}</p>
        <a className={link} href={q.url} target="_blank" rel="noopener noreferrer">{q.source} ↗</a>
      </article>)}
    </section>}
    {quotes.length > 0 && <details open={hasAnswers || (!classified && !curated.length)}
      className="mb-4 rounded-xl border border-[#CBD5E0] bg-white px-4 sm:px-6">
      <summary className="min-h-11 cursor-pointer py-3 font-bold text-[#1B3A6B]">
        会議録から{hasAnswers ? "発言と答弁" : "発言"}を読む（{quotes.length}日分）
      </summary>
      <p className={caption}>氏名を照合できた日から、1日1件、直近3日分まで自動で抜粋しました。質問以外の発言も含みます。</p>
      {hasAnswers && <p className={caption}>一般質問・代表質問では、同じ質疑で最初に答弁した人の発言を確認できた場合に併記します。複数の質問があり、抜粋同士が直接対応しない場合があります。</p>}
      {quotes.map(q => {
        const { answer } = q;
        const term = answer?.term;
        const topic = term && topics.find(t => t.forms.includes(term));
        return <article key={q.date} className="mt-3 border-t border-[#E2E8F0] pt-3">
          <h4 className="mb-2 text-sm font-bold text-[#1B3A6B]"><time dateTime={q.date}>{q.date}</time>　{q.title}</h4>
          {term && <p className="mb-2 font-bold text-[#1A202C]">共通する語句「{term}」</p>}
          {answer && <p className="mb-1 text-sm font-bold text-[#1B3A6B]">{answer.kind}　{member.name}議員</p>}
          <blockquote cite={q.recordPath ?? q.url} className="border-l-2 border-[#CBD5E0] pl-3 leading-7 text-[#1A202C]">{q.text}</blockquote>
          {answer && <div className="mt-3 rounded-lg bg-[#F7FAFC] p-3">
            <p className="mb-1 text-sm font-bold text-[#1B3A6B]">同じ質疑での最初の答弁　{answer.speaker}</p>
            <blockquote cite={answer.recordPath} className="leading-7 text-[#1A202C]">{answer.text}</blockquote>
          </div>}
          <div className="flex flex-wrap gap-x-6">
            {q.recordPath && <a className={link} href={q.recordPath}>{answer ? "質問と前後の発言" : "前後の発言を読む"} →</a>}
            {answer && <a className={link} href={answer.recordPath}>答弁と前後の発言 →</a>}
            {topic && <a className={link} href={"/" + city + "/minutes/topics/" + topic.key}>「{topic.term}」の発言一覧 →</a>}
            <a className={link} href={q.url} target="_blank" rel="noopener noreferrer">{q.source} ↗</a>
          </div>
        </article>;
      })}
    </details>}
    {!classified && <div className="mb-4 rounded-lg border border-[#CBD5E0] bg-white px-4 py-3">
      <p className={caption}>{restricted ? "この議会の会議録本文は掲載条件を確認中です。"
        : curated.length || quotes.length ? "掲載は資料の一部です。質問の総数は集計していません。"
        : "個人別の質問記録は未集計です。質問の有無は判断できません。"}</p>
      <div className="flex flex-wrap gap-x-5">{sources.map(s => <a key={s.url} className={link}
        href={s.url} target="_blank" rel="noopener noreferrer">{s.label} ↗</a>)}</div>
    </div>}
  </>;
}
