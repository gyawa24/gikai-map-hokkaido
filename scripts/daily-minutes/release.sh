#!/usr/bin/env bash
set -euo pipefail

# 公開対象は GitHub の main から作ったコミットのみ。認証情報を git の設定や引数に書かない。
[[ "$GITHUB_REPOSITORY" == gyawa24/gikai-map-hokkaido && "$GITHUB_REF" == refs/heads/main ]] || exit 1
[[ "$GIKAI_REPO_BRANCH" =~ ^[a-f0-9]{40}$ && "$(git rev-parse HEAD)" == "$GIKAI_REPO_BRANCH" ]] || exit 1
check_main() {
  [[ "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)" == "$GITHUB_SHA" ]] || return 1
}
check_main || exit 1
previous=$(node scripts/daily-minutes/production.mjs)
output="$RUNNER_TEMP/worker-upload.jsonl"
test ! -e "$output"
(
  cd site
  unset GH_TOKEN
  WRANGLER_OUTPUT_FILE_PATH="$output" CLOUDFLARE_RELEASE_CONFIRM=upload-and-verify \
    npm run cf:upload-verify -- --preview-alias minutes
  CLOUDFLARE_RELEASE_CONFIRM=deploy node scripts/confirm-cloudflare-release.mjs deploy
)
candidate=$(node scripts/daily-minutes/worker-version.mjs preview "$output")
[[ "$candidate" != "$previous" ]] || exit 1
git diff --exit-code --stat
jq --arg version "$candidate" --arg source "$GIKAI_REPO_BRANCH" \
  '.version=$version | .source=$source' scripts/daily-minutes/production.json > "$RUNNER_TEMP/version.json"
cp "$RUNNER_TEMP/version.json" scripts/daily-minutes/production.json
git commit --only -m "検証済みの本番バージョンを記録" -- scripts/daily-minutes/production.json
release=$(git rev-parse HEAD)
check_main || exit 1
node scripts/daily-minutes/production.mjs "$previous"

deploy() {
  (cd site && unset GH_TOKEN && ./node_modules/.bin/wrangler versions deploy "$1@100%" --name chihougikai-com --yes)
}
recover() {
  local rc=$?
  trap - EXIT
  # 通信の切断だけで push の成否が不明なときも、main と現行配信を先に見る。
  if [[ "$rc" != 0 ]] && check_main && node scripts/daily-minutes/production.mjs "$candidate"; then
    echo "::error::公開後の検証に失敗したため直前の版に戻します"
    deploy "$previous"
    node scripts/daily-minutes/production.mjs "$previous"
  fi
  exit "$rc"
}
trap recover EXIT
deploy "$candidate"
verified=no
for delay in 5 15 30; do
  sleep "$delay"
  if node scripts/daily-minutes/production.mjs "$candidate" &&
     (cd site && unset GH_TOKEN && npm run cf:post-cutover-check); then
    verified=yes
    break
  fi
done
[[ "$verified" == yes ]] || exit 1
node scripts/daily-minutes/production.mjs "$candidate"
check_main || exit 1
refs=("HEAD:refs/heads/main")
if [[ -n "${CANDIDATE_BRANCH:-}" ]]; then
  [[ "$CANDIDATE_BRANCH" == "automation/minutes-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" ]] || exit 1
  refs+=("--force-with-lease=refs/heads/$CANDIDATE_BRANCH:$GIKAI_REPO_BRANCH" ":refs/heads/$CANDIDATE_BRANCH")
fi
git push --atomic origin "${refs[@]}"
trap - EXIT
echo "本番確認済み [公開記録](https://github.com/$GITHUB_REPOSITORY/commit/$release)" >> "$GITHUB_STEP_SUMMARY"
