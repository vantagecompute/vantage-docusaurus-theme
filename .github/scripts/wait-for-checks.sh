#!/usr/bin/env bash
# Wait until every named GitHub Actions check has succeeded on one commit.
# Used by the `wait` job of spoke-theme-update.yml. The same rules as the wait
# step of theme-automerge.yml (which has no checkout, so keeps its own copy),
# plus one more: check runs of the calling workflow run are ignored, so a
# job can never wait for itself.
#
# Env: GH_TOKEN (checks: read), GITHUB_REPOSITORY, HEAD (commit SHA),
#      REQUIRED_CHECKS (comma separated), TIMEOUT_MINUTES, POLL_INTERVAL
#      (seconds, default 20), OWN_RUN_ID (optional, github.run_id).
# Fail closed: only "success" passes. Missing, failed, cancelled, skipped,
# or timed out means exit 1.
set -euo pipefail
tmp="${RUNNER_TEMP:-/tmp}"
interval="${POLL_INTERVAL:-20}"
own="${OWN_RUN_ID:-0}"
if [[ ! "$HEAD" =~ ^[0-9a-f]{40,64}$ ]]; then
  echo "::error::HEAD must be a commit SHA, got '$HEAD'"
  exit 1
fi
if [[ ! "$TIMEOUT_MINUTES" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "::error::checks-timeout-minutes must be a whole number of minutes, got '$TIMEOUT_MINUTES'"
  exit 1
fi
if [[ ! "$interval" =~ ^[0-9]+$ ]] || [[ ! "$own" =~ ^[0-9]+$ ]]; then
  echo "::error::POLL_INTERVAL and OWN_RUN_ID must be whole numbers"
  exit 1
fi
# Trim each name, drop empty ones.
names=$(printf '%s' "$REQUIRED_CHECKS" | jq -Rc 'split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(length > 0))')
if [ "$(jq 'length' <<<"$names")" -lt 1 ]; then
  echo "::error::required-checks names no check. Name at least one, for example 'docs site build'."
  exit 1
fi

deadline=$((SECONDS + TIMEOUT_MINUTES * 60))
while :; do
  # filter=latest (the default) keeps the newest run of each name.
  gh api --paginate "repos/$GITHUB_REPOSITORY/commits/$HEAD/check-runs?per_page=100" \
    --jq '.check_runs[]' | jq -s '.' > "$tmp/check-runs.json"
  # A check counts only when it comes from the GitHub Actions app and not
  # from this run (details_url is .../actions/runs/<run id>/job/<job id>).
  states=$(jq -r --argjson req "$names" --arg own "$own" '
    map(select(.app.slug == "github-actions"
               and ((.details_url // "") | test("/actions/runs/" + $own + "/") | not))) as $runs
    | [ $req[] as $n
        | ($runs | map(select(.name == $n))) as $m
        | if ($m | length) == 0 then "\($n)=missing"
          elif ($m | any(.status != "completed")) then "\($n)=pending"
          elif ($m | all(.conclusion == "success")) then "\($n)=success"
          else "\($n)=\($m | map(.conclusion) | join("/"))" end ]
    | .[]' "$tmp/check-runs.json")
  echo "Checks on $HEAD:"
  while IFS= read -r line; do echo "  $line"; done <<<"$states"
  bad=$(grep -Ev '=(success|pending|missing)$' <<<"$states" || true)
  if [ -n "$bad" ]; then
    echo "::error::A required check did not succeed: $(tr '\n' ' ' <<<"$bad")"
    exit 1
  fi
  if ! grep -Evq '=success$' <<<"$states"; then
    echo "All required checks succeeded."
    break
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::Timed out after $TIMEOUT_MINUTES minutes waiting for: $(grep -Ev '=success$' <<<"$states" | tr '\n' ' ')"
    exit 1
  fi
  sleep "$interval"
done
