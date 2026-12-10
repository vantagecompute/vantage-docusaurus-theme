// The .github choice for a docs refresh: .github/scripts/choose_github.py.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const script = path.join(__dirname, '..', '.github', 'scripts', 'choose_github.py');
const PIN = 'yarn@4.5.0+sha512.' + 'a'.repeat(128);

const deploy = ({dispatch = true, cond = '', install = 'yarn install --immutable', setup = true}) => `name: Deploy
on:
  push:
    tags: ['v*']
${dispatch ? '  workflow_dispatch:\n' : ''}jobs:
  deploy:
${cond ? `    if: ${cond}\n` : ''}    runs-on: ubuntu-latest
    steps:
${setup ? '      - uses: x/y/.github/actions/setup-yarn@abc\n' : ''}      - run: ${install}
`;

// A repo whose `main` has one deploy workflow and whose tag v1 has another.
function choose({rel, main, lock = '__metadata:\n  version: 8\n', pkg = {packageManager: PIN}}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'choose-github-'));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
  };
  const git = (...args) => execFileSync('git', args, {cwd: dir, env, stdio: 'pipe'});
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), {recursive: true});
    fs.writeFileSync(path.join(dir, file), text);
  };
  git('init', '-q', '-b', 'main');
  write('docusaurus/yarn.lock', lock);
  write('docusaurus/package.json', JSON.stringify(pkg));
  write('.github/workflows/deploy-docs.yml', rel);
  git('add', '-A');
  git('commit', '-q', '-m', 'release');
  git('tag', 'v1');
  write('.github/workflows/deploy-docs.yml', main);
  git('commit', '-qam', 'main');
  // The workflow fetches everything, so the default branch is origin/main.
  git('update-ref', 'refs/remotes/origin/main', 'main');
  git('checkout', '-q', '--detach', 'v1');
  const out = execFileSync('python3', ['-I', script, '--default', 'origin/main'], {cwd: dir, env}).toString();
  return Object.fromEntries(out.trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
}

test('keeps the release .github when its deploy accepts a refresh', () => {
  const r = choose({rel: deploy({}), main: deploy({install: 'npm ci', setup: false})});
  assert.equal(r.source, 'release');
});

test('uses main when the release has no workflow_dispatch and both install the same way', () => {
  const r = choose({rel: deploy({dispatch: false}), main: deploy({})});
  assert.equal(r.source, 'main');
  assert.match(r.reason, /no workflow_dispatch/);
});

test('uses main when the release job if rejects a refresh tag', () => {
  const r = choose({rel: deploy({cond: "startsWith(github.ref, 'refs/tags/v')"}), main: deploy({})});
  assert.equal(r.source, 'main');
  assert.match(r.reason, /rejects docs-refresh/);
});

test('an if that also accepts docs-refresh keeps the release .github', () => {
  const cond = "startsWith(github.ref, 'refs/tags/v') || startsWith(github.ref, 'refs/tags/docs-refresh/')";
  assert.equal(choose({rel: deploy({cond}), main: deploy({})}).source, 'release');
});

test('skips when main installs with Yarn 4 but the release locks with Yarn 1', () => {
  const r = choose({
    rel: deploy({dispatch: false, install: 'yarn install --frozen-lockfile', setup: false}),
    main: deploy({}),
    lock: '# yarn lockfile v1\n',
    pkg: {},
  });
  assert.equal(r.source, 'skip');
  assert.equal(r.tool, 'yarn1');
  assert.match(r.reason, /needs a new release/);
});

test('skips when setup-yarn needs a packageManager the release lacks', () => {
  const r = choose({rel: deploy({dispatch: false}), main: deploy({}), pkg: {}});
  assert.equal(r.source, 'skip');
  assert.match(r.reason, /packageManager/);
});
