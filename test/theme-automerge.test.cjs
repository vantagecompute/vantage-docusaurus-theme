'use strict';

// Runs the shell of .github/workflows/theme-automerge.yml against a fake `gh`.
// The workflow cannot ship a script file (the merge job checks out nothing),
// so these tests pull each step's `run:` block out of the YAML and execute it
// with bash. They cover the pull request checks, the wait for required checks
// (including fail-closed cases and the timeout) and the head recheck.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const WORKFLOW = path.join(__dirname, '..', '.github', 'workflows', 'theme-automerge.yml');
const haveTools = ['bash', 'jq'].every(
  (t) => spawnSync('sh', ['-c', `command -v ${t}`]).status === 0,
);
const opts = {skip: haveTools ? false : 'bash and jq are needed'};

function stepScript(name) {
  const lines = fs.readFileSync(WORKFLOW, 'utf8').split('\n');
  const start = lines.findIndex((l) => l === `      - name: ${name}`);
  assert.notEqual(start, -1, `step not found: ${name}`);
  const run = lines.findIndex((l, i) => i > start && l === '        run: |');
  assert.notEqual(run, -1, `no run block in step: ${name}`);
  const out = [];
  for (let i = run + 1; i < lines.length; i++) {
    if (lines[i] !== '' && !lines[i].startsWith('          ')) break;
    out.push(lines[i].slice(10));
  }
  return out.join('\n');
}

const FAKE_GH = `#!/usr/bin/env bash
# Fake gh: answers "gh api <endpoint>" from files in $FAKE_DIR.
set -euo pipefail
[ "$1" = api ] || { echo "fake gh: unsupported: $*" >&2; exit 2; }
shift
endpoint=
jqf=
while [ $# -gt 0 ]; do
  case "$1" in
    --jq) jqf="$2"; shift 2 ;;
    -H|-X|-f) shift 2 ;;
    --paginate) shift ;;
    *) endpoint="$1"; shift ;;
  esac
done
echo "$endpoint" >> "$FAKE_DIR/calls.log"
case "$endpoint" in
  */check-runs\\?*)
    n=$(cat "$FAKE_DIR/poll" 2>/dev/null || echo 0)
    echo $((n + 1)) > "$FAKE_DIR/poll"
    f="$FAKE_DIR/runs-$((n + 1)).json"
    [ -f "$f" ] || f=$(ls "$FAKE_DIR"/runs-*.json | sort -V | tail -1)
    jq -c '.check_runs[]' "$f" ;;
  */pulls/*) if [ -n "$jqf" ]; then jq -r "$jqf" "$FAKE_DIR/pr.json"; else cat "$FAKE_DIR/pr.json"; fi ;;
  */compare/*) cat "$FAKE_DIR/compare.json" ;;
  */contents/*)
    rel="\${endpoint#*/contents/}"
    cat "$FAKE_DIR/raw/\${rel%%\\?*}.\${rel##*ref=}" ;;
  *) echo "fake gh: unknown endpoint $endpoint" >&2; exit 2 ;;
esac
`;

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'automerge-'));
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.mkdirSync(path.join(dir, 'raw'));
  fs.mkdirSync(path.join(dir, 'tmp'));
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), FAKE_GH, {mode: 0o755});
  fs.writeFileSync(path.join(dir, 'summary.md'), '');
  fs.writeFileSync(path.join(dir, 'output.txt'), '');
  return dir;
}

function run(dir, script, env) {
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: {
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
      FAKE_DIR: dir,
      RUNNER_TEMP: path.join(dir, 'tmp'),
      GITHUB_REPOSITORY: 'acme/docs',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_STEP_SUMMARY: path.join(dir, 'summary.md'),
      GITHUB_OUTPUT: path.join(dir, 'output.txt'),
      ...env,
    },
  });
  return {...r, output: fs.readFileSync(path.join(dir, 'output.txt'), 'utf8')};
}

const THEME = '@vantagecompute/docusaurus-theme';
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const MBASE = 'c'.repeat(40);

const lock = (version) =>
  `"${THEME}@npm:^0.5.0, ${THEME}@npm:~0.5.0":\n  version: ${version}\n  resolution: "${THEME}@npm:${version}"\n`;
