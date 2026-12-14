// stdout は後続の公開コマンドに渡す UUID 1件に限定する。
import { readFileSync } from "node:fs";

const workerName = "chihougikai-com";
const stampPath = "site/.open-next/cloudflare-url-verification.json";

function versionId(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) {
    throw Error("Worker のバージョン ID が不正です。");
  }
  return value;
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("Wrangler の出力または検証記録が正しい JSON ではありません。");
  }
}

function previewVersion(file) {
  // Wrangler は whoami などの実行ごとに同じ JSONL にセッション情報を追記する。
  const records = readFileSync(file, "utf8").trim().split(/\r?\n/).map(parse)
    .filter(record => record?.type !== "wrangler-session");
  const [upload] = records;
  if (records.length !== 1 || !["version-upload", "version-lookup"].includes(upload?.type) || upload.version !== 1 ||
      upload.worker_name !== workerName) {
    throw Error("対象 Worker のアップロード記録を1件に特定できません。");
  }
  const id = versionId(upload.version_id);
  // staging など付け替え可能な別名では公開対象を確認できない。
  const host = `${id.slice(0, 8)}-${workerName}.yohei-218.workers.dev`;
  const stamp = parse(readFileSync(stampPath, "utf8"));
  if (upload.preview_url !== `https://${host}` || stamp?.base_url !== upload.preview_url ||
      stamp.hostname !== host || stamp.mode !== "preview" || stamp.preflight_status !== "ready") {
    throw Error("アップロードしたバージョンと検証済みのプレビュー URL が一致しません。");
  }
  return id;
}

function liveVersion() {
  const versions = parse(readFileSync(0, "utf8"))?.versions;
  if (!Array.isArray(versions) || versions.length !== 1 || versions[0]?.percentage !== 100) {
    throw Error("本番の配信比率が単一バージョンの100%ではありません。");
  }
  return versionId(versions[0].version_id);
}

try {
  const [mode, file] = process.argv.slice(2);
  if (mode === "preview" && process.argv.length === 4 && file) console.log(previewVersion(file));
  else if (mode === "live" && process.argv.length === 3) console.log(liveVersion());
  else throw Error("Usage: worker-version.mjs preview <worker-upload.jsonl> | live");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
