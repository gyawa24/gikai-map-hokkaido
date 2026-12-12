"use client";

import dynamic from "next/dynamic";
import type { SearchCity } from "./SearchControls";

const SearchClient = dynamic(() => import("@/components/SearchClient"), {
  ssr: false,
  loading: () => (
    <p role="status" className="rounded-lg border border-[#D8DEE8] bg-white p-5 text-[#4A5568]">
      検索を準備しています…
    </p>
  ),
});

export default function SearchClientLoader({ cities }: { cities: SearchCity[] }) {
  return <SearchClient cities={cities} />;
}
