import Link from "next/link";
import AIDisclaimer from "@/components/AIDisclaimer";
import { safeMinutesSourceUrl } from "@/lib/minutesSource";
import type { MemberActivity, MemberActivitySession } from "@/types/member";
import HistoryFilter from "./HistoryFilter";

type SearchScope = { city: string; cityName: string; memberName: string };
type Props = SearchScope & {
  activity: MemberActivity;
  canonicalThemes: string[];
  leadership: string[];
};

const kinds = {
  general_question: "一般質問",
  representative_question: "代表質問",
  committee_question: "委員会質疑",
  plenary_question: "本会議質疑",
  other_question: "その他の質問・質疑",
};
const focus = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";
const textLink = `inline-flex min-h-11 items-center text-sm font-medium text-[#2A5298] underline decoration-[#CBD5E0] underline-offset-4 hover:text-[#1B3A6B] hover:decoration-current ${focus}`;
const toggle = `min-h-11 cursor-pointer py-3 text-sm font-semibold text-[#2A5298] hover:text-[#1B3A6B] ${focus}`;

function TopicLinks({ topics, scope }: { topics: string[]; scope: SearchScope }) {
  const { city, cityName, memberName } = scope;
  return (
    <form action="/search" method="get" className="flex flex-wrap items-center gap-x-4 text-sm text-[#4A5568]">
      <span>原文の語句で検索</span>
      <input type="hidden" name="city" value={city} />
      <input type="hidden" name="cityName" value={cityName} />
      {[...new Set(topics)].map(topic => (
        <button key={topic} type="submit" name="q"
          value={memberName.replace(/\s/g, "") + " " + topic} className={textLink + " cursor-pointer text-left"}>
          {topic}
        </button>
      ))}
    </form>
  );
}

