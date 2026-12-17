# @vantagecompute/docusaurus-theme

Shared Docusaurus theme for all Vantage Compute documentation sites. Provides the Vantage design system (CSS tokens, typography, dark/light themes), brand assets (Satoshi fonts, SVG icons, logo), and common theme component overrides.

## Installation

```bash
yarn add @vantagecompute/docusaurus-theme
```

A spoke can put theme patch releases on its live site on its own through the
reusable workflow `.github/workflows/spoke-theme-update.yml` (the hub uses
`theme-automerge.yml`). See
[Installation: theme patch releases in a spoke](https://docs.vantagecompute.ai/developer/docusaurus-theme/installation#theme-patch-releases-in-a-spoke).

Every spoke caller must grant `checks: read`, even one that builds the docs in
the workflow: the new `wait` job asks for it, and without it the run fails at
startup. A spoke whose docs build needs more than `yarn build` also sets
`required-checks` (names of its own CI checks). The workflow then waits for
those checks on the pull request head instead of building, and pins the merge
to that head.

A spoke with a tag ruleset uses the theme publisher App's key to push the
refresh tag. Other spokes need no key. The hub workflow uses the same App to
merge the theme patch pull request, after the checks you name have passed.
Store the key only as a
secret of a protected environment (`docs-refresh` for a spoke,
`theme-automerge` for the hub) with a deployment branch rule for `main` only.
Do not store it as a repository secret or as a Dependabot secret: a pull
request run must never hold it. The hub's caller workflow needs a
`workflow_dispatch` trigger with a `pr-number` input, and it passes
`app-client-id` and `required-checks`. See
[Installation: the hub](https://docs.vantagecompute.ai/developer/docusaurus-theme/installation#the-hub).

## Usage

Add the theme to your `docusaurus.config.js`:

```js
const {
  staticDir,
  rehypeTabsTransform,
  getProjectVersion,
  vantagePrism,
} = require('@vantagecompute/docusaurus-theme');

const projectVersion = getProjectVersion();

const config = {
  title: 'my-project',

  // The project version belongs here, not in the navbar title: a title that
  // grows and shrinks reflows the header on every release.
  tagline: `What this project does (${projectVersion})`,

  // Add the Vantage theme. Its one option is the external buttons on the
  // developer navbar: at most two, each a label and an absolute url.
  themes: [
    ['@vantagecompute/docusaurus-theme', {
      navbarLinks: [
        {label: 'GitHub', url: 'https://github.com/vantagecompute/my-project'},
        {label: 'PyPI', url: 'https://pypi.org/project/my-project/'},
      ],
    }],
  ],

  // Serve shared static assets (fonts, icons, brand mark)
  staticDirectories: ['static', staticDir],

  presets: [
    ['classic', {
      docs: {
        // Optional: use the shared rehype plugin for lowercase <tabs>/<tabitem> support
        rehypePlugins: [rehypeTabsTransform],
      },
      // Do NOT set customCss - the theme injects it automatically
    }],
  ],

  themeConfig: {
    // No navbar and no footer here: the theme renders both. A site under
    // /developer/ gets the developer navbar, anything else the public one.
    // Code block colours and languages, shared by every Vantage site.
    prism: vantagePrism,
  },
};
```

## What's included

### Design System CSS
The full Vantage design system (`custom.css`) is automatically loaded as a client module. It provides:
- **Design tokens**: Ink (neutral) and Iris (accent) color palettes with CSS variables
- **Dark/light themes**: Complete dark mode support
- **Typography**: Satoshi + Open Sans body, JetBrains Mono code
- **Component styles**: Navbar, sidebar, TOC, admonitions/callouts, tables, code blocks, breadcrumbs, tabs, guided how-to steps, and more

### Brand Assets (static files)
Served from the package once `staticDir` is in your `staticDirectories`, so no site needs its own copy:
- **Fonts**: Satoshi (Regular, Medium, Bold + italics) as `.woff` files
- **Icons**: Sun/moon toggles, search, external link, GitHub, chevron SVGs
- **Brand mark**: `vantage-logo-color.svg`, the current Vantage mark, used by
  the theme's navbar. It has no dark variant on purpose: the one colour mark
  is drawn to read in both colour modes.
- **Legacy logo**: `vantage-logo.svg`, the older monochrome mark. Kept for the
  `vantage-docs` hub, which still points at it. New sites should use the
  brand mark above.
- **Favicon**: `favicon.ico`

### Theme Component Overrides
| Component | What it changes |
|---|---|
| `Navbar/Content` | The whole navbar, in a public or a developer variant chosen from `baseUrl` (0.5.0) |
| `Navbar/Logo` | The brand link with the variant's baked href |
| `Navbar/CenterTitle` | The developer navbar's centre group: the title (a link to the site's own home, so a page with its own navigation, such as an API reference, always leads back to the docs), the version badge and the spoke search (0.5.8) |
| `Navbar/MobileSidebar/PrimaryMenu` | The developer navbar's external buttons, in the mobile drawer (0.5.0) |
| `Navbar/SiteActions` | An empty slot in the public navbar for a site's own controls (0.5.0) |
| `SpokeSearch` | The developer navbar's search. The theme indexes each spoke's build with Pagefind, so results stay inside the spoke (0.5.8) |
| `Navbar/MobileSidebar/SecondaryMenu` | A clean secondary-menu render |
| `Footer` | Renders nothing (0.5.0) |
| `ColorModeToggle` | Sun and moon SVG icons in place of the default toggle |
| `DocBreadcrumbs` | Full-path breadcrumbs instead of the truncated default |
| `Tabs` | A workaround for a Docusaurus 3.10 crash |
| `MDXComponents` | Every markdown `table` renders inside a scroll region (0.4.9); tables fill the column and wrap, and scroll only below their cells' minimum width |
| `Mermaid` | Every diagram in the Vantage palette and type, at its natural size in a framed scroll region, rendered once the web fonts load so no label is cut off. Takes effect only with the Vantage theme listed after `@docusaurus/theme-mermaid` in `themes`. `theme-mermaid` is optional: a site without it still builds |

### Utilities
| Export | Description |
|---|---|
| `staticDir` | Absolute path to this package's `static/` directory; add it to `staticDirectories` |
| `rehypeTabsTransform` | Rehype plugin that transforms lowercase `<tabs>`/`<tabitem>` to React components |
| `getProjectVersion()` | Project version inferred from git tags (`git describe --tags --always`), or `"dev"`. Skips `docs-refresh/*` tags, so a refresh shows its release |
| `resolveNavbarVariant(baseUrl)` | The rule that picks the public or developer navbar; exported for tooling |
| `vantagePrism` | Drop-in `themeConfig.prism`: the Vantage light and dark code themes plus the extra grammars every site needs |
| `vantageLightCodeTheme`, `vantageDarkCodeTheme` | The two code themes on their own |
| `VANTAGE_PRISM_LANGUAGES` | The extra grammars in `vantagePrism` (bash, shell-session, powershell, http, ini, toml, hcl, diff, promql) |

### Code block colours

`vantagePrism` replaces each site's own `prism` settings. Its colours are built
from the theme's palette on the same code backgrounds the site already shows
(`--ink-50` light, `--ink-100` dark), and every one meets WCAG AA (4.5:1), also
on a highlighted line; `test/prism.test.cjs` enforces that. It also loads the
grammars prism-react-renderer does not bundle, so bash and friends are
highlighted everywhere.

The theme also widens Prism's bash flag rule, so hyphenated flags such as
`--cloud-account` or `--dry-run` are coloured like `--app`. Stock Prism only
colours single-word flags. This applies to `bash` and `shell-session` blocks on
every site that uses the theme.

A site that needs another language extends the list instead of replacing it:

```js
prism: {
  ...vantagePrism,
  additionalLanguages: [...vantagePrism.additionalLanguages, 'rust'],
},
```

## Customization

### Overriding theme components
Docusaurus uses layered theme resolution. To override any component the shared theme provides, create the same file path in your site's `src/theme/` directory. Your local version takes priority.

```
your-docs-site/
  src/
    theme/
      ColorModeToggle/     ← overrides the package's ColorModeToggle
        index.js
```

### Navbar buttons

```js
themes: [
  ['@vantagecompute/docusaurus-theme', {
    navbarLinks: [
      {label: 'GitHub', url: 'https://github.com/vantagecompute/my-project'},
      {label: 'PyPI', url: 'https://pypi.org/project/my-project/'},
    ],
  }],
],
```

That is the whole navbar surface a site has. See the docs site's Customization
page for the public navbar's `SiteActions` slot.

### Extending CSS
Add your own CSS in `src/css/custom.css` and reference it in your preset config. Your styles will layer on top of the shared design system:

```js
presets: [
  ['classic', {
    theme: {
      customCss: require.resolve('./src/css/custom.css'),
    },
  }],
],
```

### Overriding CSS variables
Override any design token in your custom CSS:

```css
:root {
  --iris-700: #your-brand-color;
  --ifm-color-primary: #your-brand-color;
}
```

## Documentation

Full documentation is published as a spoke site on the Vantage docs hub:

**https://docs.vantagecompute.ai/developer/docusaurus-theme/**

It lives in `docusaurus/` in this repository and installs the theme from npm, so
it renders what consumers actually get rather than the working tree. The
declared range is `^0.4.7`, so patch releases reach the site on the next deploy
with no commit.

```bash
just docs-serve         # local preview at /developer/docusaurus-theme/
just docs-build         # build and link-check
just docs-pin 0.5.0     # move the range across a minor
```

## Development

```bash
yarn install
yarn build    # Compile TypeScript entry point
```

The package uses TypeScript for the plugin entry point (`src/index.cts` -> `lib/index.cjs`). Theme components, CSS, and static assets are shipped as source and resolved by Docusaurus at build time.

`tsconfig.json` deliberately excludes `src/theme`, `src/css` and `src/utils`: only the entry point is compiled here, and everything else is compiled by each consuming site's own toolchain.

## Releasing

```bash
just release 0.4.8
```

Bumps `package.json`, commits, tags, pushes, and creates the GitHub release. Publishing to npm runs in CI on `release: published`, with provenance attestation. A patch release needs nothing else; a new minor needs `just docs-pin` for the docs site.

## License

MIT
