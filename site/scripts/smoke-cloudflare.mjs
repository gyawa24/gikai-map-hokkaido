const DEFAULT_BASE_URL = "http://localhost:8787";
const PREVIEW_NOINDEX_HEADER = "noindex";
const RETRYABLE_STATUSES = new Set([500, 502, 503, 504]);
const REQUEST_ATTEMPTS = Number(process.env.CLOUDFLARE_SMOKE_ATTEMPTS ?? "5");
const REQUEST_TIMEOUT_MS = Number(process.env.CLOUDFLARE_SMOKE_TIMEOUT_MS ?? "20000");

// 自動公開では、HTML・ブラウザ用の本文 URL・旧 URL の転送先まで同じコミットを参照する。
function expectedRawUrl(sitePath) {
  const revision = process.env.GIKAI_REPO_BRANCH;
  if (!revision || !/^[0-9a-f]{40}$/i.test(revision)) return "raw.githubusercontent.com";
  const owner = process.env.GIKAI_REPO_OWNER ?? "gyawa24";
  const repo = process.env.GIKAI_REPO_NAME ?? "gikai-map-hokkaido";
  return `https://raw.githubusercontent.com/${owner}/${repo}/${revision}/site/${sitePath}`;
}

function normalizeHost(host) {
  return (host ?? "").split(":")[0]?.trim().toLowerCase() ?? "";
}

function getArgValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseUrl = (
  getArgValue("--base") ??
  process.env.CLOUDFLARE_SMOKE_BASE_URL ??
  DEFAULT_BASE_URL
).replace(/\/+$/, "");

const indexableHosts = new Set([
  "chihougikai.com",
  "www.chihougikai.com",
  ...(process.env.GIKAI_INDEXABLE_HOSTS ?? "")
    .split(",")
    .map((host) => normalizeHost(host))
    .filter(Boolean),
]);
const baseHost = normalizeHost(new URL(baseUrl).host);
const isIndexableBaseHost = indexableHosts.has(baseHost);
const securityHeaders = {
  "content-security-policy": "default-src 'self'",
  "permissions-policy": "camera=()",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=63072000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
};
const previewNoindexHeaders = isIndexableBaseHost
  ? {}
  : {
      "x-robots-tag": PREVIEW_NOINDEX_HEADER,
    };

