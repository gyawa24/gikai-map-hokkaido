// CI のトークンは個別 Worker 専用。アカウント全体のサブドメインを列挙しない。
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

const worker = "chihougikai-com";
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const site = resolve(import.meta.dirname, "../../site");

export function uploadMessage(env) {
  const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt, GIKAI_REPO_BRANCH: sha } = env;
  if (!/^[1-9][0-9]*$/.test(run) || !/^[1-9][0-9]*$/.test(attempt) || !/^[0-9a-f]{40}$/.test(sha)) {
    throw Error("公開対象の実行番号・コミットが不正です");
  }
  return "minutes-" + run + "-" + attempt + "-" + sha;
}

export function uploadedId(proc) {
  if (proc.error || proc.signal || proc.status === null) throw Error("アップロードが中断されました");
  const text = stripVTControlCharacters(proc.stdout + "\n" + proc.stderr);
  const ids = [...text.matchAll(/^\s*Worker Version ID:\s*(\S+)\s*$/gm)];
  if (ids.length !== 1 || !idPattern.test(ids[0][1]) || !/^\s*Uploaded chihougikai-com\s+\(/m.test(text)) {
    throw Error("対象 Worker の新規バージョンを特定できません");
  }
  // Wrangler 4.95 はアップロード完了後の URL 表示に失敗すると JSONL を出力しない。
  // この特定のエラーでも、続行できるのは個別 API で版を再照合する段階まで。
  if (proc.status !== 0) {
    const failed = [...text.matchAll(/A request to the Cloudflare API \(([^)]+)\) failed\./g)].map(m => m[1]);
    const subdomain = /^\/accounts\/[^/]+\/workers\/subdomain$/;
    if (proc.status !== 1 || !failed.some(path => subdomain.test(path)) ||
        failed.some(path => path !== "/memberships" && !subdomain.test(path)) ||
        !text.includes("Authentication error [code: 10000]")) {
      throw Error("Worker のアップロードに失敗しました");
    }
  }
  return ids[0][1];
}

export function receipt(id, message, result) {
  if (!idPattern.test(id) || !message || result?.id !== id || result.metadata?.has_preview !== true ||
      result.annotations?.["workers/message"] !== message || result.annotations?.["workers/alias"] !== "minutes") {
    throw Error("Cloudflare の版と今回の実行情報が一致しません");
  }
  return { type: "version-lookup", version: 1, worker_name: worker, version_id: id,
    preview_url: "https://" + id.slice(0, 8) + "-" + worker + ".yohei-218.workers.dev" };
}

async function main() {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, GITHUB_ACTIONS } = process.env;
  if (GITHUB_ACTIONS !== "true" || !/^[0-9a-f]{32}$/.test(account) || !token || process.argv.length !== 3) {
    throw Error("自動公開に必要な認証情報または出力先がありません");
  }
  const message = uploadMessage(process.env);
  const env = { ...process.env, CLOUDFLARE_RELEASE_CONFIRM: "upload" };
  execFileSync(process.execPath, ["scripts/confirm-cloudflare-release.mjs", "upload"], { cwd: site, env, stdio: "inherit" });
  const proc = spawnSync("./node_modules/.bin/opennextjs-cloudflare",
    ["upload", "--", "--preview-alias", "minutes", "--message", message],
    { cwd: site, env, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const id = uploadedId(proc);
  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/" + worker + "/versions/" + id;
  const response = await fetch(endpoint, {
    headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(30000), redirect: "error",
  });
  if (!response.ok) throw Error("対象 Worker の照会失敗 HTTP " + response.status);
  const data = await response.json();
  if (data.success !== true) throw Error("Cloudflare の版を照会できません");
  const record = receipt(id, message, data.result);
  console.log("Worker のバージョンと実行情報を照合しました", id);
  execFileSync(process.execPath, ["scripts/verify-cloudflare-url.mjs", "--base", record.preview_url],
    { cwd: site, stdio: "inherit" });
  writeFileSync(process.argv[2], JSON.stringify(record) + "\n", { flag: "wx", mode: 0o600 });
}

if (import.meta.main) await main();
