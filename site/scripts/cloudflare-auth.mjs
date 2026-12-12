import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const localWrangler = path.join(
  siteRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "wrangler.cmd" : "wrangler"
);

function wranglerCommand() {
  if (fs.existsSync(localWrangler)) {
    return {
      command: localWrangler,
      args: ["whoami", "--json"],
    };
  }

  return {
    command: "npx",
    args: ["wrangler", "whoami", "--json"],
  };
}

export function checkCloudflareAuth() {
  // GitHub ではアカウント全体を列挙せず、対象の Worker の配信状況で認証を確認する。
  if (process.env.GITHUB_ACTIONS === "true" && process.env.CLOUDFLARE_API_TOKEN) {
    const probe = path.resolve(siteRoot, "../scripts/daily-minutes/production.mjs");
    const result = spawnSync(process.execPath, [probe], { cwd: siteRoot, encoding: "utf8" });
    return { ok: result.status === 0, status: result.status, method: "api_token", output: "" };
  }
  const { command, args } = wranglerCommand();
  const result = spawnSync(command, args, {
    cwd: siteRoot,
    encoding: "utf8",
    env: process.env,
  });

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  // Limited OAuth scopes can produce a "wrangler login" warning even after
  // successful authentication. Only trust Wrangler's structured result.
  let loggedIn = false;
  try {
    loggedIn = JSON.parse(result.stdout)?.loggedIn === true;
  } catch {
    // Unrecognized output is not proof of a signed-in session.
  }
  if (result.status === 0 && loggedIn) {
    return {
      ok: true,
      output,
      method: process.env.CLOUDFLARE_API_TOKEN ? "api_token" : "wrangler_login",
    };
  }

  return {
    ok: false,
    output,
    status: result.status,
    error: result.error,
  };
}

export function cloudflareAuthHelpLines() {
  return [
    "Authenticate Cloudflare first:",
    "  npm run cf:login",
    "",
    "For CI or a non-interactive run, provide a least-privilege token:",
    "  CLOUDFLARE_API_TOKEN=... CLOUDFLARE_RELEASE_CONFIRM=upload-and-verify npm run cf:upload-verify",
  ];
}