const smokeCases = [
  ...[
    ["/chitose/notices", ["一般質問通告書", "notice-2026-12-11-3", "多文化共生の推進について", "r8tuukoku.pdf#page=15"]],
    ["/chitose/members/3", ["同じ質疑での最初の答弁", "答弁と前後の発言", "#minute-", "/chitose/notices#"]],
    ["/compare", ["議会の発言を比較", "/compare/multiculturalism", "/compare/school-lunch"]],
    ["/compare/multiculturalism", ["多文化共生", "千歳市議会", "恵庭市議会", "<blockquote", "#minute-", "/chitose/minutes/topics/multiculturalism"]],
  ].map(([path, parts]) => ({
    label: "attributed council material " + path,
    path, status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      for (const token of parts) assert(html.includes(token), "Missing council material " + token);
    },
  })),
  {
    label: "old city member list points to the roster",
    path: "/memuro/members",
    status: 308,
    redirectLocationIncludes: "/memuro#members",
  },
  {
    label: "filtered minutes still open without indexing duplicate results",
    path: "/chitose/minutes/578?schedule=4&q=%E5%A4%9A%E6%96%87%E5%8C%96",
    status: 200,
    headersInclude: {"x-robots-tag":"noindex"},
  },
  {
    label: "top page",
    path: "/",
    status: 200,
    bodyIncludes: ["地方議会ドットコム", "og-site-v2.png", "summary_large_image"],
    headersInclude: {
      ...securityHeaders,
      ...previewNoindexHeaders,
    },
    headersExclude: isIndexableBaseHost
      ? {
          "x-robots-tag": "noindex",
        }
      : undefined,
  },
  {
    label: "privacy policy",
    path: "/privacy",
    status: 200,
    bodyIncludes: "Cloudflare, Inc.",
  },
  {
    label: "news page includes Cloudflare cutover note",
    path: "/news",
    status: 200,
    bodyIncludes: "サイトの配信基盤を更新しました",
  },
  {
    label: "city page with remote member photos",
    path: "/hakodate",
    status: 200,
    bodyIncludes: [expectedRawUrl("public/members/hakodate/"), "https://chihougikai.com/hakodate"],
  },
  {
    label: "member detail with remote photo",
    path: "/hakodate/members/1",
    status: 200,
    bodyIncludes: expectedRawUrl("public/members/hakodate/"),
  },
  {
    label: "dynamic member detail with published roster",
    path: "/asahikawa/members/1",
    status: 200,
    bodyIncludes: "横山",
  },
  {
    label: "member party and council group remain distinct",
    path: "/asahikawa/members/6",
    status: 200,
    bodyIncludes: ["江川 あや（無所属）", "民主・市民連合"],
    bodyExcludes: ["江川 あや（立憲民主党）"],
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      assert(/政党<\/dt>\s*<dd[^>]*>無所属<\/dd>/u.test(html), "Incorrect member party");
    },
  },
  {
    label: "corrected party in roster CSV",
    path: "/generated/open-data/members/asahikawa.csv",
    status: 200,
    bodyIncludes: "6,江川 あや,えがわ あや,無所属,民主・市民連合,",
  },
  {
    label: "city topic contains attributed quotes and links to exact records in rendered HTML",
    path: "/chitose/minutes/topics/multiculturalism",
    status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      for (const part of ["千歳市議会", "多文化共生", "ssp.kaigiroku.net", "/chitose/minutes/", "#minute-", "<blockquote", "原文で読む"]) {
        assert(html.includes(part), "Topic page is missing " + part);
      }
      assert(!html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), "Topic page missing");
    },
  },
  {
    label: "topic lists original wording variants and links to the speakers",
    path: "/chitose/minutes/topics/childrens-cafeteria",
    status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      for (const part of ["子ども食堂", "こども食堂", "子供食堂", "/records/", "#minute-"]) {
        assert(html.includes(part), "Missing original topic spelling or record link " + part);
      }
      assert(/<mark\b[^>]*>(子ども|こども|子供)食堂<\/mark>/u.test(html), "Missing highlighted original");
    },
  },
  ...["ebetsu", "iwamizawa"].flatMap(city => {
    const ebetsu = city === "ebetsu";
    const name = ebetsu ? "江別市議会" : "岩見沢市議会";
    const host = ebetsu ? "www.city.ebetsu.hokkaido.jp" : "iwamizawa-gikai.gijiroku.com";
    return [
      {
        label: "document-based speaker finder " + city,
        path: "/" + city + "/minutes/speakers",
        status: 200,
        bodyCheck(body) {
          const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
          for (const token of [name, "発言者名・役職", "発言に含む語句", host]) {
            assert(html.includes(token), "Missing speaker search field or source " + token);
          }
        },
      },
      {
        label: "document topic contains dated excerpts with daily sources " + city,
        path: "/" + city + "/minutes/topics/school-lunch",
        status: 200,
        bodyCheck(body) {
          const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
          for (const token of [name, "学校給食", "<blockquote", "cite=\"https://" + host, "/minutes/speakers?"]) {
            assert(html.includes(token), "Missing attributed excerpt " + token);
          }
          assert(!html.includes("/records/"), "Document linked to an unverified record");
        },
      },
    ];
  }),
  {
    label: "speaker and source in rendered HTML",
    path: "/chitose/minutes/578/records/5",
    status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      for (const part of ["１６番山口議員", "多文化共生", 'id="minute-4-8"', "ssp.kaigiroku.net"]) {
        assert(html.includes(part), "Missing record text or link: " + part);
      }
    },
  },
  {
    label: "speaker search links to the right page and record",
    path: "/api/records?city=chitose&id=578&schedule=4&q=" + encodeURIComponent("多文化共生"),
    status: 200,
    bodyCheck(body) {
      const result = JSON.parse(body);
      assert(result.total === 3 && result.rows[0]?.href === "/chitose/minutes/578/records/5#minute-4-8",
        "Search did not return the published speech");
    },
  },
  {
    label: "budget projects, comparisons and related records",
    path: "/chitose/budgets",
    status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      for (const label of ['id="projects"', 'id="project-2026-school-center"', "事業から探す",
        "給食センター費", "10億6,059万3,000円", "6,417万円増", "1食分の食材費", "予算書の原本を読む",
        "地方議会ドットコム（冬）", "2026-03.pdf#page=21", "当初予算から決算まで",
        "同じ年度で3段階", "一般会計の補正予算の議決結果", "3,021万円増", "10億1,133万2,326円",
        "10億2,663万3,000円", "r7_____.pdf#page=356", "r8.3.pdf#page=1"]) {
        assert(html.includes(label), "千歳市の予算表示を確認できません " + label);
      }
      assert(/href="\/chitose\/minutes\/\d+\/records\/\d+#minute-\d+-\d+"/u.test(html), "関連発言へのリンクがありません");
      assert(!html.includes("地方議会ドットコム（γ）"), "旧版の名称が残っています");
    },
  },
  {
    label: "cities without project data retain their budget reader",
    path: "/eniwa/budgets",
    status: 200,
    bodyIncludes: ["恵庭市の予算書", "/eniwa/budgets/2026"],
    bodyExcludes: ['id="projects"', "project-2026-school-center", "当初予算から決算まで"],
  },
  {
    label: "budget page with remote images",
    path: "/chitose/budgets/2026",
    status: 200,
    bodyIncludes: [expectedRawUrl("public/budgets/chitose/2026/"), "/chitose/budgets#projects"],
  },
  ...(process.env.MODE === "shimizu" ? [{
    label: "清水町の開催情報は本文へのリンクと分離して表示",
    path: "/shimizu/minutes",
    status: 200,
    bodyCheck(body) {
      const html = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gu, "");
      const panel = html.match(/<details\b[^>]*\bid="meeting-facts"[^>]*>([\s\S]*?)<\/details>/u)?.[1] ?? "";
      assert((panel.match(/<li\b/gu) ?? []).length === 14, "清水町の開催情報が14会議ではありません");
      assert((panel.match(/<time\b/gu) ?? []).length === 27, "清水町の開催日が27日分ではありません");
      for (const label of ["開催日のみ掲載している会議", "令和8年第8回臨時会", "2026年11月27日"]) {
        assert(panel.includes(label), "清水町の開催情報に表示がありません " + label);
      }
      assert(!/<a\b|\bhref\s*=/iu.test(panel), "開催情報に意図しないリンクがあります");
    },
  }] : []),
  {
    label: "dynamic minutes list",
    path: "/chitose/minutes",
    status: 200,
    bodyIncludes: ["<title>議事録 - 千歳市", "千歳市", "公式議事録"],
    bodyExcludes: [
      "<title>ページが見つかりません",
      "noindex, nofollow",
      "NEXT_HTTP_ERROR_FALLBACK;404",
      ...(process.env.MODE === "shimizu" ? ['id="meeting-facts"'] : []),
    ],
  },
  {
    label: "dynamic minutes retains capability navigation",
    path: "/chitose/minutes/578",
    status: 200,
    bodyCheck(body) {
      const navigation = body.match(/<nav\b[^>]*aria-label="千歳市議会内ナビゲーション"[^>]*>([\s\S]*?)<\/nav>/u)?.[1] ?? "";
      for (const href of ["/chitose", "/chitose/minutes", "/chitose/themes"]) {
        assert(navigation.includes(`href="${href}"`), `city navigation is missing ${href}`);
      }
    },
  },
  {
    label: "dynamic topic page",
    path: "/topics/u-e5ae9ae4be8be4bc9a",
    status: 200,
    bodyIncludes: ["定例会", "https://chihougikai.com/topics/u-e5ae9ae4be8be4bc9a"],
  },
  {
    label: "dynamic minutes detail",
    path: "/asahikawa/minutes/312",
    status: 200,
    headersInclude: {
      "content-security-policy": "connect-src 'self' https://raw.githubusercontent.com",
    },
    bodyIncludes: [
      "旭川",
      expectedRawUrl("data/asahikawa/minutes/312.json"),
      "議事録本文を読み込んでいます",
    ],
  },
  {
    label: "search API",
    path: "/api/search?q=%E4%BA%88%E7%AE%97",
    status: 200,
    headersInclude: {
      "x-gikai-search-mode": "client",
    },
    jsonKeys: ["sessionResults", "memberResults"],
  },
  {
    label: "search API city name",
    path: "/api/search?q=%E5%8D%83%E6%AD%B3%E5%B8%82",
    status: 200,
    headersInclude: {
      "x-gikai-search-mode": "client",
    },
    jsonKeys: ["sessionResults", "memberResults"],
  },
  {
    label: "search API repeat",
    path: "/api/search?q=%E4%BA%88%E7%AE%97",
    status: 200,
    headersInclude: {
      "x-gikai-search-mode": "client",
    },
    jsonKeys: ["sessionResults", "memberResults"],
  },
  {
    label: "search API repeat second",
    path: "/api/search?q=%E4%BA%88%E7%AE%97",
    status: 200,
    headersInclude: {
      "x-gikai-search-mode": "client",
    },
    jsonKeys: ["sessionResults", "memberResults"],
  },
  {
    label: "sitemap",
    path: "/sitemap.xml",
    status: 200,
    bodyIncludes: [
      "<urlset",
      "https://chihougikai.com/search",
      "https://chihougikai.com/chitose/notices",
      "https://chihougikai.com/compare/multiculturalism",
      "https://chihougikai.com/hakodate",
      "https://chihougikai.com/chitose/budgets/2026",
      "https://chihougikai.com/topics/u-e8b2a1e694bfe383bbe4ba88e7ae97",
    ],
    bodyExcludes: ["https://chihougikai.com/topics/予算"],
  },
  {
    label: isIndexableBaseHost ? "production robots indexable" : "preview robots noindex",
    path: "/robots.txt",
    status: 200,
    bodyIncludes: isIndexableBaseHost ? "Allow: /" : "Disallow: /",
    headersInclude: isIndexableBaseHost
      ? undefined
      : {
          "x-robots-tag": PREVIEW_NOINDEX_HEADER,
        },
    headersExclude: isIndexableBaseHost
      ? {
          "x-robots-tag": "noindex",
        }
      : undefined,
  },
  {
    label: "static OGP image",
    path: "/og-site-v2.png",
    status: 200,
    contentTypeIncludes: "image/png",
  },
  {
    label: "legacy static OGP image",
    path: "/og-site.png",
    status: 200,
    contentTypeIncludes: "image/png",
  },
  {
    label: "legacy member CSV API redirect",
    path: "/api/export/members?city=chitose",
    status: 308,
    redirectLocationIncludes: "/generated/open-data/members/chitose.csv",
  },
  {
    label: "member CSV asset",
    path: "/generated/open-data/members/chitose.csv",
    status: 200,
    bodyIncludes: "seat_number,name,furigana",
  },
  {
    label: "legacy topic URL redirect",
    path: "/topics/%E4%BA%88%E7%AE%97",
    status: 308,
    redirectLocationIncludes: "/topics/u-e4ba88e7ae97",
  },
  {
    label: "legacy member photo redirect",
    path: "/members/hakodate/seat_1.jpg",
    status: 308,
    redirectLocationIncludes: expectedRawUrl("public/members/hakodate/seat_1.jpg"),
  },
  {
    label: "legacy budget image redirect",
    path: "/budgets/chitose/2026/pages/page-001.webp",
    status: 308,
    redirectLocationIncludes: expectedRawUrl("public/budgets/chitose/2026/pages/page-001.webp"),
  },
  {
    label: "DNP migration preview is not exposed",
    path: "/chitose/minutes/578/preview",
    status: 404,
  },
  {
    label: "document migration preview is not exposed",
    path: "/iwamizawa/minutes/799/preview",
    status: 404,
  },
  {
    label: "remote MCP is not exposed",
    path: "/api/mcp",
    status: 404,
  },
  {
    label: "like API is not exposed",
    path: "/api/like?target=x",
    status: 404,
  },
];

