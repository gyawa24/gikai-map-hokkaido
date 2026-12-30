import Link from "next/link";
import { getMunicipalities } from "@/lib/municipalities";
import { getNews } from "@/lib/news";
import { getCityCapability } from "@/lib/cityCapabilities";
import { buildPageMetadata } from "@/lib/metadata";
import HomeMunicipalityExplorer, { HomeSearch } from "@/components/HomeMunicipalityExplorer";
import "./home.css";

export const metadata = buildPageMetadata({
  title: "北海道の市町村議会・議事録検索",
  description: "北海道の市町村議会と道議会で何が話されたのか、議事録・議決結果・議員名を検索できます。市町村名やふりがなからお住まいの地域の議会を選べます。",
  path: "/",
});

export const revalidate = 86400;

export default function HomePage() {
  const municipalities = getMunicipalities().filter(m => m.active);
  const councils = municipalities.map(m => {
    const { capabilities: c } = getCityCapability(m.slug);
    const materials = [
      c.members && "議員",
      c.minutes && (m.minutes_access === "restricted" ? "議事録は公式サイトへ" : "議事録"),
      c.decisions && "議決",
      c.budgets && "予算",
      c.sessions && "速報",
    ].filter(Boolean).join("・");
    return {
      slug: m.slug, name: m.name, reading: m.furigana, title: m.council_name, region: m.region,
      prefecture: m.level === "prefecture", materials: materials || "掲載準備中",
    };
  }).sort((a,b) => Number(b.prefecture) - Number(a.prefecture) || a.reading.localeCompare(b.reading, "ja"));
  const localCount = councils.filter(c => !c.prefecture).length;
  const news = getNews().slice(0,2);
  return (
    <div className="front-page">
      <section className="front-hero" aria-labelledby="portal-title">
        <div className="front-content">
          <p className="front-kicker">北海道の{localCount}市町村と道議会</p>
          <h1 id="portal-title">議会で何が話された？</h1>
          <p className="front-lead">議事録・議決結果・議員をまとめて探せます。</p>
          <HomeSearch councils={councils}/>
        </div>
      </section>
      <div className="front-directory">
        <HomeMunicipalityExplorer councils={councils}/>
        <div className="front-secondary">
          <div>
            <h2>資料から探す</h2>
            <nav aria-label="資料から探す">
              {[["議会の発言を比較","/compare"],["議決結果","/decisions"],["予算書","/sources?type=budgets"],["議会だより","/newsletter"],["行事予定","/schedule"]].map(([label,href]) => (
                <Link key={href} href={href} prefetch={false}>{label}<span aria-hidden="true">→</span></Link>
              ))}
            </nav>
          </div>
          <div>
            <div className="front-news-title"><h2>更新情報</h2><Link href="/news" prefetch={false}>一覧を見る</Link></div>
            {news.map(item => <Link key={item.date + item.title} href="/news" prefetch={false} className="front-news">
              <time dateTime={item.date}>{item.date.replaceAll("-", ".")}</time>{item.title}
            </Link>)}
          </div>
        </div>
        <p className="front-coverage">掲載する資料と期間は議会ごとに異なります。<Link href="/sources" prefetch={false}>収録状況・出典を確認</Link></p>
      </div>
    </div>
  );
}
