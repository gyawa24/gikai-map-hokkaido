import index from "../../data/_speaker-days.json";
import { getCityCapability } from "./cityCapabilities";
import { getMunicipality } from "./municipalities";
import { speakerSource } from "./speakerConfig.mjs";

type Day = {id:number; meeting:string; schedule:number; date:string; url:string; count:number};
const directory: Record<string, Day[]> = index;

export function speakerDirectory(city: string) {
  const source = speakerSource(getMunicipality(city));
  const days = Object.hasOwn(directory, city) ? directory[city] : undefined;
  if (!source || !days?.length || getCityCapability(city).paths.minutes !== "minutes/index.json") return null;
  return {source, days};
}
