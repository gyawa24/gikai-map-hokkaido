import CityHeader from "./CityHeader";
import { getMunicipalities } from "@/lib/municipalities";
import { getCityCapability, type CityCapabilityKey } from "@/lib/cityCapabilities";

const sections = ["members", "minutes", "themes", "budgets", "decisions", "sessions"] as const satisfies readonly CityCapabilityKey[];
export type CitySection = typeof sections[number];
export type CityNavConfig = { name: string; sections: CitySection[] };

export default function CityHeaderServer() {
  const allCityNavs = Object.fromEntries(getMunicipalities().filter(m => m.active).map(m => {
    const { capabilities } = getCityCapability(m.slug);
    return [m.slug, { name: m.council_name, sections: sections.filter(key => capabilities[key]) }];
  }));
  return <CityHeader allCityNavs={allCityNavs} />;
}
