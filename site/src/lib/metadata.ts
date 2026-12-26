import type { Metadata } from "next";

export const SITE_URL = "https://chihougikai.com";
export const SITE_NAME = "地方議会ドットコム";
export const SITE_DISPLAY_NAME = `${SITE_NAME}（冬）`;
export const SITE_X_URL = "https://x.com/chihougikai";
export const OWNER_X_URL = "https://x.com/yoheiogawa_DPFP";
export const DEFAULT_DESCRIPTION =
  "北海道の市町村議会・北海道議会の議員名簿、議事録、議決結果を横断検索できる市民向け情報サイトです。";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/og-site-v2.png`;

function fullTitle(title: string): string {
  return title === SITE_NAME || title.startsWith(`${SITE_NAME} |`) ? title : `${title} | ${SITE_NAME}`;
}

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}

type BuildPageMetadataInput = {
  title: string;
  description?: string;
  path: string;
  image?: string;
  type?: "website" | "article";
};

export function buildPageMetadata({
  title,
  description = DEFAULT_DESCRIPTION,
  path,
  image = DEFAULT_OG_IMAGE,
  type = "website",
}: BuildPageMetadataInput): Metadata {
  const url = absoluteUrl(path);
  const ogTitle = fullTitle(title);

  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
    openGraph: {
      title: ogTitle,
      description,
      url,
      siteName: SITE_NAME,
      locale: "ja_JP",
      type,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: ogTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [image],
    },
  };
}
