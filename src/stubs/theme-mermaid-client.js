/**
 * Stands in for `@docusaurus/theme-mermaid/client` on sites that do not
 * install `@docusaurus/theme-mermaid` (see src/mermaid.cts).
 *
 * Webpack compiles every theme component, so the theme's Mermaid component
 * must resolve its import even on those sites. Nothing renders it there:
 * only theme-mermaid turns ```mermaid code blocks into <Mermaid>.
 */
export const MermaidContainerClassName = 'docusaurus-mermaid-container';

export function useMermaidConfig() {
  return {};
}

export function useMermaidRenderResult() {
  return null;
}
