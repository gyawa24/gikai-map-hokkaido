#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { hasPublishedMemberThemes } from "./lib/member-activity-capability.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const ROOT_DATA_DIR = path.join(REPO_ROOT, "data");
const SITE_DATA_DIR = path.join(REPO_ROOT, "site", "data");

const CAPABILITY_DEFINITIONS = {
  members: ["members.json"],
  minutes: ["minutes/index.json", "index.json"],
  sessions: ["sessions/index.json"],
  themes: ["members_activity.json"],
  budgets: ["budgets/index.json"],
  decisions: ["decisions.json"],
  schedule: ["schedule.json"],
  newsletter: ["newsletter.json"],
  election: ["election.json"],
  plan: ["comprehensive_plan.json"],
  segments: ["segments/_index.json"],
};

const PUBLIC_SYNC_ENTRIES = [
  "members.json",
  "members_activity.json",
  "minutes",
  "index.json",
  "sessions",
  "decisions.json",
  "schedule.json",
  "newsletter.json",
  "election.json",
  "comprehensive_plan.json",
  "plan_activity.json",
  "vocabulary.json",
  "budgets",
  "publications",
];

const SITE_GENERATED = new Set([
  "_city-capabilities.json",
  "_search-index.json",
]);
const SITE_GLOBAL = new Set([
  "budget_sources.json",
  "municipalities.json",
  "news.json",
  "member-evidence.json",
  "policy-tracks.json",
  "search_quality_cases.json",
  "search_segment_fallbacks.json",
]);
const ROOT_PRIVATE_PREFIXES = ["_discovery/", "chunks/", "processed/", "raw/"];
const ROOT_PRIVATE_FILES = new Set([".DS_Store"]);

