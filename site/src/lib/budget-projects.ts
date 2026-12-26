import annual from "../../data/chitose/budget-projects/2026.json";
import minutes from "../../data/chitose/budget-projects/2026-minutes.json";
import fees from "../../data/chitose/budget-projects/2026-fees.json";
import tracking from "../../data/chitose/budget-projects/2026-tracking.json";

export type BudgetProject = {
  id: string;
  name: string;
  category: string;
  description: string;
  // 千円単位。未確認の前年度額を0円と扱わない。
  amount: number;
  previous: number | null;
  reason: string | null;
  scope: string;
  keywords: string[];
  sources: { label: string; url: string }[];
};

export type BudgetDiscussion = {
  query: string;
  items: { date: string; title: string; role: string; speaker: string; href: string }[];
};

type Source = BudgetProject["sources"][number];

export type BudgetYear = {
  year: number;
  budgetUrl: string;
  supplements: { number: number; vote: Source; explanation?: Source }[];
  settlementUrl?: string;
  vote?: Source;
  settlementVote?: Source;
};

// 追跡データは決算書の1円単位の支出済額を保つ。既存の当初予算一覧のみ千円単位。
export type BudgetRecord = {
  year: number;
  initialYen: number | null;
  amendments: {
    number: number;
    bill: number;
    kind: string;
    deltaYen: number | null;
    listedYen?: number;
    beforeYen?: number;
    afterYen?: number;
    note?: string;
    sources: Source[];
    vote?: Source;
  }[];
  settlement?: {
    year: number;
    spentYen: number;
    amendmentTotalYen?: number;
    finalBudgetYen?: number;
    carryoverYen?: number;
    incomingYen?: number;
    sourceType: string;
    sources: Source[];
    note?: string;
  };
};

export type BudgetCollection = {
  city: string;
  year: number;
  projects: BudgetProject[];
  links: Record<string, BudgetDiscussion>;
  fees?: typeof fees;
  tracking?: { years: BudgetYear[]; projects: Record<string, BudgetRecord[]> };
};

const collections: BudgetCollection[] = [{
  city: annual.city,
  year: annual.year,
  projects: annual.projects,
  links: annual.city === minutes.city && annual.year === minutes.year ? minutes.links : {},
  tracking: annual.city === tracking.city && annual.year === tracking.year && tracking.years.length ? tracking : undefined,
  fees: annual.city === fees.city && annual.year === fees.year && fees.groups.length ? fees : undefined,
}];

export function getBudgetProjects(city: string) {
  return collections.find(item => item.city === city && item.projects.length > 0);
}
