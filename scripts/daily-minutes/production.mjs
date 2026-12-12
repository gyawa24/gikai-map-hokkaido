// アカウントの一覧やユーザー情報は要求しない。対象の Worker から現在の版を取得する。
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const initial = JSON.parse(readFileSync(new URL("production.json", import.meta.url)));
if (!/^[a-f0-9]{32}$/.test(account) || !token || initial.worker !== "chihougikai-com") {
  throw Error("本番公開の設定が不正です");
}
const endpoint = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/chihougikai-com/deployments";
const response = await fetch(endpoint, {
  headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(30000),
});
if (!response.ok) throw Error("本番 Worker の照会失敗 HTTP " + response.status);
const result = await response.json();
if (result.success !== true) throw Error("配信中バージョンの取得失敗");
const live = execFileSync(process.execPath, [import.meta.dirname + "/worker-version.mjs", "live"], {
  input: JSON.stringify(result.result?.deployments?.[0] ?? {}), encoding: "utf8",
}).trim();
if (live !== (process.argv[2] ?? initial.version)) {
  throw Error("別のバージョンが配信中のため、切り替えを停止します");
}
console.log(live);
