import { MaterialDirectory } from "@/components/CouncilMaterials";
import { buildPageMetadata } from "@/lib/metadata";

export const metadata = buildPageMetadata({
  title: "議会だより",
  description: "北海道の議会ごとに議会だよりの発行号と公式PDFを確認できます。",
  path: "/newsletter",
});

export default function NewsletterPage() {
  return <MaterialDirectory kind="newsletter" />;
}
