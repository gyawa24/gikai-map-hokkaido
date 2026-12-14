// アカウントの一覧やユーザー情報は要求しない。対象の Worker から現在の版を取得する。
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const initial = JSON.parse(readFileSync(new URL("production.json", import.meta.url)));
if (!/^[a-f0-9]{32}$/.test(account) || !token || initial.worker !== "chihougikai-com") {
  throw Error("本番公開の設定が不正です");
}
const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/chihougikai-com/deployments";
// 変更時には切替元・切替先の両方を指定する。通常の呼び出しは従来通り読み取り専用。
const [expected = initial.version, target] = process.argv.slice(2);
if (process.argv.length > 4 || (target !== undefined && (
  !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(target) ||
  process.env.GITHUB_ACTIONS !== "true" || process.env.CLOUDFLARE_RELEASE_CONFIRM !== "deploy" ||
  process.env.GITHUB_REF !== "refs/heads/main" || process.env.GITHUB_REPOSITORY !== "gyawa24/gikai-map-hokkaido" ||
  expected === target || ![target, expected].includes(initial.version)
))) throw Error("本番切り替えの指定が不正です");
const response = await fetch(endpoint, {
  headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(30000),
});
if (!response.ok) throw Error("本番 Worker の照会失敗 HTTP " + response.status);
const result = await response.json();
if (result.success !== true) throw Error("配信中バージョンの取得失敗");
const live = execFileSync(process.execPath, [import.meta.dirname + "/worker-version.mjs", "live"], {
  input: JSON.stringify(result.result?.deployments?.[0] ?? {}), encoding: "utf8",
}).trim();
if (live !== expected) {
  throw Error("別のバージョンが配信中のため、切り替えを停止します");
}
if (target === undefined) {
  console.log(live);
} else {
  // 配信比率だけを変更し、アカウントや Worker の設定を更新しない。強制切替は行わない。
  const deployment = await fetch(endpoint, {
    method: "POST", signal: AbortSignal.timeout(30000), redirect: "error",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ strategy: "percentage", versions: [{ version_id: target, percentage: 100 }] }),
  });
  if (!deployment.ok || (await deployment.json()).success !== true) {
    throw Error("本番バージョンの切替失敗 HTTP " + deployment.status);
  }
  console.log("配信版を指定しました", target);
}
