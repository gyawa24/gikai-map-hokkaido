import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const script = join(import.meta.dirname, "worker-version.mjs");
const id = "6cb22188-6266-4910-b49c-7c3fea062467";
const hostname = "6cb22188-chihougikai-com.yohei-218.workers.dev";
const upload = {
  type: "version-upload", version: 1, version_id: id, worker_name: "chihougikai-com",
  preview_url: "https://" + hostname,
  preview_alias_url: "https://staging-chihougikai-com.yohei-218.workers.dev",
};
const stamp = { hostname, base_url: upload.preview_url, mode: "preview", preflight_status: "ready" };
const session = { type: "wrangler-session", version: 1 };
const live = { version_id: id, percentage: 100 };

function run(args, input = "", cwd) {
  return spawnSync(process.execPath, [script, ...args], { cwd, input, encoding: "utf8" });
}

function check(result, ok = false) {
  assert.ifError(result.error);
  assert.equal(result.status, ok ? 0 : 1, result.stderr);
  assert.equal(result.stdout, ok ? id + "\n" : "");
  assert.equal(Boolean(result.stderr), !ok);
}

test("preview は検証済みの固有 URL に対応するアップロード1件だけを返す", t => {
  const cwd = mkdtempSync(join(tmpdir(), "gikai-preview-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, "site/.open-next");
  mkdirSync(dir, { recursive: true });
  const file = join(cwd, "worker-upload.jsonl");
  function preview(records, verification = stamp) {
    writeFileSync(file, records.map(row => typeof row === "string" ? row : JSON.stringify(row)).join("\n") + "\n");
    writeFileSync(join(dir, "cloudflare-url-verification.json"), JSON.stringify(verification));
    return run(["preview", file], "", cwd);
  }
  check(preview([session, session, upload, session]), true);
  check(preview([{ ...upload, type: "version-lookup" }]), true);
  for (const records of [
    [], [session], [upload, upload], [upload, "broken"], [upload, { type: "command-failed" }],
    [{ ...upload, worker_name: "other" }], [{ ...upload, version_id: id + "@100%" }],
    [{ ...upload, version_id: "7" + id.slice(1) }],
  ]) check(preview(records));
  for (const base_url of [upload.preview_alias_url, upload.preview_url + ".example.com", "https://chihougikai.com"]) {
    check(preview([{ ...upload, preview_url: base_url }], { ...stamp, base_url, hostname: new URL(base_url).hostname }));
  }
  for (const invalid of [
    { base_url: upload.preview_alias_url }, { mode: "production" }, { hostname: "localhost" },
    { preflight_status: "not_ready" },
  ]) check(preview([upload], { ...stamp, ...invalid }));
});

test("live は単一のバージョンに配信が100%割り当てられた場合だけ成功する", () => {
  check(run(["live"], JSON.stringify({ versions: [live] })), true);
  for (const versions of [
    null, [], [live, { ...live, percentage: 0 }], [{ ...live, percentage: 99 }],
    [{ ...live, percentage: "100" }], [{ ...live, version_id: id + "\n" }], [{ ...live, version_id: 1 }],
  ]) check(run(["live"], JSON.stringify({ versions })));
  check(run(["live"], "broken"));
  check(run(["live", "extra"], JSON.stringify({ versions: [live] })));
  check(run(["preview"]));
});
