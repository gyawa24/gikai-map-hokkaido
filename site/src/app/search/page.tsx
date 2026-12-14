import { buildPageMetadata } from "@/lib/metadata";
import { getMunicipalities } from "@/lib/municipalities";
import { hasCityCapability } from "@/lib/cityCapabilities";
import { getCityTopics } from "@/lib/cityTopics";
import { searchTopicCounts } from "@/lib/searchTopic.mjs";
import { buildBreadcrumbList } from "@/lib/structuredData";
import JsonLd from "@/components/JsonLd";
import SearchClientLoader from "@/components/SearchClientLoader";

export const metadata = buildPageMetadata({
  title: "議会記録・議員を検索",
  description: "北海道内の議事録、議決結果、会議録速報や議員を、自治体・キーワードから探せます。",
  path: "/search",
});

export const dynamic = "force-static";

export default function SearchPage() {
  const breadcrumb = buildBreadcrumbList([
    { name: "地方議会ドットコム", path: "/" },
    { name: "議会記録・議員を検索", path: "/search" },
  ]);
  const cities = getMunicipalities()
    .filter((city) => city.active)
    .sort((a, b) => a.furigana.localeCompare(b.furigana, "ja"))
    .map(({ slug, name, council_name }) => ({
      slug,
      name,
      council: council_name,
      hasMinutes: hasCityCapability(slug, "minutes"),
      ...searchTopicCounts(getCityTopics(slug)),
    }));

  return (
    <div className="mx-auto max-w-3xl">
      <JsonLd data={breadcrumb} />
      <SearchClientLoader cities={cities} />
    </div>
  );
}
