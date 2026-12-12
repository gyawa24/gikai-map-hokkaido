"use client";

import { useState } from "react";
import type { Member } from "@/types/member";

export default function MemberPortrait({ member, large = false }: { member: Pick<Member, "name" | "photo_url">; large?: boolean }) {
  const [failed, setFailed] = useState<string>();
  if (!member.photo_url || failed === member.photo_url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={member.photo_url} alt={`${member.name}議員`} loading="lazy" decoding="async"
      width={large ? 96 : 60} height={large ? 128 : 80}
      onError={() => setFailed(member.photo_url)}
      className={`shrink-0 rounded-lg border border-[#E2E8F0] object-cover object-top ${large ? "h-24 w-[72px] sm:h-32 sm:w-24" : "h-20 w-[60px]"}`} />
  );
}
