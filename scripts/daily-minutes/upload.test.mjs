import assert from "node:assert/strict";
import test from "node:test";
import { receipt, uploadMessage, uploadedId } from "./upload.mjs";

const id = "c8f1fc20-1742-4bc9-9c09-2f3221477803";
const env = { GITHUB_RUN_ID: "120", GITHUB_RUN_ATTEMPT: "2", GIKAI_REPO_BRANCH: "7".repeat(40) };
const message = uploadMessage(env);
const result = { id, metadata: { has_preview: true },
  annotations: { "workers/alias": "minutes", "workers/message": message } };
const proc = { status: 0, stdout: "Uploaded chihougikai-com (32 sec)\nWorker Version ID: " + id + "\n", stderr: "" };
const limited = { ...proc, status: 1,
  stderr: "A request to the Cloudflare API (/accounts/xxx/workers/subdomain) failed.\n" +
    "Authentication error [code: 10000]\nA request to the Cloudflare API (/memberships) failed." };

test("公開メッセージの3項目を検査し、任意のシェル文字やブランチ名を拒否", () => {
  assert.equal(message, "minutes-120-2-" + "7".repeat(40));
  for (const key of Object.keys(env)) {
    for (const value of ["", "-1", "1;exit", "main", "012", "2\n"]) {
      assert.throws(() => uploadMessage({ ...env, [key]: value }));
    }
  }
});

test("正常時とサブドメイン参照の権限不足時だけ、作成済みの版を特定する", () => {
  assert.equal(uploadedId(proc), id);
  assert.equal(uploadedId(limited), id);
  assert.equal(uploadedId({ ...limited, stderr: limited.stderr.repeat(2) }), id);
  for (const bad of [
    { status: 2 }, { status: null }, { error: new Error() }, { signal: "SIGTERM" },
    { stdout: "" }, { stdout: proc.stdout.repeat(2) },
    { stdout: proc.stdout.replace("chihougikai-com", "chihougikai-com-other") },
    { stdout: proc.stdout.replace(id, "abc") }, { stderr: "" },
    { stderr: limited.stderr.replace("10000", "10007") },
    { stderr: limited.stderr.replace("subdomain", "scripts") },
    { stderr: limited.stderr + "\nA request to the Cloudflare API (/unknown) failed." },
  ]) assert.throws(() => uploadedId({ ...limited, ...bad }));
});

test("個別 Worker の ID、実行番号、SHA、プレビュー状態の不一致を拒否", () => {
  assert.equal(receipt(id, message, result).preview_url, "https://c8f1fc20-chihougikai-com.yohei-218.workers.dev");
  for (const change of [{ id: "1" + id.slice(1) }, { metadata: {} }, { metadata: { has_preview: false } },
    { annotations: {} }, { annotations: { ...result.annotations, "workers/alias": "staging" } }]) {
    assert.throws(() => receipt(id, message, { ...result, ...change }));
  }
  assert.throws(() => receipt(id, message + "2", result));
});
