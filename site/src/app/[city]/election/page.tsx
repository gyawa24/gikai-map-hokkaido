import { MaterialHeading, SourceLink } from "@/components/CouncilMaterials";
import { readCityJson } from "@/lib/cityData";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("election");
}

type Candidate = {
  name: string;
  furigana: string;
  party?: string;
  votes?: number;
  result: string;
  note?: string;
};

type ElectionData = {
  election_date: string;
  election_name: string;
  city: string;
  seats: number;
  total_candidates: number;
  turnout?: number;
  source?: string;
  candidates: Candidate[];
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const municipality = getMunicipality(city);
  const cityName = municipality?.name ?? city;
  return buildPageMetadata({
    title: `選挙結果 - ${cityName}`,
    description: `${cityName}議会議員選挙の結果（得票数・当落）を掲載しています。`,
    path: `/${city}/election`,
  });
}

export default async function CityElectionPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "election")) notFound();

  const data = readCityJson<ElectionData>(city, "election.json");
  const date = data?.election_date.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, "$1年$2月$3日");

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title="選挙結果">
        {data?.election_name ?? "選挙結果を準備しています。"}
      </MaterialHeading>
      {data && (
        <>
          <dl className="mb-5 grid grid-cols-2 gap-4 rounded-xl border border-[#CBD5E0] bg-white p-4 tabular-nums sm:grid-cols-[1.5fr_1fr_1fr_1fr]">
            {[
              ["執行日", date],
              ["定数", `${data.seats}名`],
              ["立候補者数", `${data.total_candidates}名`],
              ["投票率", data.turnout != null ? `${data.turnout.toFixed(2)}%` : "記載なし"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-[#4A5568]">{label}</dt>
                <dd className="font-bold text-[#1B3A6B]">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
            <h2 className="text-lg font-bold text-[#1B3A6B]">候補者別の結果</h2>
            {data.source && <SourceLink href={data.source}>{data.city}選挙管理委員会</SourceLink>}
          </div>
          <div className="overflow-hidden rounded-xl border border-[#CBD5E0] bg-white">
            <table className="w-full text-left">
              <thead className="bg-[#E8EEF7] text-sm text-[#1B3A6B]">
                <tr>
                  <th scope="col" className="w-16 px-2 py-3 text-center">当落</th>
                  <th scope="col" className="px-1 py-3">候補者・所属</th>
                  <th scope="col" className="px-3 py-3 text-right">得票数（票）</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.candidates.map((candidate, index) => (
                  <tr key={index}>
                    <td className="text-center">
                      <span className={`inline-block rounded px-2 py-0.5 text-sm ${candidate.result === "当選" ? "bg-[#1B3A6B] text-white" : "bg-[#F4F6F9] text-[#4A5568]"}`}>
                        {candidate.result}
                      </span>
                    </td>
                    <th scope="row" className="px-1 py-3 font-normal">
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-semibold">{candidate.name}</span>
                        <span className="text-sm text-[#4A5568]">{candidate.furigana}</span>
                      </div>
                      {candidate.party && <div className="text-sm text-[#4A5568]">{candidate.party}</div>}
                    </th>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                      {candidate.votes == null ? "―" : candidate.votes.toLocaleString("ja-JP", { minimumFractionDigits: Number.isInteger(candidate.votes) ? 0 : 3 })}
                      {candidate.note && <div className="text-sm text-[#4A5568]">{candidate.note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
