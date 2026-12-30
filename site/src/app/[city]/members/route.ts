import { NextRequest, NextResponse } from "next/server";
import { getMunicipality } from "@/lib/municipalities";
import { hasCityCapability } from "@/lib/cityCapabilities";

// 旧一覧を開いた人も個人ページと同じ議員名簿に案内する。
export async function GET(request: NextRequest, {params}: {params: Promise<{city: string}>}) {
  const {city} = await params;
  if (!getMunicipality(city) || !hasCityCapability(city, "members")) {
    return new Response(null, { status: 404, headers: { "X-Robots-Tag": "noindex" } });
  }
  const target = request.nextUrl.clone();
  target.pathname = "/" + city;
  target.hash = "members";
  return NextResponse.redirect(target, 308);
}
