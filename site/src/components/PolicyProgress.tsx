import tracks from "../../data/policy-tracks.json";
import { getMunicipality } from "@/lib/municipalities";
import type { QuotedRecord } from "@/lib/loadCityTopic";

const link = "inline-flex min-h-11 items-center text-sm font-medium text-[#2A5298] underline underline-offset-4";
const summary = "min-h-11 cursor-pointer py-3 text-sm font-bold text-[#1B3A6B]";

export function ProgressLinks({ city }: { city:string }) {
  const list = tracks.filter(t => t.city === city);
  return list.length ? <div className="my-3 rounded-lg border border-[#CBD5E0] bg-white px-4 pt-3">
    <h2 className="border-l-4 border-[#F7C948] pl-2 font-bold text-[#1B3A6B]">議論のその後</h2>
    {list.map(t=><a key={t.key} className={link} href={"/"+city+"/minutes/topics/"+t.key+"#progress"}>{t.question} →</a>)}
  </div> : null;
}

export function PolicyProgress({city, topicKey, rows, today}:{today:string; city:string; topicKey:string; rows:QuotedRecord[]}) {
  const track = tracks.find(t => t.city===city && t.key===topicKey);
  const past = track && today>=track.reviewAfter;
  const related = tracks.filter(t => t.city!==city && t.key===topicKey);
  const recent = rows.filter((r,i)=>i===rows.findIndex(other=>r.date===other.date)).slice(0,4).reverse();
  const latest = rows[0]?.date;
  if(!track && recent.length<2) return null;
  return <section id="progress" className="mb-5 scroll-mt-24 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 sm:px-5">
    {track && <>
      <h2 className="border-l-4 border-[#F7C948] pl-3 text-lg font-bold text-[#1B3A6B]">{track.question}</h2>
      <div className="mt-3 rounded-lg bg-[#E8EEF7] p-3">
        <p className="text-sm font-semibold text-[#2A5298]">{past ? "確認当時の情報　" : ""}{track.status}</p>
        <p className="mt-1 leading-relaxed text-[#1A202C]">{track.answer}</p>
      </div>
      <p className="mt-2 text-sm text-[#4A5568]">資料確認 {track.checked}　{past ? "その後の状況は公式資料でご確認ください。" : "特定の質問と議決の因果関係は示していません。"}</p>
      <details open>
        <summary className={summary}>検討から決定までの経過と出典</summary>
        <ol className="ml-1 border-l-2 border-[#CBD5E0]">
          {track.events.map(event=><li key={event.date} className="relative pb-1 pl-4">
            <span aria-hidden className="absolute -left-[6px] top-1.5 size-2.5 rounded-full bg-[#2A5298]" />
            <p className="text-sm font-bold text-[#1B3A6B]"><time dateTime={event.date}>{event.date}</time>　{event.stage}</p>
            <p className="mt-1 text-sm leading-6 text-[#1A202C]">{event.text}</p>
            <div className="flex flex-wrap gap-x-5">{event.links.map(([title,url])=>
              <a className={link} key={url} href={url} target="_blank" rel="noopener noreferrer">{title} ↗</a>)}</div>
          </li>)}
        </ol>
      </details>
      {latest>(track.minutesThrough ?? track.checked) && <a href="#speeches" className={link}>経過に未反映の新しい発言があります ↓</a>}
      {related.map(t=><a key={t.city} href={"/"+t.city+"/minutes/topics/"+t.key+"#progress"} className={link}>{getMunicipality(t.city)?.name}の経過を読む →</a>)}
    </>}
    {recent.length>1 && <details className={track?"border-t border-[#E2E8F0]":""}>
      <summary className={summary}>同じ言葉が出た日の発言をたどる　直近 {latest}</summary>
      <p className="pb-2 text-sm text-[#4A5568]">このページの各日から最初の1件を抜粋（最大4日）。別の事業に関する発言も含みます。</p>
      <ol>{recent.map(r=><li key={r.date} className="border-t border-[#E2E8F0] py-2">
        <a className={link} href={r.sourceUrl || "/"+city+"/minutes/"+r.id+"/records/"+r.part+"#minute-"+r.schedule+"-"+r.minute}>{r.date}　{r.speaker}　{r.vote?"提案説明":r.kind} →</a>
        <p className="text-sm leading-6 text-[#1A202C]">{r.quote}</p>
      </li>)}</ol>
    </details>}
  </section>;
}
