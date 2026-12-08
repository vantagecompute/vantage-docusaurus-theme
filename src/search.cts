/**
 * Build-time search for developer spokes.
 *
 * Each spoke is its own Docusaurus build under its own baseUrl, so an index
 * built from one spoke's output holds that spoke's pages and nothing else.
 * That is the whole of the scoping: the search box in a spoke searches the
 * spoke it is on, with no filters and no shared service.
 *
 * The index is Pagefind's. It reads the rendered HTML, not the markdown, so it
 * sees what the reader sees, including MDX components and generated pages.
 * The bundle lands in `<outDir>/pagefind/`, and the client loads it from
 * `<baseUrl>pagefind/pagefind.js` (see src/theme/SpokeSearch).
 */
import {promises as fs} from 'node:fs';
import path from 'node:path';

/** Where the bundle is written, relative to the build output and to baseUrl. */
export const SEARCH_BUNDLE_DIR = 'pagefind';

/**
 * Only the doc body is indexed. Every Docusaurus doc page wraps its content in
 * one <article>; the navbar, sidebar, right-hand TOC and pagination sit
 * outside it. These are the parts inside it that are chrome, not content.
 */
export const EXCLUDE_SELECTORS = [
  '.theme-doc-breadcrumbs',
  '.theme-doc-toc-mobile',
  '.theme-doc-footer',
  '.hash-link',
];

/**
 * The route a built HTML file is served at, relative to the site's baseUrl.
 *
 *   index.html                 -> /
 *   installation.html          -> /installation   (trailingSlash: false)
 *   reference/index.html       -> /reference/     (trailingSlash: true)
 *
 * Pagefind would otherwise keep the `.html` that trailingSlash: false leaves
 * on every file. The baseUrl is not part of it: Pagefind's client puts its
 * `baseUrl` option in front of every result, and SpokeSearch sets that to the
 * site's baseUrl.
 */
export function urlForBuiltFile(relPath: string): string {
  const posix = relPath.split(path.sep).join('/');
  const route = posix.endsWith('index.html')
    ? posix.slice(0, -'index.html'.length)
    : posix.replace(/\.html$/, '');
  return `/${route}`;
}

async function findHtmlFiles(dir: string, root: string): Promise<string[]> {
  const entries = await fs.readdir(dir, {withFileTypes: true});
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // A bundle left by an earlier run is output, not a page.
      if (path.relative(root, full) === SEARCH_BUNDLE_DIR) continue;
      found.push(...(await findHtmlFiles(full, root)));
    } else if (entry.name.endsWith('.html')) {
      found.push(full);
    }
  }
  return found;
}

export interface SearchIndexResult {
  pageCount: number;
  bundleDir: string;
}

/**
 * Index every doc page in a finished build and write the bundle next to it.
 * Pages without an <article> (the 404 page, custom React pages) are skipped:
 * they have no doc body to search. Throws on any Pagefind error, so a broken
 * index fails the build instead of shipping a search box that finds nothing.
 */
export async function buildSearchIndex(outDir: string): Promise<SearchIndexResult> {
  // Pagefind is ESM only. node16 module resolution keeps this a real import()
  // in the compiled CommonJS, instead of turning it into require().
  const pagefind = await import('pagefind');
  const {index, errors: createErrors} = await pagefind.createIndex({
    rootSelector: 'article',
    excludeSelectors: EXCLUDE_SELECTORS,
  });
  if (!index) {
    throw new Error(`Pagefind could not create an index: ${createErrors.join('; ')}`);
  }

  try {
    let pageCount = 0;
    for (const file of await findHtmlFiles(outDir, outDir)) {
      const content = await fs.readFile(file, 'utf8');
      if (!content.includes('<article')) continue;

      const url = urlForBuiltFile(path.relative(outDir, file));
      const {errors} = await index.addHTMLFile({url, content});
      if (errors.length > 0) {
        throw new Error(`Pagefind could not index ${url}: ${errors.join('; ')}`);
      }
      pageCount += 1;
    }

    const bundleDir = path.join(outDir, SEARCH_BUNDLE_DIR);
    const {errors} = await index.writeFiles({outputPath: bundleDir});
    if (errors.length > 0) {
      throw new Error(`Pagefind could not write the bundle: ${errors.join('; ')}`);
    }
    return {pageCount, bundleDir};
  } finally {
    await pagefind.close();
  }
}
