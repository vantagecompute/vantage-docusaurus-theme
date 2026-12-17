'use strict';

// Tests for the pull request path of .github/workflows/spoke-theme-update.yml:
//   1. which jobs run for each outcome of `build` and `wait` (the job `if`
//      conditions, run through a small model of GitHub's rules), and
//   2. .github/scripts/wait-for-checks.sh against a fake `gh`.
// There is no YAML library in this repository, so the jobs are read with a
// small line parser that fits the layout of this one file.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WORKFLOW = path.join(ROOT, '.github', 'workflows', 'spoke-theme-update.yml');
const SCRIPT = path.join(ROOT, '.github', 'scripts', 'wait-for-checks.sh');
const text = fs.readFileSync(WORKFLOW, 'utf8');

// ---- read the jobs ----

function readJobs() {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === 'jobs:');
  const jobs = {};
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    let m = /^  ([a-z]+):$/.exec(l);
    if (m) {
      cur = jobs[m[1]] = {name: m[1], needs: [], ifExpr: null, body: []};
      continue;
    }
    if (!cur) continue;
    cur.body.push(l);
    m = /^    needs: (.*)$/.exec(l);
    if (m) cur.needs = m[1].replace(/[[\]]/g, '').split(',').map((s) => s.trim());
    m = /^    if: (>-)?(.*)$/.exec(l);
    if (m) {
      let expr = m[2].trim();
      if (m[1]) {
        for (let j = i + 1; j < lines.length && lines[j].startsWith('      '); j++) {
          expr += ' ' + lines[j].trim();
        }
      }
      cur.ifExpr = expr;
    }
  }
  return jobs;
}
const jobs = readJobs();

// ---- a model of GitHub's job `if` rules ----
// A job whose `if` has no status function gets an implicit success(): it is
// skipped unless every needed job succeeded. A job that has one is evaluated
// whatever happened before. failure() is true when any ancestor job failed.

const STATUS_FN = /\b(always|failure|success|cancelled)\(\)/;

function evaluate(expr, ctx, status) {
  const js = expr
    .replace(/inputs\.([A-Za-z-]+)/g, 'inputs["$1"]')
    .replace(/(?<![!=])==(?!=)/g, '===')
    .replace(/!=(?!=)/g, '!==');
  const fns = {
    always: () => true,
    cancelled: () => status.cancelled,
    failure: () => status.failure,
    success: () => !status.cancelled && !status.failure,
  };
  // eslint-disable-next-line no-new-func
  return Boolean(new Function('needs', 'inputs', 'github', ...Object.keys(fns), `return (${js});`)(
    ctx.needs, ctx.inputs, ctx.github, ...Object.values(fns),
  ));
}

function simulate({event = 'pull_request', requiredChecks = '', merge = true, decideRun = true,
  build = 'success', wait = 'success', cancelledRun = false}) {
  const inputs = {'required-checks': requiredChecks, merge};
  const github = {event_name: event};
  const result = {decide: 'success'};
  const outputs = {decide: {run: String(decideRun)}};
  const outcome = {build, wait};
  const order = ['decide', 'build', 'wait', 'merge', 'dispatch'];
  const ancestors = (name) => {
    const out = new Set();
    const walk = (n) => jobs[n].needs.forEach((d) => { if (!out.has(d)) { out.add(d); walk(d); } });
    walk(name);
    return [...out];
  };
  for (const name of order) {
    if (name === 'decide') continue;
    const job = jobs[name];
    const needs = {};
    for (const n of job.needs) needs[n] = {result: result[n], outputs: outputs[n] || {}};
    const failure = ancestors(name).some((a) => result[a] === 'failure');
    const status = {cancelled: cancelledRun, failure};
    let run;
    if (job.ifExpr && STATUS_FN.test(job.ifExpr)) {
      run = evaluate(job.ifExpr, {needs, inputs, github}, status);
    } else {
      const upstreamOk = job.needs.every((n) => result[n] === 'success');
      run = upstreamOk && !cancelledRun && (job.ifExpr ? evaluate(job.ifExpr, {needs, inputs, github}, status) : true);
    }
    result[name] = run ? (outcome[name] || 'success') : 'skipped';
    if (run && cancelledRun && outcome[name] === undefined) result[name] = 'cancelled';
  }
  return result;
}

test('the jobs are read as expected', () => {
  assert.deepEqual(Object.keys(jobs), ['decide', 'build', 'wait', 'merge', 'dispatch', 'plan', 'bump', 'push']);
  assert.deepEqual(jobs.merge.needs, ['build', 'wait']);
  assert.deepEqual(jobs.dispatch.needs, ['decide', 'build', 'wait']);
});

test('no required-checks: build runs, wait is skipped, merge and dispatch follow build', () => {
  const r = simulate({});
  assert.deepEqual([r.build, r.wait, r.merge, r.dispatch], ['success', 'skipped', 'success', 'success']);
});

