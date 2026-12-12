import { compactForSearch } from "@/lib/searchNormalization.mjs";
import { extractFactionLeadershipLabels } from "@/lib/memberRoles.mjs";
import type { Member } from "@/types/member";

export type RosterMember = Member & { district?: string; source_url?: string; source_pdf?: string };

export function uniqueSeat(members: Member[], seat: number) {
  return Number.isSafeInteger(seat) && seat > 0 && members.filter(m => m.seat_number === seat).length === 1;
}

export function factionName(member: Member) {
  return /^(?:副)?議長$/u.test(member.faction?.trim()) ? "" : member.faction;
}

export function rolesOf(member: Member) {
  const committees = member.committees.filter(label => !/^(?:副)?議長$/u.test(label.replace(/\s/g, "")));
  const labels = new Set(committees.map(label => label.replace(/\s/g, "")));
  const leadership = member.faction?.match(/(?:^|[/／]\s*)((?:副)?議長)$/u)?.[1];
  const raw = [
    member.role, member.title, member.position, leadership,
    ...(member.roles ?? []), ...(member.positions ?? []), ...(member.roles_all ?? []),
    ...(member.extra_roles ?? []), ...(member.other_posts ?? []),
    ...extractFactionLeadershipLabels(member.faction),
    ...member.committees.filter(value => /^(?:副)?議長$/u.test(value.replace(/\s/g, ""))),
  ];
  const roles = raw.flatMap(value => {
    const trimmed = String(value ?? "").trim();
    const compact = trimmed.replace(/\s/g, "");
    if (!trimmed || compact === "議員" || labels.has(compact)) return [];
    return [/^(?:副)?議長$/u.test(compact) ? compact : trimmed];
  });
  return { committees, roles: [...new Set(roles)] };
}

export type RosterFilters = {
  keyword: string;
  party: string;
  faction: string;
  order: "seat" | "kana" | "party";
};

export const emptyRosterFilters: RosterFilters = { keyword: "", party: "", faction: "", order: "seat" };

export function filterRoster(members: RosterMember[], filters: RosterFilters) {
  const terms = filters.keyword.split(/\s+/).map(compactForSearch).filter(Boolean);
  const rows = members.filter(member => {
    if (filters.party && member.party !== filters.party) return false;
    if (filters.faction && factionName(member) !== filters.faction) return false;
    if (!terms.length) return true;
    const values = [member.name, member.furigana, member.district, member.party, member.faction,
      ...rolesOf(member).roles, ...member.committees].filter((item): item is string => !!item).map(compactForSearch);
    return terms.every(term => values.some(value => value.includes(term)));
  });
  const byTitle = (left = "", right = "") => {
    if (!left || !right) return Number(!left) - Number(!right);
    return left.localeCompare(right, "ja");
  };
  const seat = (member: Member) => member.seat_number > 0 ? member.seat_number : Number.MAX_SAFE_INTEGER;
  return rows.sort((a, b) => {
    const comparison = filters.order === "kana" ? byTitle(a.furigana, b.furigana)
      : filters.order === "party" ? byTitle(a.party, b.party) : 0;
    return comparison || seat(a) - seat(b);
  });
}
