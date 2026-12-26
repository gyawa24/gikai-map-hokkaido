import annual from "../../data/chitose/budget-projects/2026.json";
import minutes from "../../data/chitose/budget-projects/2026-minutes.json";
import fees from "../../data/chitose/budget-projects/2026-fees.json";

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

export type BudgetCollection = {
  city: string;
  year: number;
  projects: BudgetProject[];
  links: Record<string, BudgetDiscussion>;
  fees?: typeof fees;
};

const collections: BudgetCollection[] = [{
  city: annual.city,
  year: annual.year,
  projects: annual.projects,
  links: annual.city === minutes.city && annual.year === minutes.year ? minutes.links : {},
  fees: annual.city === fees.city && annual.year === fees.year && fees.groups.length ? fees : undefined,
}];

export function getBudgetProjects(city: string) {
  return collections.find(item => item.city === city && item.projects.length > 0);
}
