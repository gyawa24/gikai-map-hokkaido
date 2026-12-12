import type { MinutesIndexItem } from "@/types/minutes";
import type { MinutesSource } from "@/lib/minutesSource";
import { minutesDateLabel } from "@/lib/minutesIndexPresentation";
import MinutesSourceLink from "./MinutesSourceLink";

export default function MinutesHeading({ name, cityName, japaneseYear, scheduleCount, scheduleUnit = "日程・資料", contentLabel, indexItem, officialSource }: {
  name: string;
  cityName: string;
  japaneseYear?: string;
  scheduleCount?: number;
  scheduleUnit?: "日程" | "資料" | "日程・資料";
  contentLabel?: string;
  indexItem?: MinutesIndexItem;
  officialSource?: MinutesSource | null;
}) {
  return (
    <section className="mb-4 border-b border-[#CBD5E0] pb-3">
      <h1 className="mb-2 text-2xl font-bold leading-snug text-[#1B3A6B]">{name}</h1>
      <p className="flex flex-wrap gap-x-4 text-sm tabular-nums text-[#4A5568]">
        <span>{cityName}議会</span>
        <span>{minutesDateLabel(indexItem ?? {})}</span>
        {japaneseYear && !name.includes("令和") && !name.includes("平成") && <span>{japaneseYear}</span>}
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 text-sm tabular-nums text-[#4A5568]">
        <span>{scheduleCount === undefined ? "収録範囲を確認中" : `${scheduleUnit} ${scheduleCount}件`}{contentLabel && ` · ${contentLabel}`}</span>
        {officialSource && <MinutesSourceLink source={officialSource} />}
      </div>
    </section>
  );
}