const pkg = (range, extra = {}) =>
  JSON.stringify({name: 'docs', dependencies: {[THEME]: range, ...extra}});

function writeGoodPr(dir, over = {}) {
  const pr = {
    state: 'open',
    user: {login: 'dependabot[bot]', type: 'Bot'},
    head: {sha: HEAD, repo: {full_name: 'acme/docs'}},
    base: {sha: BASE, ref: 'main', repo: {full_name: 'acme/docs'}},
    ...over.pr,
  };
  const compare = {
    merge_base_commit: {sha: MBASE},
    total_commits: 1,
    commits: [
      {
        sha: HEAD,
        author: {login: 'dependabot[bot]'},
        committer: {login: 'web-flow'},
        commit: {verification: {verified: true}},
      },
    ],
    files: [
      {filename: 'package.json', status: 'modified'},
      {filename: 'yarn.lock', status: 'modified'},
    ],
    ...over.compare,
  };
  fs.writeFileSync(path.join(dir, 'pr.json'), JSON.stringify(pr));
  fs.writeFileSync(path.join(dir, 'compare.json'), JSON.stringify(compare));
  const raw = {
    [`package.json.${MBASE}`]: pkg('~0.5.9'),
    [`package.json.${HEAD}`]: pkg('~0.5.10'),
    [`yarn.lock.${MBASE}`]: lock('0.5.9'),
    [`yarn.lock.${HEAD}`]: lock('0.5.10'),
    ...over.raw,
  };
  for (const [k, v] of Object.entries(raw)) fs.writeFileSync(path.join(dir, 'raw', k), v);
}

const checkEnv = {
  PR_NUMBER: '7',
  DOCS_DIR: '.',
  MERGE_METHOD: 'squash',
  DEFAULT_BRANCH: 'main',
  THEME,
};

test('check step accepts a signed Dependabot theme patch bump', opts, () => {
  const dir = sandbox();
  writeGoodPr(dir);
  const r = run(dir, stepScript('Check the pull request'), checkEnv);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.output, new RegExp(`head=${HEAD}`));
  assert.match(r.output, /old=0\.5\.9/);
  assert.match(r.output, /new=0\.5\.10/);
});

const refusals = [
  ['an author that is not Dependabot', {pr: {user: {login: 'mallory', type: 'User'}}}, /author is not dependabot/],
  ['a closed pull request', {pr: {state: 'closed'}}, /not open/],
  ['a fork', {pr: {head: {sha: HEAD, repo: {full_name: 'evil/docs'}}}}, /does not go from a branch/],
  ['two commits', {compare: {total_commits: 2}}, /not one commit/],
  ['an unsigned commit', {compare: {commits: [{sha: HEAD, author: {login: 'dependabot[bot]'}, committer: {login: 'web-flow'}, commit: {verification: {verified: false}}}]}}, /not one commit/],
  ['a third file', {compare: {files: [{filename: 'package.json', status: 'modified'}, {filename: 'yarn.lock', status: 'modified'}, {filename: 'src/x.js', status: 'modified'}]}}, /more than/],
  ['another dependency in package.json', {raw: {[`package.json.${HEAD}`]: pkg('~0.5.10', {left: '1.0.0'})}}, /outside the/],
  ['a minor bump', {raw: {[`package.json.${HEAD}`]: pkg('~0.6.0'), [`yarn.lock.${HEAD}`]: lock('0.6.0')}}, /not a patch bump/],
  ['a downgrade', {raw: {[`yarn.lock.${HEAD}`]: lock('0.5.8')}}, /not a patch bump/],
];
for (const [name, over, re] of refusals) {
  test(`check step refuses ${name}`, opts, () => {
    const dir = sandbox();
    writeGoodPr(dir, over);
    const r = run(dir, stepScript('Check the pull request'), checkEnv);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, re);
    assert.match(fs.readFileSync(path.join(dir, 'summary.md'), 'utf8'), /refused/);
  });
}

test('check step refuses a run off the default branch before any API call', opts, () => {
  const dir = sandbox();
  writeGoodPr(dir);
  const r = run(dir, stepScript('Check the pull request'), {...checkEnv, GITHUB_REF: 'refs/pull/7/merge'});
  assert.equal(r.status, 1);
  assert.equal(fs.existsSync(path.join(dir, 'calls.log')), false);
});

