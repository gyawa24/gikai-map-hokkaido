import { MaterialDirectory } from "@/components/CouncilMaterials";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata = buildPageMetadata({
  title: "議決結果",
  description: "北海道の議会ごとに議案ごとの採決結果と議会の公式資料を確認できます。",
  path: "/decisions",
});

export default function DecisionsPage() {
  return <MaterialDirectory kind="decisions" />;
}
