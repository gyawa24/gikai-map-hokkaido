import catalog from "../../data/_record-pages.json";
import { getMunicipality } from "./municipalities";
import { hasCityCapability } from "./cityCapabilities";

type CatalogEntry = { count:number; dates:[number,string][] };

export function getRecordCatalog(city:string, id:string): CatalogEntry | null {
  const m = getMunicipality(city);
  if (!m || m.minutes_access === "restricted" || m.system !== "dnp"
    || !hasCityCapability(city, "minutes") || !/^[1-9]\d{0,12}$/.test(id)) return null;
  const entries = catalog as unknown as Record<string, CatalogEntry>;
  return entries[city + "/" + id] ?? null;
}