function buildUrl(path) {
  return new URL(path, `${baseUrl}/`).toString();
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetries(url) {
  let lastError;

  for (let attempt = 1; attempt <= REQUEST_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
      });
      if (!RETRYABLE_STATUSES.has(response.status) || attempt === REQUEST_ATTEMPTS) {
        return response;
      }
      lastError = new Error(`got retryable status ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === REQUEST_ATTEMPTS) break;
    } finally {
      clearTimeout(timeout);
    }

    await wait(1000 * attempt);
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function checkCase(testCase) {
  const response = await fetchWithRetries(buildUrl(testCase.path));
  let bodyWasRead = false;

  assert(
    response.status === testCase.status,
    `expected status ${testCase.status}, got ${response.status}`
  );

  if (testCase.redirectLocationIncludes) {
    const location = response.headers.get("location") ?? "";
    assert(
      location.includes(testCase.redirectLocationIncludes),
      `expected Location to include ${testCase.redirectLocationIncludes}, got ${location || "(empty)"}`
    );
  }

  if (testCase.contentTypeIncludes) {
    const contentType = response.headers.get("content-type") ?? "";
    assert(
      contentType.includes(testCase.contentTypeIncludes),
      `expected Content-Type to include ${testCase.contentTypeIncludes}, got ${contentType || "(empty)"}`
    );
  }

  if (testCase.headersInclude) {
    for (const [headerName, expected] of Object.entries(testCase.headersInclude)) {
      const value = response.headers.get(headerName) ?? "";
      assert(
        value.includes(expected),
        `expected ${headerName} header to include ${expected}, got ${value || "(empty)"}`
      );
    }
  }

  if (testCase.headersExclude) {
    for (const [headerName, disallowed] of Object.entries(testCase.headersExclude)) {
      const value = response.headers.get(headerName) ?? "";
      assert(
        !value.includes(disallowed),
        `expected ${headerName} header not to include ${disallowed}, got ${value}`
      );
    }
  }

  if (testCase.bodyIncludes || testCase.bodyExcludes || testCase.jsonKeys || testCase.bodyCheck) {
    const body = await response.text();
    bodyWasRead = true;

    if (testCase.bodyIncludes) {
      const expectedItems = Array.isArray(testCase.bodyIncludes)
        ? testCase.bodyIncludes
        : [testCase.bodyIncludes];
      for (const expected of expectedItems) {
        assert(
          body.includes(expected),
          `expected body to include ${expected}`
        );
      }
    }

    if (testCase.bodyExcludes) {
      const disallowedItems = Array.isArray(testCase.bodyExcludes)
        ? testCase.bodyExcludes
        : [testCase.bodyExcludes];
      for (const disallowed of disallowedItems) {
        assert(
          !body.includes(disallowed),
          `expected body not to include ${disallowed}`
        );
      }
    }

    if (testCase.bodyCheck) testCase.bodyCheck(body);

    if (testCase.jsonKeys) {
      const data = JSON.parse(body);
      for (const key of testCase.jsonKeys) {
        assert(Object.hasOwn(data, key), `expected JSON key ${key}`);
      }
    }
  }

  if (!bodyWasRead) {
    await response.body?.cancel().catch(() => undefined);
  }
}

const failures = [];

console.log(`Cloudflare smoke test: ${baseUrl}`);

for (const testCase of smokeCases) {
  try {
    await checkCase(testCase);
    console.log(`✓ ${testCase.label}`);
  } catch (error) {
    failures.push({ testCase, error });
    console.error(`✗ ${testCase.label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} smoke test(s) failed.`);
  process.exit(1);
}

console.log("Cloudflare smoke test passed.");