test('no required-checks: a failed build stops merge and dispatch', () => {
  const r = simulate({build: 'failure'});
  assert.deepEqual([r.build, r.wait, r.merge, r.dispatch], ['failure', 'skipped', 'skipped', 'skipped']);
});

test('required-checks: wait runs, build is skipped, merge and dispatch follow wait', () => {
  const r = simulate({requiredChecks: 'docs site build'});
  assert.deepEqual([r.build, r.wait, r.merge, r.dispatch], ['skipped', 'success', 'success', 'success']);
});

for (const bad of ['failure', 'cancelled']) {
  test(`required-checks: a ${bad} wait stops merge and dispatch`, () => {
    const r = simulate({requiredChecks: 'docs site build', wait: bad});
    assert.equal(r.build, 'skipped');
    assert.equal(r.merge, 'skipped');
    assert.equal(r.dispatch, 'skipped');
  });
}

test('a cancelled run stops merge and dispatch even after a green wait', () => {
  const r = simulate({requiredChecks: 'docs site build', cancelledRun: true});
  assert.equal(r.merge, 'skipped');
  assert.equal(r.dispatch, 'skipped');
});

test('decide says no: nothing runs, with or without required-checks', () => {
  for (const requiredChecks of ['', 'docs site build']) {
    const r = simulate({decideRun: false, requiredChecks});
    assert.deepEqual([r.build, r.wait, r.merge, r.dispatch], ['skipped', 'skipped', 'skipped', 'skipped']);
  }
});

test('merge: false skips merge only, and the refresh still starts', () => {
  for (const requiredChecks of ['', 'docs site build']) {
    const r = simulate({merge: false, requiredChecks});
    assert.equal(r.merge, 'skipped');
    assert.equal(r.dispatch, 'success');
  }
});

test('a workflow_dispatch run runs none of build, wait, merge, dispatch', () => {
  for (const requiredChecks of ['', 'docs site build']) {
    const r = simulate({event: 'workflow_dispatch', requiredChecks});
    assert.deepEqual([r.build, r.wait, r.merge, r.dispatch], ['skipped', 'skipped', 'skipped', 'skipped']);
  }
});

test('dispatch does not need merge', () => {
  assert.equal(jobs.dispatch.needs.includes('merge'), false);
});

// ---- the merge and the key ----

test('both merge attempts are pinned to the checked head', () => {
  const run = jobs.merge.body.join('\n');
  const merges = run.match(/gh pr merge [^\n]*/g);
  assert.equal(merges.length, 2);
  for (const m of merges) assert.match(m, /--match-head-commit "\$HEAD"/);
  assert.match(run, /HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
});

test('the pull request jobs hold no App key and name no environment', () => {
  for (const name of ['decide', 'build', 'wait', 'merge', 'dispatch']) {
    const body = jobs[name].body.join('\n');
    assert.doesNotMatch(body, /app-private-key|app-token|environment:/, name);
  }
});

test('wait asks for checks: read and runs no package manager', () => {
  const body = jobs.wait.body.join('\n');
  assert.match(body, /checks: read/);
  assert.doesNotMatch(body, /yarn|npm|setup-node/);
});

// ---- the wait script ----

const haveTools = ['bash', 'jq'].every((t) => spawnSync('sh', ['-c', `command -v ${t}`]).status === 0);
const opts = {skip: haveTools ? false : 'bash and jq are needed'};

const FAKE_GH = `#!/usr/bin/env bash
set -euo pipefail
[ "$1" = api ] || { echo "fake gh: unsupported: $*" >&2; exit 2; }
shift
endpoint=
while [ $# -gt 0 ]; do
  case "$1" in
    --jq) shift 2 ;;
    --paginate) shift ;;
    *) endpoint="$1"; shift ;;
  esac
done
n=$(cat "$FAKE_DIR/poll" 2>/dev/null || echo 0)
echo $((n + 1)) > "$FAKE_DIR/poll"
f="$FAKE_DIR/runs-$((n + 1)).json"
[ -f "$f" ] || f=$(ls "$FAKE_DIR"/runs-*.json | sort -V | tail -1)
echo "$endpoint" >> "$FAKE_DIR/calls.log"
jq -c '.check_runs[]' "$f"
`;

const HEAD = 'a'.repeat(40);
const RUN_ID = '555';

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spoke-wait-'));
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.mkdirSync(path.join(dir, 'tmp'));
  fs.writeFileSync(path.join(dir, 'bin', 'gh'), FAKE_GH, {mode: 0o755});
  return dir;
}
const runWait = (dir, env) =>
  spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
      FAKE_DIR: dir,
      RUNNER_TEMP: path.join(dir, 'tmp'),
      GITHUB_REPOSITORY: 'acme/spoke',
      HEAD,
      REQUIRED_CHECKS: 'docs site build',
      TIMEOUT_MINUTES: '1',
      POLL_INTERVAL: '0',
      OWN_RUN_ID: RUN_ID,
      ...env,
    },
  });
