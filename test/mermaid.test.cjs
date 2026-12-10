// Runs against the compiled output. Build first: yarn build && yarn test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {mermaidClientAlias, MERMAID_CLIENT_STUB} = require('../lib/mermaid.cjs');
const stubExports = ['MermaidContainerClassName', 'useMermaidConfig', 'useMermaidRenderResult'];

test('a site without theme-mermaid gets the stub', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-mermaid-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  assert.deepEqual(mermaidClientAlias(dir), {
    '@docusaurus/theme-mermaid/client$': MERMAID_CLIENT_STUB,
  });
  assert.ok(fs.existsSync(MERMAID_CLIENT_STUB));
});

// A fake package, so this test does not need docusaurus/ installed (CI's test
// job installs only the root workspace).
test('a site with theme-mermaid gets no alias', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-mermaid-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const pkg = path.join(dir, 'node_modules/@docusaurus/theme-mermaid');
  fs.mkdirSync(pkg, {recursive: true});
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({
    name: '@docusaurus/theme-mermaid',
    exports: {'./client': './client.js'},
  }));
  fs.writeFileSync(path.join(pkg, 'client.js'), '');
  assert.deepEqual(mermaidClientAlias(dir), {});
});

test('the stub exports every name the Mermaid component imports', () => {
  const component = fs.readFileSync(
    path.resolve(__dirname, '../src/theme/Mermaid/index.js'), 'utf8');
  const imported = component.match(/import \{([^}]*)\} from '@docusaurus\/theme-mermaid\/client'/);
  const names = imported[1].split(',').map((s) => s.trim()).filter(Boolean).sort();
  assert.deepEqual(names, [...stubExports].sort());
  const stub = fs.readFileSync(MERMAID_CLIENT_STUB, 'utf8');
  for (const name of stubExports) assert.match(stub, new RegExp(`export (const|function) ${name}\\b`));
});