// ---- the wait ----

const waitEnv = {HEAD, REQUIRED_CHECKS: 'docs-build', TIMEOUT_MINUTES: '1', POLL_INTERVAL: '0'};
const cr = (name, status, conclusion, slug = 'github-actions') => ({
  name,
  status,
  conclusion,
  app: {slug},
});
const writeRuns = (dir, n, runs) =>
  fs.writeFileSync(path.join(dir, `runs-${n}.json`), JSON.stringify({check_runs: runs}));
const waitScript = stepScript('Wait for the required checks');

test('wait passes when the check has succeeded', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs-build', 'completed', 'success')]);
  const r = run(dir, waitScript, waitEnv);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /All required checks succeeded/);
});

test('wait keeps polling while the check is missing, then pending, then passes', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, []);
  writeRuns(dir, 2, [cr('docs-build', 'in_progress', null)]);
  writeRuns(dir, 3, [cr('docs-build', 'completed', 'success')]);
  const r = run(dir, waitScript, waitEnv);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /docs-build=missing/);
  assert.match(r.stdout, /docs-build=pending/);
  assert.equal(fs.readFileSync(path.join(dir, 'poll'), 'utf8').trim(), '3');
});

for (const conclusion of ['failure', 'cancelled', 'skipped', 'neutral', 'timed_out']) {
  test(`wait fails at once on a ${conclusion} check`, opts, () => {
    const dir = sandbox();
    writeRuns(dir, 1, [cr('docs-build', 'completed', conclusion)]);
    const r = run(dir, waitScript, waitEnv);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /did not succeed/);
    assert.equal(fs.readFileSync(path.join(dir, 'poll'), 'utf8').trim(), '1');
  });
}

test('wait does not accept a check of that name from another app', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs-build', 'completed', 'success', 'some-other-app')]);
  // It never appears from github-actions, so the job would wait until the
  // timeout. Set the deadline to now so the test does not.
  const quick = run(dir, waitScript.replace('deadline=$((SECONDS + TIMEOUT_MINUTES * 60))', 'deadline=$SECONDS'), waitEnv);
  assert.equal(quick.status, 1, quick.stdout + quick.stderr);
  assert.match(quick.stdout, /docs-build=missing/);
  assert.match(quick.stdout, /Timed out/);
});

test('wait times out when the check never finishes', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs-build', 'queued', null)]);
  const r = run(dir, waitScript.replace('deadline=$((SECONDS + TIMEOUT_MINUTES * 60))', 'deadline=$SECONDS'), waitEnv);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Timed out/);
});

test('wait needs every named check, and fails if one of them fails', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs-build', 'completed', 'success'), cr('lint', 'completed', 'failure')]);
  const r = run(dir, waitScript, {...waitEnv, REQUIRED_CHECKS: ' docs-build , lint '});
  assert.equal(r.status, 1);
  assert.match(r.stdout, /lint=failure/);
  assert.match(r.stdout, /docs-build=success/);
});

test('wait refuses an empty check list and a bad timeout', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs-build', 'completed', 'success')]);
  assert.equal(run(dir, waitScript, {...waitEnv, REQUIRED_CHECKS: ' , '}).status, 1);
  assert.equal(run(dir, waitScript, {...waitEnv, TIMEOUT_MINUTES: '0'}).status, 1);
  assert.equal(run(dir, waitScript, {...waitEnv, TIMEOUT_MINUTES: '5; rm -rf /'}).status, 1);
});

// ---- the head recheck ----

const headScript = stepScript('Confirm the head did not move');
test('head recheck passes for the same head and fails when it moved or closed', opts, () => {
  const dir = sandbox();
  const env = {PR_NUMBER: '7', HEAD};
  const put = (state, sha) => fs.writeFileSync(path.join(dir, 'pr.json'), JSON.stringify({state, head: {sha}}));
  put('open', HEAD);
  assert.equal(run(dir, headScript, env).status, 0);
  put('open', 'd'.repeat(40));
  assert.equal(run(dir, headScript, env).status, 1);
  put('closed', HEAD);
  assert.equal(run(dir, headScript, env).status, 1);
});
