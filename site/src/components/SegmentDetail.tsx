import type { SegmentDetail as Segment } from "@/types/session";

export default function SegmentDetail({ detail }: { detail: Segment }) {
  return (
    <section>
      <h3 className="mb-2 font-bold text-[#1B3A6B]">質疑の概要（AI要約）</h3>
      <p>{detail.overview}</p>
      <div className="mt-3 divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
        {detail.topics.map((topic, i) => (
          <details key={i}>
            <summary className="min-h-11 cursor-pointer py-3 font-semibold text-[#2A5298]">
              {topic.theme}
            </summary>
            <p className="mb-2 text-sm text-[#4A5568]">{topic.summary}</p>
            {topic.qa.map((pair, j) => (
              <dl key={j} className="mb-4 border-l-2 border-[#F7C948] pl-3">
                <dt className="font-semibold text-[#1B3A6B]"><span className="mr-2 text-sm">質問</span>{pair.q}</dt>
                <dd className="mt-2"><span className="mr-2 text-sm font-semibold text-[#1B3A6B]">答弁</span>{pair.a}</dd>
              </dl>
            ))}
          </details>
        ))}
      </div>
    </section>
  );
}
