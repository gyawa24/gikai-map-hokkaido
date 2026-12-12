import { MaterialDirectory } from "@/components/CouncilMaterials";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata = buildPageMetadata({
  title: "行事予定",
  description: "北海道の議会ごとに議会の開催日程や行事予定の資料を確認できます。",
  path: "/schedule",
});

export default function SchedulePage() {
  return <MaterialDirectory kind="schedule" />;
}