function parseArgs(argv) {
  const options = {
    json: false,
    strict: false,
  };
  for (const arg of argv) {
    if (arg === "--json") options.json = true;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp() {
  console.log(`Usage:
  node scripts/data-health.mjs [options]

Options:
  --json      Print machine-readable JSON
  --strict    Exit non-zero when warnings exist
  --help

Checks:
  - data/municipalities.json and site/data/municipalities.json are synced
  - retired municipalities.features has not returned
  - council term metadata is complete and date-shaped
  - site/data/_city-capabilities.json matches site/data files
  - budget_sources.json does not mark missing public OCR data as imported
  - minutes years agree with explicit Reiwa years in council names
  - active canonical minutes releases retain valid source and publication evidence
  - known public data in data/{slug}/ is copied to site/data/{slug}/
  - site-only overlays are classified instead of hidden
`);
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function statOrNull(targetPath) {
  try {
    return await fs.stat(targetPath);
  } catch {
    return null;
  }
}

function readIgnoredFiles() {
  const result = spawnSync("git", ["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "data", "site/data"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0 || !result.stdout) return new Set();
  return new Set(result.stdout.split("\0").filter(Boolean));
}

function isIgnoredFile(targetPath, ignoredFiles) {
  return ignoredFiles.has(path.relative(REPO_ROOT, targetPath));
}

function rel(targetPath) {
  return path.relative(REPO_ROOT, targetPath);
}

async function walkFiles(baseDir, ignoredFiles) {
  const out = [];
  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const filePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(filePath);
      } else if (entry.isFile()) {
        if (isIgnoredFile(filePath, ignoredFiles)) continue;
        out.push(path.relative(baseDir, filePath));
      }
    }
  }
  await walk(baseDir);
  return out.sort();
}

async function readMunicipalities() {
  const root = await readJson(path.join(ROOT_DATA_DIR, "municipalities.json"));
  const site = await readJson(path.join(SITE_DATA_DIR, "municipalities.json"));
  return { root, site };
}

function hasRetiredFeatures(rows) {
  return rows.filter((row) => Object.prototype.hasOwnProperty.call(row, "features")).map((row) => row.slug);
}

function hasOwn(row, key) {
  return Object.prototype.hasOwnProperty.call(row, key);
}

function hasNonEmptyString(row, key) {
  return typeof row[key] === "string" && row[key].trim().length > 0;
}

function validateDateString(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { ok: false, reason: "invalid format" };
  }

  const [yearText, monthText, dayText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { ok: false, reason: "invalid date" };
  }
  if (year < 2020 || year > 2040) {
    return { ok: false, reason: "out of expected range" };
  }
  return { ok: true };
}

function explicitReiwaYear(name) {
  const match = String(name ?? "").match(/令和\s*([元一二三四五六七八九十0-9０-９]+)\s*年/u);
  if (!match) return null;
  const simpleJapaneseYears = new Map([
    ["元", 1], ["一", 1], ["二", 2], ["三", 3], ["四", 4], ["五", 5],
    ["六", 6], ["七", 7], ["八", 8], ["九", 9], ["十", 10],
  ]);
  const eraYear = simpleJapaneseYears.get(match[1])
    ?? Number(match[1].normalize("NFKC"));
  return Number.isInteger(eraYear) && eraYear > 0 ? 2018 + eraYear : null;
}

async function checkMinutesYearConsistency(report, municipalities) {
  for (const municipality of municipalities) {
    const slug = municipality.slug;
    for (const [baseDir, label] of [[ROOT_DATA_DIR, "data"], [SITE_DATA_DIR, "site/data"]]) {
      const minutesDir = path.join(baseDir, slug, "minutes");
      const indexPath = path.join(minutesDir, "index.json");
      if (!(await pathExists(indexPath))) continue;
      const index = await readJson(indexPath);
      for (const entry of index) {
        const councilId = String(entry.council_id ?? entry.id ?? "unknown");
        const expectedYear = explicitReiwaYear(entry.name ?? entry.council_name);
        if (expectedYear === null) continue;
        if (Number(entry.year) !== expectedYear) {
          report.errors.push(
            `${label}/${slug}/minutes/index.json ${councilId} year=${entry.year ?? "missing"}; expected ${expectedYear}`,
          );
        }

        const fileName = typeof entry.file === "string" && entry.file
          ? path.basename(entry.file)
          : `${councilId}.json`;
        const councilPath = path.join(minutesDir, fileName);
        if (!(await pathExists(councilPath))) continue;
        const council = await readJson(councilPath);
        if (Number(council.year) !== expectedYear) {
          report.errors.push(
            `${label}/${slug}/minutes/${fileName} year=${council.year ?? "missing"}; expected ${expectedYear}`,
          );
        }
      }
    }

    const rootIndexPath = path.join(ROOT_DATA_DIR, slug, "minutes", "index.json");
    const segmentsDir = path.join(ROOT_DATA_DIR, slug, "segments");
    if (!(await pathExists(rootIndexPath)) || !(await pathExists(segmentsDir))) continue;
    const rootIndex = await readJson(rootIndexPath);
    for (const entry of rootIndex) {
      const councilId = String(entry.council_id ?? entry.id ?? "");
      const expectedYear = explicitReiwaYear(entry.name ?? entry.council_name);
      const segmentPath = path.join(segmentsDir, `${councilId}.json`);
      if (!councilId || expectedYear === null || !(await pathExists(segmentPath))) continue;
      const segments = await readJson(segmentPath);
      const wrongDate = segments.find(
        (segment) => segment.date && Number(String(segment.date).slice(0, 4)) !== expectedYear,
      );
      if (wrongDate) {
        report.errors.push(
          `data/${slug}/segments/${councilId}.json date=${wrongDate.date}; expected year ${expectedYear}`,
        );
      }
    }
  }
}

function validateCouncilTermMetadata(report, rows, label) {
  for (const row of rows) {
    const slug = typeof row.slug === "string" ? row.slug : "unknown";
    const hasTermEnd = hasOwn(row, "council_term_end");
    const hasSource = hasOwn(row, "council_term_end_source");
    const hasVerifiedAt = hasOwn(row, "council_term_end_verified_at");

    if (!hasTermEnd && !hasSource && !hasVerifiedAt) continue;

    if (!hasNonEmptyString(row, "council_term_end")) {
      report.errors.push(`${label}: ${slug} council_term_end is missing or empty`);
    } else {
      const validation = validateDateString(row.council_term_end);
      if (!validation.ok) {
        report.errors.push(`${label}: ${slug} council_term_end is ${validation.reason}: ${row.council_term_end}`);
      }
    }

    if (!hasNonEmptyString(row, "council_term_end_source")) {
      report.errors.push(`${label}: ${slug} council_term_end_source is missing or empty`);
    }
    if (!hasNonEmptyString(row, "council_term_end_verified_at")) {
      report.errors.push(`${label}: ${slug} council_term_end_verified_at is missing or empty`);
    }
  }
}

async function hasAnyPath(baseDir, slug, relativePaths, ignoredFiles) {
  for (const relativePath of relativePaths) {
    const targetPath = path.join(baseDir, slug, relativePath);
    if (isIgnoredFile(targetPath, ignoredFiles)) continue;
    if (await pathExists(targetPath)) return true;
  }
  return false;
}

async function checkMetadata(report) {
  const { root, site } = await readMunicipalities();
  report.counts.municipalities = root.length;
  if (JSON.stringify(root) !== JSON.stringify(site)) {
    report.errors.push("data/municipalities.json and site/data/municipalities.json differ");
  }

  const rootFeatures = hasRetiredFeatures(root);
  const siteFeatures = hasRetiredFeatures(site);
  if (rootFeatures.length) {
    report.errors.push(`retired features field found in data/municipalities.json: ${rootFeatures.slice(0, 10).join(", ")}`);
  }
  if (siteFeatures.length) {
    report.errors.push(`retired features field found in site/data/municipalities.json: ${siteFeatures.slice(0, 10).join(", ")}`);
  }

  validateCouncilTermMetadata(report, root, "data/municipalities.json");
  validateCouncilTermMetadata(report, site, "site/data/municipalities.json");

  return root;
}

async function checkCapabilities(report, municipalities, ignoredFiles) {
  const capabilityPath = path.join(SITE_DATA_DIR, "_city-capabilities.json");
  if (!(await pathExists(capabilityPath))) {
    report.errors.push("missing site/data/_city-capabilities.json");
    return;
  }

  const index = await readJson(capabilityPath);
  report.counts.cityCapabilityVersion = index.version ?? null;
  if (index.version !== 2) {
    report.warnings.push(`city capabilities version is ${index.version ?? "missing"}; expected 2`);
  }

  for (const municipality of municipalities) {
    const city = index.cities?.[municipality.slug];
    if (!city) {
      report.errors.push(`missing capability entry: ${municipality.slug}`);
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(city, "features")) {
      report.errors.push(`retired features field found in capability entry: ${municipality.slug}`);
    }

    for (const [key, relativePaths] of Object.entries(CAPABILITY_DEFINITIONS)) {
      let expected = await hasAnyPath(SITE_DATA_DIR, municipality.slug, relativePaths, ignoredFiles);
      if (key === "themes" && expected) {
        let activityPath = null;
        for (const relativePath of relativePaths) {
          const targetPath = path.join(SITE_DATA_DIR, municipality.slug, relativePath);
          if (!isIgnoredFile(targetPath, ignoredFiles) && await pathExists(targetPath)) {
            activityPath = targetPath;
            break;
          }
        }
        try {
          expected = hasPublishedMemberThemes(await readJson(activityPath), {
            minutesAccess: municipality.minutes_access,
          });
        } catch {
          expected = false;
        }
      }
      const actual = Boolean(city.capabilities?.[key]);
      if (actual !== expected) {
        report.errors.push(`capability mismatch ${municipality.slug}.${key}: ${actual} vs file=${expected}`);
      }
    }
  }
}

async function checkBudgetSources(report, ignoredFiles) {
  const filePath = path.join(SITE_DATA_DIR, "budget_sources.json");
  if (!(await pathExists(filePath))) {
    report.errors.push("missing site/data/budget_sources.json");
    return;
  }

  const sources = await readJson(filePath);
  if (!Array.isArray(sources)) {
    report.errors.push("site/data/budget_sources.json must be an array");
    return;
  }

  const seen = new Set();
  const allowedStatuses = new Set(["取込済み", "取得候補", "保留"]);
  for (const source of sources) {
    const slug = typeof source.slug === "string" ? source.slug : "";
    const year = typeof source.year === "string" ? source.year : "";
    const key = `${slug}/${year}`;

    if (!slug || !year) {
      report.errors.push(`invalid budget source entry: ${JSON.stringify(source)}`);
      continue;
    }
    if (seen.has(key)) {
      report.warnings.push(`duplicate budget source entry: ${key}`);
    }
    seen.add(key);

    if (!allowedStatuses.has(source.status)) {
      report.errors.push(`invalid budget source status: ${key} (${source.status ?? "missing"})`);
      continue;
    }

    const indexPath = path.join(SITE_DATA_DIR, slug, "budgets", "index.json");
    const manifestPath = path.join(SITE_DATA_DIR, slug, "budgets", year, "manifest.json");
    const hasPublicIndex = !isIgnoredFile(indexPath, ignoredFiles) && (await pathExists(indexPath));
    const hasPublicManifest = !isIgnoredFile(manifestPath, ignoredFiles) && (await pathExists(manifestPath));

    if (source.status === "取込済み" && (!hasPublicIndex || !hasPublicManifest)) {
      report.errors.push(`budget source marked imported without public data: ${key}`);
    }
    if (source.status === "取得候補" && hasPublicIndex && hasPublicManifest) {
      report.warnings.push(`budget source has public data but is still candidate: ${key}`);
    }
  }
}

function isObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function validatePublicationIndex(relativePath, data, report) {
  if (!isObject(data)) {
    report.errors.push(`${relativePath} must be an object`);
    return;
  }
  if (data.schema !== "council_publication.v1") {
    report.errors.push(`${relativePath} has invalid schema: ${data.schema ?? "missing"}`);
  }
  if (typeof data.municipality_slug !== "string" || !data.municipality_slug) {
    report.errors.push(`${relativePath} missing municipality_slug`);
  }
  if (typeof data.generated_at !== "string" || !data.generated_at) {
    report.errors.push(`${relativePath} missing generated_at`);
  }
  if (!Array.isArray(data.items)) {
    report.errors.push(`${relativePath} items must be an array`);
    return;
  }

  const featureTypes = new Set(["general_questions", "meeting_summaries", "votes", "council_reports", "legacy_minutes"]);
  const sourceTypes = new Set(["html", "pdf", "video", "newsletter", "external"]);
  const officialStatuses = new Set(["official", "summary", "newsletter", "video", "legacy"]);

  for (const item of data.items) {
    const itemId = isObject(item) && typeof item.id === "string" ? item.id : "unknown";
    if (!isObject(item)) {
      report.errors.push(`${relativePath} has invalid item`);
      continue;
    }
    if (!item.id || typeof item.id !== "string") report.errors.push(`${relativePath} item missing id`);
    if (!featureTypes.has(item.feature_type)) report.errors.push(`${relativePath} ${itemId} has invalid feature_type`);
    if (!item.title || typeof item.title !== "string") report.errors.push(`${relativePath} ${itemId} missing title`);
    if (!item.source_url || typeof item.source_url !== "string") report.errors.push(`${relativePath} ${itemId} missing source_url`);
    if (!sourceTypes.has(item.source_type)) report.errors.push(`${relativePath} ${itemId} has invalid source_type`);
    if (!officialStatuses.has(item.official_status)) report.errors.push(`${relativePath} ${itemId} has invalid official_status`);
    if (!isObject(item.coverage) || typeof item.coverage.has_full_minutes !== "boolean") {
      report.errors.push(`${relativePath} ${itemId} missing coverage.has_full_minutes`);
    }
  }
}

async function checkPublications(report, municipalities, ignoredFiles) {
  for (const municipality of municipalities) {
    const rootPath = path.join(ROOT_DATA_DIR, municipality.slug, "publications", "index.json");
    const sitePath = path.join(SITE_DATA_DIR, municipality.slug, "publications", "index.json");
    const rootExists = !isIgnoredFile(rootPath, ignoredFiles) && (await pathExists(rootPath));
    const siteExists = !isIgnoredFile(sitePath, ignoredFiles) && (await pathExists(sitePath));

    if (rootExists !== siteExists) {
      report.warnings.push(`publications sync mismatch: ${municipality.slug}`);
    }
    if (!rootExists && !siteExists) continue;

    const targetPath = rootExists ? rootPath : sitePath;
    const relativePath = rel(targetPath);
    try {
      validatePublicationIndex(relativePath, await readJson(targetPath), report);
    } catch {
      report.errors.push(`${relativePath} is not valid JSON`);
    }
  }
}

async function checkPublicSync(report, municipalities, ignoredFiles) {
  for (const municipality of municipalities) {
    const rootDir = path.join(ROOT_DATA_DIR, municipality.slug);
    const siteDir = path.join(SITE_DATA_DIR, municipality.slug);
    if (!(await pathExists(rootDir))) {
      report.warnings.push(`missing data directory: data/${municipality.slug}/`);
      continue;
    }
    if (!(await pathExists(siteDir))) {
      report.errors.push(`missing site data directory: site/data/${municipality.slug}/`);
      continue;
    }

    for (const entry of PUBLIC_SYNC_ENTRIES) {
      const rootPath = path.join(rootDir, entry);
      const rootStat = await statOrNull(rootPath);
      if (!rootStat) continue;
      if (rootStat.isFile() && isIgnoredFile(rootPath, ignoredFiles)) continue;
      const sitePath = path.join(siteDir, entry);
      const siteStat = await statOrNull(sitePath);
      if (!siteStat) {
        report.warnings.push(`not synced: data/${municipality.slug}/${entry} -> site/data/${municipality.slug}/${entry}`);
        continue;
      }
      if (rootStat.isFile() && siteStat.isFile() && rootStat.size !== siteStat.size) {
        report.warnings.push(`size differs: data/${municipality.slug}/${entry} -> site/data/${municipality.slug}/${entry}`);
      }
    }
  }
}

function classifySiteOnly(file) {
  if (SITE_GENERATED.has(file)) return "generated";
  if (SITE_GLOBAL.has(file)) return "global";
  if (/^[^/]+\/budgets\//.test(file) || /^[^/]+\/budgets\/index\.json$/.test(file)) return "budget_overlay";
  if (/^[^/]+\/(?:index|\d+)\.json$/.test(file)) return "legacy_flat_minutes";
  if (/^[^/]+\/(?:decisions|schedule|newsletter)\.json$/.test(file)) return "public_overlay";
  return "unclassified_site_only";
}

export function classifyRootOnly(file) {
  if (ROOT_PRIVATE_FILES.has(file)) return "private";
  if (ROOT_PRIVATE_PREFIXES.some((prefix) => file.startsWith(prefix))) return "private";
  if (/^[^/]+\/quarantine\//.test(file)) return "quarantine";
  if (/^[^/]+\/ocr_drafts\//.test(file)) return "private";
  if (/^[^/]+\/segments\//.test(file)) return "local_segments";
  if (/^[^/]+\/council-records\//.test(file)) return "canonical_minutes";
  if (/\.pdf$/i.test(file)) return "source_documents";
  return "root_only_public_candidate";
}

export async function checkCanonicalMinutes(report, municipalities, repoRoot = REPO_ROOT) {
  for (const { slug } of municipalities) {
    const registryPath = path.join(repoRoot, "data", slug, "council-records", "index.json");
    if (!(await pathExists(registryPath))) continue;
    const label = `data/${slug}/council-records/index.json`;
    let registry;
    try {
      registry = await readJson(registryPath);
      if (registry?.schema_version !== "council-record-body-registry.v1"
          || registry.municipality_id !== slug || !Array.isArray(registry.records)
          || registry.records.some((entry) => !Number.isSafeInteger(entry?.council_id)
            || entry.council_id < 1 || !["active", "rolled_back"].includes(entry.state))
          || new Set(registry.records.map((entry) => entry.council_id)).size !== registry.records.length) {
        throw new Error("invalid canonical minutes registry");
      }
    } catch (error) {
      report.errors.push(`${label}: ${error.message}`);
      continue;
    }
    for (const entry of registry.records.filter((item) => item.state === "active")) {
      try {
        const { verifyCouncilRecordV2BodyRelease } = await import("./lib/council-record-v2-body-storage.mjs");
        await verifyCouncilRecordV2BodyRelease(repoRoot, slug, entry.council_id);
      } catch (error) {
        report.errors.push(`${label} council ${entry.council_id}: ${error.message}`);
      }
    }
  }
}

async function checkSiteOnly(report, ignoredFiles) {
  const rootFiles = new Set(await walkFiles(ROOT_DATA_DIR, ignoredFiles));
  const siteFiles = new Set(await walkFiles(SITE_DATA_DIR, ignoredFiles));

  for (const file of siteFiles) {
    if (rootFiles.has(file)) continue;
    const category = classifySiteOnly(file);
    report.siteOnly[category] ??= [];
    report.siteOnly[category].push(file);
  }

  for (const file of rootFiles) {
    if (siteFiles.has(file)) continue;
    const category = classifyRootOnly(file);
    report.rootOnly[category] ??= [];
    report.rootOnly[category].push(file);
  }

  for (const [category, files] of Object.entries(report.siteOnly)) {
    if (category === "unclassified_site_only" && files.length) {
      report.warnings.push(`unclassified site-only files: ${files.length}`);
    }
  }
  for (const [category, files] of Object.entries(report.rootOnly)) {
    if (category === "root_only_public_candidate" && files.length) {
      report.warnings.push(`root-only public candidates: ${files.length}`);
    }
  }
}

function summarizeBuckets(buckets) {
  return Object.fromEntries(
    Object.entries(buckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, files]) => [key, { count: files.length, samples: files.slice(0, 8) }])
  );
}

function printText(report) {
  console.log("# data health");
  console.log(`municipalities: ${report.counts.municipalities}`);
  console.log(`city capability version: ${report.counts.cityCapabilityVersion}`);
  console.log(`errors: ${report.errors.length}`);
  console.log(`warnings: ${report.warnings.length}`);

  if (report.errors.length) {
    console.log("\n## errors");
    for (const error of report.errors.slice(0, 40)) console.log(`- ${error}`);
  }

  if (report.warnings.length) {
    console.log("\n## warnings");
    for (const warning of report.warnings.slice(0, 40)) console.log(`- ${warning}`);
  }

  console.log("\n## site-only files");
  for (const [category, info] of Object.entries(summarizeBuckets(report.siteOnly))) {
    console.log(`- ${category}: ${info.count}`);
    for (const sample of info.samples) console.log(`  - ${sample}`);
  }

  console.log("\n## root-only files");
  for (const [category, info] of Object.entries(summarizeBuckets(report.rootOnly))) {
    console.log(`- ${category}: ${info.count}`);
    for (const sample of info.samples) console.log(`  - ${sample}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const report = {
    counts: {
      municipalities: 0,
      cityCapabilityVersion: null,
    },
    errors: [],
    warnings: [],
    siteOnly: {},
    rootOnly: {},
  };

  const ignoredFiles = readIgnoredFiles();
  const municipalities = await checkMetadata(report);
  await checkCapabilities(report, municipalities, ignoredFiles);
  await checkBudgetSources(report, ignoredFiles);
  await checkMinutesYearConsistency(report, municipalities);
  await checkCanonicalMinutes(report, municipalities);
  await checkPublications(report, municipalities, ignoredFiles);
  await checkPublicSync(report, municipalities, ignoredFiles);
  await checkSiteOnly(report, ignoredFiles);

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printText(report);
  }

  if (report.errors.length || (options.strict && report.warnings.length)) {
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
