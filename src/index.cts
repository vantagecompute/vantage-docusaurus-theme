import path from 'node:path';
import {execSync} from 'node:child_process';
import type {LoadContext, OptionValidationContext, Plugin} from '@docusaurus/types';
import {
  LOGO_HREF,
  resolveNavbarVariant,
  validateVantageThemeOptions,
  type ResolvedVantageThemeOptions,
  type VantageThemeOptions,
} from './options.cjs';
import {buildSearchIndex} from './search.cjs';
import {mermaidClientAlias} from './mermaid.cjs';

export type {NavbarLink, NavbarVariant, VantageThemeOptions} from './options.cjs';
export {LOGO_HREF, MAX_NAVBAR_LINKS, resolveNavbarVariant} from './options.cjs';
export {
  vantagePrism,
  vantageLightCodeTheme,
  vantageDarkCodeTheme,
  VANTAGE_PRISM_LANGUAGES,
  LIGHT_CODE_PALETTE,
  DARK_CODE_PALETTE,
} from './prism.cjs';
export type {VantageCodeTheme} from './prism.cjs';

/**
 * Shape of the global data the theme's client components read through
 * `usePluginData('@vantagecompute/docusaurus-theme')`.
 */
export interface VantageThemeGlobalData {
  variant: 'public' | 'developer';
  logoHref: string;
  navbarLinks: ResolvedVantageThemeOptions['navbarLinks'];
}

export default function themeVantage(
  context: LoadContext,
  options: ResolvedVantageThemeOptions,
): Plugin {
  const variant = resolveNavbarVariant(context.baseUrl);
  const globalData: VantageThemeGlobalData = {
    variant,
    logoHref: LOGO_HREF[variant],
    navbarLinks: options.navbarLinks,
  };

  return {
    name: '@vantagecompute/docusaurus-theme',

    getThemePath() {
      return path.resolve(__dirname, '../src/theme');
    },

    getPathsToWatch() {
      return [path.resolve(__dirname, '../src/theme/**/*.{js,jsx,ts,tsx,css}')];
    },

    getClientModules() {
      return [path.resolve(__dirname, '../src/css/custom.css')];
    },

    // The navbar variant and the external buttons reach the client this way.
    // Nothing in themeConfig.navbar is read by the theme's components.
    contentLoaded({actions}) {
      actions.setGlobalData(globalData);
    },

    // Sites without @docusaurus/theme-mermaid get a stub for its client
    // module, so the theme's Mermaid component still compiles (see
    // src/mermaid.cts).
    //
    // The server render compiles SpokeSearch's import() of the Pagefind
    // bundle into a require() of an expression, and webpack warns that it
    // cannot resolve it. That code only runs in the browser, where the
    // import() stays native, so the warning is dropped for this one module.
    configureWebpack(_config, isServer) {
      return {
        resolve: {alias: mermaidClientAlias(context.siteDir)},
        ...(isServer && {
          ignoreWarnings: [
            {
              module: /SpokeSearch[\\/]index\.jsx$/,
              message: /the request of a dependency is an expression/,
            },
          ],
        }),
      };
    },

    // Developer spokes get a search index built from their own output, which
    // is what scopes the navbar search to the spoke (see src/search.cts). The
    // public site uses Algolia and is left alone. Production builds only:
    // Docusaurus does not call postBuild for `docusaurus start`.
    async postBuild({outDir}) {
      if (variant !== 'developer') return;
      const {pageCount} = await buildSearchIndex(outDir);
      console.log(`[@vantagecompute/docusaurus-theme] Search index: ${pageCount} pages.`);
    },
  };
}

/**
 * Docusaurus calls this before the plugin factory. Hand-rolled rather than Joi
 * so the package carries no validation dependency; see src/options.cts.
 */
export function validateOptions({
  options,
}: OptionValidationContext<VantageThemeOptions | undefined, ResolvedVantageThemeOptions>):
  ResolvedVantageThemeOptions {
  return validateVantageThemeOptions(options);
}

/**
 * Returns the absolute path to this package's static directory.
 * Add this to your `staticDirectories` in docusaurus.config.js:
 *
 * ```js
 * const { staticDir } = require('@vantagecompute/docusaurus-theme');
 * module.exports = {
 *   staticDirectories: ['static', staticDir],
 * };
 * ```
 */
export const staticDir = path.resolve(__dirname, '../static');

/** Tags made by the spoke theme refresh. They are not releases. */
export const REFRESH_TAG_GLOB = 'docs-refresh/*';

/**
 * Infer the project version from git tags via `git describe --tags --always`.
 * Returns a string like "v0.3.1" (on a tag) or "v0.3.1-3-gabcdef" (between tags).
 * Falls back to "dev" if git is unavailable or no tags exist.
 *
 * Refresh tags (`docs-refresh/<release>+theme-<version>`) never show. A refresh
 * commit is a release plus a theme bump, so on one the badge shows the release
 * it was made from ("v0.3.1"), not "v0.3.1-1-gabcdef".
 *
 * @param cwd Directory to run git in. Defaults to the process directory.
 */
export function getProjectVersion(cwd?: string): string {
  const git = (args: string) =>
    execSync(`git ${args}`, {cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']}).trim();
  try {
    try {
      git(`describe --tags --exact-match --match '${REFRESH_TAG_GLOB}'`);
      return git(`describe --tags --abbrev=0 --exclude '${REFRESH_TAG_GLOB}'`);
    } catch {
      // HEAD is not a refresh commit.
    }
    return git(`describe --tags --always --exclude '${REFRESH_TAG_GLOB}'`);
  } catch {
    return 'dev';
  }
}

// Re-export the rehype utility (plain JS, lives in src/utils/)
export const rehypeTabsTransform = require(path.resolve(__dirname, '../src/utils/rehypeTabsTransform'));
