// Runs against the compiled output, the same code consumers get. Build first:
//   yarn build && yarn test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const {getProjectVersion} = require('../lib/index.cjs');

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-version-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      stdio: 'pipe',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.com',
      },
    });
  git('init', '-q');
  const commit = (msg) => git('commit', '-q', '--allow-empty', '-m', msg);
  return {dir, git, commit};
}

test('getProjectVersion returns the release tag on a release', (t) => {
  const r = repo();
  t.after(() => fs.rmSync(r.dir, {recursive: true, force: true}));
  r.commit('one');
  r.git('tag', 'v1.2.3');
  assert.equal(getProjectVersion(r.dir), 'v1.2.3');
});

test('getProjectVersion shows the release, not the refresh tag, on a refresh commit', (t) => {
  const r = repo();
  t.after(() => fs.rmSync(r.dir, {recursive: true, force: true}));
  r.commit('release');
  r.git('tag', 'v1.2.3');
  r.commit('theme bump');
  r.git('tag', 'docs-refresh/v1.2.3+theme-0.5.9');
  assert.equal(getProjectVersion(r.dir), 'v1.2.3');
});

test('getProjectVersion ignores refresh tags between releases', (t) => {
  const r = repo();
  t.after(() => fs.rmSync(r.dir, {recursive: true, force: true}));
  r.commit('release');
  r.git('tag', 'v1.2.3');
  r.commit('refresh');
  r.git('tag', 'docs-refresh/v1.2.3+theme-0.5.9');
  r.commit('later work');
  assert.match(getProjectVersion(r.dir), /^v1\.2\.3-2-g[0-9a-f]+$/);
});

test('getProjectVersion falls back to dev outside git', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-version-nogit-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  assert.equal(getProjectVersion(dir), 'dev');
});
