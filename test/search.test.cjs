// Runs against the compiled output, the same code consumers get. Build first:
//   yarn build && yarn test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {urlForBuiltFile, buildSearchIndex, SEARCH_BUNDLE_DIR} = require('../lib/search.cjs');

test('urlForBuiltFile maps built files to the routes they serve', () => {
  // Routes stay relative to baseUrl; the client adds it (Pagefind's baseUrl).
  assert.equal(urlForBuiltFile('index.html'), '/');
  assert.equal(urlForBuiltFile('installation.html'), '/installation');
  assert.equal(urlForBuiltFile(path.join('reference', 'exports.html')), '/reference/exports');
  assert.equal(urlForBuiltFile(path.join('reference', 'index.html')), '/reference/');
});

function page(body) {
  return `<!doctype html><html lang="en"><head><title>t</title></head><body>
    <nav>Navbar words</nav>
    <main>${body}</main>
  </body></html>`;
}

function fixtureSite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vantage-search-'));
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    page(`<article>
      <nav class="theme-doc-breadcrumbs">Crumbword</nav>
      <h1>Welcome</h1><p>Overview of the zephyrine spoke.</p>
      <footer class="theme-doc-footer">Edit this page</footer>
    </article>`),
  );
  fs.mkdirSync(path.join(dir, 'reference'));
  fs.writeFileSync(
    path.join(dir, 'reference', 'exports.html'),
    page('<article><h1>Exports</h1><p>The quillfeather export.</p></article>'),
  );
  // No <article>: not a doc page, so it must not be indexed.
  fs.writeFileSync(path.join(dir, '404.html'), page('<h1>Page not found</h1>'));
  return dir;
}

test('buildSearchIndex indexes doc pages only and writes the bundle', async () => {
  const dir = fixtureSite();
  try {
    const {pageCount, bundleDir} = await buildSearchIndex(dir);
    assert.equal(pageCount, 2, 'index.html and reference/exports.html; not 404.html');
    assert.equal(bundleDir, path.join(dir, SEARCH_BUNDLE_DIR));
    assert.ok(fs.existsSync(path.join(bundleDir, 'pagefind.js')), 'client script written');
    assert.ok(fs.existsSync(path.join(bundleDir, 'pagefind-entry.json')), 'entry manifest written');

    // A second build over the same output must not index the bundle itself.
    const again = await buildSearchIndex(dir);
    assert.equal(again.pageCount, 2);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