function recordLink(city: string, item: MemberActivitySession) {
  if (!item.record_id) return null;
  const href = item.href?.trim();
  if (item.source_status === "preliminary") {
    if (!href?.startsWith(`/${city}/sessions/`) || !/^[-\w]+(?:#seg-\d+)?$/u.test(href.split("/").slice(3).join("/"))) return null;
    return { href, label: "動画速報を見る" };
  }
  if (item.source_status !== "official" || !(item.council_id > 0)) return null;
  const meeting = `/${city}/minutes/${item.council_id}`;
  if (!href || href === meeting) return { href: meeting, label: "会議録を開く" };
  if (!href.startsWith(meeting) || !/^#minute-\d+-\d+$/u.test(href.slice(meeting.length))) return null;
  return { href, label: "会議録の該当箇所を見る" };
}

function RecordEntry({ item, scope, kind, source }: {
  item: MemberActivitySession; scope: SearchScope; kind: string; source: string;
}) {
  const record = recordLink(scope.city, item);
  const officialUrl = safeMinutesSourceUrl(item.source_url);
  const preliminary = item.source_status === "preliminary";
  const dates = item.dates?.length ? item.dates : item.date ? [item.date] : [];
  const generated = item.generated_topics?.length ? item.generated_topics : item.summary_topics;
  return (
    <article className="text-sm leading-relaxed text-[#4A5568]">
      <div className="flex flex-wrap items-center gap-x-3">
        <span className="font-semibold text-[#1B3A6B]">{kind}</span>
        <span className={preliminary ? "font-semibold text-[#78451F]" : undefined}>{source}</span>
        <div className="flex flex-wrap gap-x-2 tabular-nums sm:ml-auto">
          {dates.map(date => <time key={date} dateTime={date}>{date.replace(/-/g, "/")}</time>)}
        </div>
      </div>
      <h3 className="mt-1 text-base font-bold text-[#1A202C]">{item.session}</h3>
      {item.agenda_title && ![item.session, kind, "一般質問", "代表質問"].includes(item.agenda_title) && <p>{item.agenda_title}</p>}
      {item.start_time && <p className="tabular-nums">動画内の位置　{item.start_time}〜{item.end_time}</p>}
      {item.source_note && <p className="mt-1 text-[#78451F]">{item.source_note}</p>}
      <div className="flex flex-wrap items-center gap-x-5">
        {record && <Link href={record.href} prefetch={false} className={textLink}>{record.label} →</Link>}
        {officialUrl && (
          <a href={officialUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
            {preliminary ? "公式動画" : officialUrl.includes("MinuteBrowse") ? "公式会議録の一覧・検索" : "公式資料"} ↗
          </a>
        )}
        {!record && !officialUrl && <span>原典の掲載先を確認中です。</span>}
      </div>
      {!!item.canonical_topics?.length && <TopicLinks topics={item.canonical_topics} scope={scope} />}
      {(item.overview || generated?.length || item.topic_details?.length || item.topics?.length) ? (
        <details className="border-t border-[#E2E8F0]">
          <summary className={toggle}>{item.topic_details?.length ? "AIによる質問・答弁の要約" : "自動抽出した項目"}（要原文確認）</summary>
          <div className="space-y-2 pb-3">
            {item.overview && <p>{item.overview}</p>}
            {!!generated?.length && <p>整理テーマ　{generated.join("、")}</p>}
            {item.topic_details?.map(({ title, summary, qa }, index) => (
              <div className="space-y-2" key={index}>
                <h4 className="font-semibold text-[#1B3A6B]">{title}</h4>
                {summary && <p>{summary}</p>}
                {qa?.map(({ question, answer }, qaIndex) => (
                  <dl key={qaIndex} className="space-y-1 border-l-2 border-[#CBD5E0] pl-3">
                    <dt className="font-medium text-[#1A202C]">質問　{question}</dt>
                    <dd>答弁　{answer}</dd>
                  </dl>
                ))}
              </div>
            ))}
            {!!item.topics?.length && <ul className="list-disc pl-5">{item.topics.map((topic, index) => <li key={index}>{topic}</li>)}</ul>}
          </div>
        </details>
      ) : null}
    </article>
  );
}

export default function MemberHistory({ activity, canonicalThemes, leadership, ...scope }: Props) {
  const sessions = [...activity.sessions].sort((a, b) => (b.date ?? b.year).localeCompare(a.date ?? a.year));
  const rows = sessions.map((item, index) => {
    const year = item.date?.slice(0, 4) || item.year;
    const kind = item.question_kind ? kinds[item.question_kind] : "種別未分類";
    const source = item.source_status === "official" ? "公式会議録" : item.source_status === "preliminary" ? "動画速報" : "出典確認中";
    return {
      id: item.record_id || String(index),
      year: year ? `${year}年` : "年不明",
      kind, source,
      content: <RecordEntry item={item} scope={scope} kind={kind} source={source} />,
    };
  });
  const preliminary = (activity.preliminary_session_count ?? 0) > 0;
  return (
    <>
      <div className="mb-3 rounded-xl border border-[#CBD5E0] bg-white px-4 pt-4 pb-2 text-sm leading-relaxed text-[#4A5568] sm:px-6">
        {leadership.length > 0 && <p className="mb-2">役職は{leadership.join("・")}です。議長・副議長は一般質問の機会が限られる場合があります。</p>}
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-base font-semibold tabular-nums text-[#1B3A6B]">
          {activity.official_session_count != null && <span>公式会議録　{activity.official_session_count}件</span>}
          {preliminary && <span className="text-[#78451F]">動画速報　{activity.preliminary_session_count}件</span>}
        </div>
        <p className="mt-1">当サイトで収録・分類した範囲の件数です。発言回数や議員活動全体を示すものではありません。</p>
        {preliminary && <p>動画速報は公式動画の字幕から作成した暫定記録です。</p>}
        <details className="mt-1">
          <summary className={toggle}>質問種別の内訳と数え方</summary>
          <dl className="mb-2 flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
            {Object.entries(kinds).map(([key, label]) => {
              const value = activity[`${key as keyof typeof kinds}_count` as const];
              return value != null && <div key={key} className="flex gap-2"><dt>{label}</dt><dd>{value}件</dd></div>;
            })}
          </dl>
          <p>一般質問・代表質問は質問枠ごと、委員会は会議ごと、本会議の質疑は議案・款ごとの質疑への参加を数えています。同じ会議で複数件になる場合があります。</p>
        </details>
        {(canonicalThemes.length > 0 || !!activity.generated_topics?.length) && (
          <details>
            <summary className={toggle}>原文の語句とAIによる整理テーマ</summary>
            {canonicalThemes.length > 0 && <TopicLinks topics={canonicalThemes} scope={scope} />}
            {!!activity.generated_topics?.length && <p>AIによる整理テーマ　{activity.generated_topics.join("、")}</p>}
          </details>
        )}
        <div className="flex flex-wrap gap-x-5">
          <Link href="/methodology" className={textLink}>集計方法</Link>
          <Link href="/terms#correction-request" className={textLink}>訂正のご依頼</Link>
        </div>
      </div>
      <AIDisclaimer sourceLabel={preliminary ? "公式会議録・公式動画" : "公式会議録"} />
      <HistoryFilter rows={rows} />
    </>
  );
}
