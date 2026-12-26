import shimizu from "../../data/shimizu/meeting-facts.json";

type Meeting = (typeof shimizu)[number];
const collections = new Map([["shimizu", shimizu]]);

export function additionalMeetings(city: string, published: { council_id: number }[]) {
  const existing = new Set(published.map(item => item.council_id));
  return (collections.get(city) ?? []).filter(item => !existing.has(item.council_id));
}

function formatDay(iso: string, includeYear: boolean) {
  const [year, month, day] = iso.split("-").map(Number);
  return (includeYear ? `${year}年` : "") + `${month}月${day}日`;
}

// 本文の一覧・検索・詳細画面には混ぜない。公式サイトへの案内は文字のみ。
export function MeetingFacts({ rows }: { rows: Meeting[] }) {
  const days = new Set(rows.flatMap(row => row.dates)).size;
  return (
    <details id="meeting-facts" className="mb-5 rounded-xl border border-[#CBD5E0] bg-white px-4">
      <summary className="cursor-pointer py-3 font-bold text-[#1B3A6B]">
        開催日のみ掲載している会議
        <span className="ml-2 whitespace-nowrap text-sm font-normal tabular-nums text-[#4A5568]">
          {rows.length}会議・{days}日分
        </span>
      </summary>
      <p className="mb-3 text-sm leading-relaxed text-[#4A5568]">
        ここでは会議名、開催日、町が掲載した会議録のページ数を確認できます。本文はこのサイトの閲覧・検索の対象外です。
        北海道清水町のホームページで「清水町議会」を検索し、「本会議・予算審査特別委員会等会議録」から年と会議名を選んでください。
      </p>
      <ul className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
        {rows.map(row => (
          <li key={row.council_id} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-[#1B3A6B]">{row.name}</span>
              <span className="tabular-nums text-[#4A5568]">
                開催{row.dates.length}日・{row.schedule_count}ページ
              </span>
            </div>
            <p className="mt-1 leading-relaxed tabular-nums text-[#4A5568]">
              {row.dates.map((iso, i) => (
                <time key={iso} dateTime={iso} className="inline-block">
                  {formatDay(iso, i === 0)}{i + 1 < row.dates.length ? "、" : ""}
                </time>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
