import { MaterialHeading } from "@/components/CouncilMaterials";
import { readCityJson } from "@/lib/cityData";
import AIDisclaimer from "@/components/AIDisclaimer";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getMunicipality } from "@/lib/municipalities";
import { buildPageMetadata } from "@/lib/metadata";
import { getCapabilityCityStaticParams } from "@/lib/staticCityParams";

export const dynamicParams = false;

export function generateStaticParams() {
  return getCapabilityCityStaticParams("plan");
}

type Policy = { id: number; title: string };
type BasicGoal = { id: number; title: string; policies: Policy[] };
type BasicStrategy = { id: number; title: string };
type Project = { id: number; title: string; theme: string };
type PopulationVision = {
  name: string;
  period: { start: string; end: string };
  note?: string;
  basic_strategies: BasicStrategy[];
  projects: Project[];
};
type ComprehensivePlan = {
  name: string;
  future_vision: string;
  period: { start: number; end: number };
  basic_goals: BasicGoal[];
  population_vision?: PopulationVision;
};

type GoalActivity = {
  member_count: number;
  topic_count: number;
  topics: { topic: string; member: string }[];
};
type PlanActivity = {
  goals: Record<string, GoalActivity>;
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
    title: `総合計画 - ${cityName}議会`,
    description: `${cityName}の総合計画・基本目標と施策一覧を、議会での議論とあわせて確認できます。`,
    path: `/${city}/plan`,
  });
}

export default async function CityPlanPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const municipality = getMunicipality(city);
  if (!municipality || !hasCityCapability(city, "plan")) notFound();

  const plan = readCityJson<ComprehensivePlan>(city, "comprehensive_plan.json");
  const activity = readCityJson<PlanActivity>(city, "plan_activity.json");
  const vision = plan?.population_vision;
  const searchUrl = (q: string) => `/search?${new URLSearchParams({ q, city, cityName: municipality.name })}`;

  return (
    <div className="mx-auto max-w-3xl">
      <MaterialHeading municipality={municipality} title={plan?.name ?? "総合計画"}>
        {plan ? `${plan.period.start}年〜${plan.period.end}年` : "総合計画を準備しています。"}
      </MaterialHeading>
      {plan && (
        <>
          <div className="mb-6 border-l-4 border-[#F7C948] bg-white px-5 py-4">
            <h2 className="text-sm text-[#4A5568]">将来像</h2>
            <p className="text-lg font-bold text-[#1B3A6B]">{plan.future_vision}</p>
          </div>
          {activity && (
            <div className="mb-4">
              <AIDisclaimer sourceLabel="議事録原文" />
              {hasCityCapability(city, "minutes") && (
                <Link href={`/${city}/minutes`} className="inline-flex min-h-11 items-center text-sm font-semibold text-[#2A5298] hover:underline">
                  議事録原文を探す →
                </Link>
              )}
            </div>
          )}
          <section className="mb-6">
            <h2 className="mb-3 text-lg font-bold text-[#1B3A6B]">基本目標と施策</h2>
            <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#CBD5E0] bg-white">
              {plan.basic_goals.map((goal) => {
                const related = activity?.goals[String(goal.id)];
                return (
                  <details key={goal.id} className="group">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 text-[#1B3A6B] hover:bg-[#F4F6F9]">
                      <span className="font-bold tabular-nums">{goal.id}</span>
                      <span className="flex-1">
                        <span className="block font-semibold">{goal.title}</span>
                        <span className="text-sm text-[#4A5568]">{goal.policies.length}施策{related && ` ・ 関連テーマ候補 ${related.topic_count}件`}</span>
                      </span>
                      <span className="text-xl group-open:rotate-45" aria-hidden="true">＋</span>
                    </summary>
                    <div className="px-4 pb-4 sm:px-6">
                      <ul className="border-t border-[#E2E8F0] pt-2">
                        {goal.policies.map((policy) => (
                          <li key={policy.id} className="flex gap-3 py-1">
                            <span className="w-6 shrink-0 text-right tabular-nums text-[#4A5568]">{policy.id}</span>
                            <span>{policy.title}</span>
                          </li>
                        ))}
                      </ul>
                      {related && related.topics.length > 0 && (
                        <details className="mt-3 rounded-lg bg-[#F4F6F9] px-3 text-sm">
                          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-[#1B3A6B]">
                            関連テーマの例（自動分類・議員{related.member_count}名分）
                          </summary>
                          <ul className="divide-y divide-[#E2E8F0]">
                            {related.topics.map(({ topic, member }, index) => (
                              <li key={index}>
                                <Link prefetch={false} href={searchUrl(topic)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-2 text-[#2A5298] hover:underline">
                                  <span>{topic}</span><span className="text-[#4A5568]">{member}</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      <Link href={searchUrl(goal.title)} prefetch={false} className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-[#2A5298] hover:underline">
                        この目標名で議会を検索 →
                      </Link>
                    </div>
                  </details>
                );
              })}
            </div>
          </section>
        </>
      )}
      {vision && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-[#1B3A6B]">人口ビジョン・総合戦略</h2>
          <div className="rounded-xl border border-[#CBD5E0] bg-white p-5">
            <h3 className="font-semibold">{vision.name}</h3>
            <p className="mt-1 text-sm text-[#4A5568]">
              {vision.period.start.replace("-", "年")}月〜{vision.period.end.replace("-", "年")}月
            </p>
            {vision.note && <p className="mt-1 text-sm text-[#4A5568]">{vision.note}</p>}
            <h4 className="mt-5 mb-2 font-bold text-[#1B3A6B]">基本戦略</h4>
            <ul className="list-disc pl-5">
              {vision.basic_strategies.map((strategy) => <li key={strategy.id}>{strategy.title}</li>)}
            </ul>
            {vision.projects.length > 0 && (
              <details className="mt-3 border-t border-[#E2E8F0]">
                <summary className="min-h-11 cursor-pointer pt-3 font-semibold text-[#1B3A6B]">プロジェクト（{vision.projects.length}件）</summary>
                <ul className="list-disc pl-5">{vision.projects.map((project) => <li key={project.id}>{project.title}</li>)}</ul>
              </details>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
