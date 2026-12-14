import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const script = join(import.meta.dirname, "production.mjs");
const current = JSON.parse(readFileSync(join(import.meta.dirname, "production.json"))).version;
const before = "1252af58-592c-40e4-9a34-185b26ef7e27";
const other = "d96f00da-c01d-4ec2-9710-04359983929e";

function run(live, args, env = {}) {
  const setup = [
    "globalThis.fetch = async (url, opts) => {",
    " if (url !== 'https://api.cloudflare.com/client/v4/accounts/' + 'a'.repeat(32) + '/workers/scripts/chihougikai-com/deployments' || opts.redirect !== 'error') throw Error('endpoint');",
    " if (opts.method === 'POST') { console.log(opts.body); return Response.json({success:true}); }",
    " return Response.json({success:true,result:{deployments:[{versions:[{percentage:100,version_id:" + JSON.stringify(live) + "}]}]}});",
    "};",
  ].join("\n");
  const r = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(setup), script, ...args], {
    encoding: "utf8", env: {
      CLOUDFLARE_API_TOKEN: "fake", CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), GITHUB_ACTIONS: "true",
      GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "gyawa24/gikai-map-hokkaido", CLOUDFLARE_RELEASE_CONFIRM: "deploy", ...env,
    },
  });
  return r;
}

test("配信版の照会は読み取り専用", () => {
  const result = run(current, []);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), current);
});

test("検証済みの版を100%で配信し、障害時に同じ手順で元に戻せる", () => {
  for (const [live, target] of [[before, current], [current, before]]) {
    const r = run(live, [live, target]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.split("\n")[0]), { strategy: "percentage", versions: [{ version_id: target, percentage: 100 }] });
  }
});

test("競合、想定外の版や実行元、確認不足では配信を変更しない", () => {
  for (const result of [
    run(other, [before, current]), run(other, [other, before]), run(before, [before, current], { GITHUB_REF: "refs/heads/dev" }),
    run(before, [before, current], { CLOUDFLARE_RELEASE_CONFIRM: "" }), run(current, [current, "malformed"]),
  ]) {
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
  }
});
