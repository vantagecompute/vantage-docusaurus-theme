import path from 'node:path';

export const MERMAID_CLIENT = '@docusaurus/theme-mermaid/client';

/** The stub used when a site does not install `@docusaurus/theme-mermaid`. */
export const MERMAID_CLIENT_STUB = path.resolve(__dirname, '../src/stubs/theme-mermaid-client.js');

/**
 * Webpack aliases that keep the theme's Mermaid component buildable.
 *
 * `@docusaurus/theme-mermaid` is an optional peer. When the site cannot
 * resolve it, its client module is aliased to a stub. When the site can, no
 * alias is set and the real module is used.
 */
export function mermaidClientAlias(siteDir: string): Record<string, string> {
  try {
    require.resolve(MERMAID_CLIENT, {paths: [siteDir]});
    return {};
  } catch {
    return {[`${MERMAID_CLIENT}$`]: MERMAID_CLIENT_STUB};
  }
}