const cr = (name, status, conclusion, {slug = 'github-actions', run = '111'} = {}) => ({
  name,
  status,
  conclusion,
  app: {slug},
  details_url: `https://github.com/acme/spoke/actions/runs/${run}/job/9`,
});
const writeRuns = (dir, n, runs) =>
  fs.writeFileSync(path.join(dir, `runs-${n}.json`), JSON.stringify({check_runs: runs}));
// Make the deadline pass at once, so a check that never finishes ends the test.
const quick = (env = {}) => ({...env, BASH_ENV: ''});
const instantDeadline = (dir) => {
  const copy = path.join(dir, 'wait-quick.sh');
  fs.writeFileSync(copy, fs.readFileSync(SCRIPT, 'utf8').replace(
    'deadline=$((SECONDS + TIMEOUT_MINUTES * 60))', 'deadline=$SECONDS'));
  return copy;
};
const runQuick = (dir, env) =>
  spawnSync('bash', [instantDeadline(dir)], {
    encoding: 'utf8',
    env: {
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
      FAKE_DIR: dir, RUNNER_TEMP: path.join(dir, 'tmp'), GITHUB_REPOSITORY: 'acme/spoke',
      HEAD, REQUIRED_CHECKS: 'docs site build', TIMEOUT_MINUTES: '1', POLL_INTERVAL: '0',
      OWN_RUN_ID: RUN_ID, ...quick(env),
    },
  });

test('script passes when the named check has succeeded (name with spaces)', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs site build', 'completed', 'success')]);
  const r = runWait(dir, {});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /docs site build=success/);
  assert.match(r.stdout, /All required checks succeeded/);
  assert.match(fs.readFileSync(path.join(dir, 'calls.log'), 'utf8'), new RegExp(`commits/${HEAD}/check-runs`));
});

test('script keeps polling while the check is missing, then pending, then passes', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, []);
  writeRuns(dir, 2, [cr('docs site build', 'in_progress', null)]);
  writeRuns(dir, 3, [cr('docs site build', 'completed', 'success')]);
  const r = runWait(dir, {});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /=missing/);
  assert.match(r.stdout, /=pending/);
  assert.equal(fs.readFileSync(path.join(dir, 'poll'), 'utf8').trim(), '3');
});

for (const conclusion of ['failure', 'cancelled', 'skipped', 'neutral', 'timed_out']) {
  test(`script fails at once on a ${conclusion} check`, opts, () => {
    const dir = sandbox();
    writeRuns(dir, 1, [cr('docs site build', 'completed', conclusion)]);
    const r = runWait(dir, {});
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /did not succeed/);
    assert.equal(fs.readFileSync(path.join(dir, 'poll'), 'utf8').trim(), '1');
  });
}

test('script does not accept a check of that name from another app', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs site build', 'completed', 'success', {slug: 'some-other-app'})]);
  const r = runQuick(dir, {});
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /=missing/);
  assert.match(r.stdout, /Timed out/);
});

test('script never waits for a check of its own workflow run', opts, () => {
  const dir = sandbox();
  // The only check of that name belongs to this run (a job of the caller).
  writeRuns(dir, 1, [cr('wait', 'in_progress', null, {run: RUN_ID})]);
  const own = runQuick(dir, {REQUIRED_CHECKS: 'wait'});
  assert.equal(own.status, 1, own.stdout + own.stderr);
  assert.match(own.stdout, /wait=missing/);
  // A successful check of the same name from another run still counts.
  writeRuns(dir, 1, [cr('wait', 'in_progress', null, {run: RUN_ID}), cr('wait', 'completed', 'success', {run: '222'})]);
  const other = runWait(dir, {REQUIRED_CHECKS: 'wait'});
  assert.equal(other.status, 0, other.stdout + other.stderr);
});

test('script times out when the check never finishes', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs site build', 'queued', null)]);
  const r = runQuick(dir, {});
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Timed out/);
});

test('script needs every named check, and fails if one of them fails', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs site build', 'completed', 'success'), cr('lint', 'completed', 'failure')]);
  const r = runWait(dir, {REQUIRED_CHECKS: ' docs site build , lint '});
  assert.equal(r.status, 1);
  assert.match(r.stdout, /lint=failure/);
  assert.match(r.stdout, /docs site build=success/);
});

test('script refuses an empty list, a bad timeout, a bad head and a bad run id', opts, () => {
  const dir = sandbox();
  writeRuns(dir, 1, [cr('docs site build', 'completed', 'success')]);
  assert.equal(runWait(dir, {REQUIRED_CHECKS: ' , '}).status, 1);
  assert.equal(runWait(dir, {TIMEOUT_MINUTES: '0'}).status, 1);
  assert.equal(runWait(dir, {TIMEOUT_MINUTES: '5; rm -rf /'}).status, 1);
  assert.equal(runWait(dir, {HEAD: 'main'}).status, 1);
  assert.equal(runWait(dir, {OWN_RUN_ID: '1/../2'}).status, 1);
});
