"use client";

import { useState } from "react";
import Link from "next/link";
import { emptyRosterFilters, factionName, filterRoster, rolesOf, uniqueSeat, type RosterFilters, type RosterMember } from "@/lib/memberRoster";
import MemberPortrait from "./MemberPortrait";

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2A5298]";
const field = `min-h-11 w-full min-w-0 rounded-lg border border-[#CBD5E0] bg-white px-3 text-base text-[#1A202C] ${focus}`;

function labels(values: (string | undefined)[]) {
  return [...new Set(values.filter((item): item is string => !!item))].sort((a, b) => a.localeCompare(b, "ja"));
}

function RosterEntry({ member, href, hasActivity, pending }: {
  pending: boolean;
  member: RosterMember;
  href: string | null;
  hasActivity: boolean;
}) {
  const { roles, committees } = rolesOf(member);
  const affiliation = factionName(member);
  const bio = (
    <>
      {!pending && <MemberPortrait member={member} />}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline gap-x-2 text-[#1B3A6B]">
          <h3 className="text-lg font-bold">{member.name}</h3>
          <span className="text-sm tabular-nums text-[#4A5568]">{pending ? "過去の記録" : href ? `${member.seat_number}番` : "議席番号未確認"}</span>
        </div>
        {member.furigana && <p className="text-sm text-[#4A5568]">{member.furigana}</p>}
        {!pending && <div className="mt-1 space-y-0.5 text-sm leading-relaxed text-[#4A5568]">
          {member.district && <p>選挙区　{member.district}</p>}
          {affiliation && <p>会派　{affiliation}</p>}
          {member.party && member.party !== affiliation && <p>政党　{member.party}</p>}
          {roles.length > 0 && <p>役職　{roles.join("、")}</p>}
          {committees.length > 0 && <p>委員会　{committees.join("、")}</p>}
        </div>}
      </div>
      {href && <span className="self-center text-lg text-[#2A5298]" aria-hidden="true">›</span>}
    </>
  );
  return (
    <li className="flex min-w-0 flex-col rounded-xl border border-[#CBD5E0] bg-white">
      {href ? (
        <Link href={href} prefetch={false} className={`flex flex-1 items-start gap-3 rounded-xl p-4 transition-colors hover:bg-[#F4F6F9] ${focus}`}>
          {bio}
        </Link>
      ) : <div className="flex items-start gap-3 p-4">{bio}</div>}
      {href && hasActivity && (
        <Link href={`${href}#activity`} prefetch={false} aria-label={`${member.name}議員の質問・質疑の記録`}
          className={`flex min-h-11 items-center justify-between rounded-b-xl border-t border-[#E2E8F0] px-4 text-sm font-medium text-[#2A5298] transition-colors hover:bg-[#E8EEF7] ${focus}`}>
          質問・質疑の記録 <span aria-hidden="true">→</span>
        </Link>
      )}
    </li>
  );
}

export default function MemberList({ members, activity, memberHrefBase, pending = [] }: {
  pending?: string[];
  members: RosterMember[];
  activity: string[];
  memberHrefBase: string;
}) {
  const [filters, setFilters] = useState<RosterFilters>(emptyRosterFilters);
  const parties = labels(members.map(member => member.party));
  const factions = labels(members.map(factionName));
  const filtered = filterRoster(members, filters);
  const hasFilter = filters.keyword || filters.faction || filters.party || filters.order !== "seat";
  const criteria = [filters.faction, filters.party, filters.order === "kana" ? "五十音順" : filters.order === "party" ? "政党順" : ""].filter(Boolean);
  return (
    <div>
      <div className="mb-3 grid grid-cols-[1fr_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" data-no-print="true">
        <label className="min-w-0">
          <span className="sr-only">議員名、ふりがな、会派、委員会で絞り込む</span>
          <input type="search" value={filters.keyword} placeholder="氏名、ふりがな、委員会など"
            onChange={event => setFilters({ ...filters, keyword: event.target.value })}
            className={`${field} placeholder:text-[#576980]`} />
        </label>
        <p role="status" className="flex min-h-11 items-center text-sm tabular-nums text-[#4A5568] sm:order-last">
          {filtered.length === members.length ? `${members.length}名` : `${filtered.length} / ${members.length}名`}
        </p>
        <details className="col-span-2 min-w-0 sm:col-span-1">
          <summary className={`min-h-11 cursor-pointer rounded-lg border border-[#CBD5E0] bg-white px-3 py-2 text-sm font-semibold leading-7 text-[#1B3A6B] hover:bg-[#E8EEF7] ${focus}`}>
            絞り込み・並び替え{criteria.length > 0 && <span className="ml-2 font-normal">{criteria.join(" / ")}</span>}
          </summary>
          <div className="mt-2 grid min-w-0 gap-2 rounded-lg border border-[#CBD5E0] bg-white p-3 text-sm text-[#4A5568]">
            {factions.length > 0 && <label className="min-w-0">会派
              <select value={filters.faction} className={field} onChange={event => setFilters({ ...filters, faction: event.target.value })}>
                <option value="">すべての会派</option>
                {factions.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>}
            {parties.length > 0 && <label className="min-w-0">政党
              <select value={filters.party} className={field} onChange={event => setFilters({ ...filters, party: event.target.value })}>
                <option value="">すべての政党</option>
                {parties.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>}
            <label className="min-w-0">並び順
              <select value={filters.order} className={field} onChange={event => setFilters({ ...filters, order: event.target.value as RosterFilters["order"] })}>
                <option value="seat">議席番号順</option>
                <option value="kana">五十音順</option>
                {parties.length > 0 && <option value="party">政党順</option>}
              </select>
            </label>
          </div>
        </details>
      </div>
      {hasFilter && (
        <button type="button" onClick={() => setFilters(emptyRosterFilters)}
          className={`mb-2 min-h-11 text-sm text-[#2A5298] underline underline-offset-4 ${focus}`}>
          条件をリセット
        </button>
      )}
      {filtered.length ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(member => (
            <RosterEntry key={`${member.seat_number}-${member.name}`} member={member}
              href={uniqueSeat(members, member.seat_number) ? `${memberHrefBase}/${member.seat_number}` : null}
              pending={pending.includes(member.name.replace(/\s/g, ""))}
              hasActivity={activity.includes(member.name.replace(/\s/g, ""))} />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-[#CBD5E0] bg-white p-5 text-center text-[#4A5568]">条件に合う議員が見つかりません。氏名の一部でも検索できます。</p>
      )}
    </div>
  );
}
