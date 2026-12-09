---
title: Installation
sidebar_position: 2
---

# Installation

```bash
yarn add @vantagecompute/docusaurus-theme
```

Or with yarn:

```bash
yarn add @vantagecompute/docusaurus-theme
```

## Requirements

| | |
|---|---|
| Node | `>=24.0` |
| Docusaurus | `^3.0.0` |
| React | `^18.0.0` or `^19.0.0` |

Docusaurus and React are peer dependencies: the theme uses whichever copy your
site already installed rather than pulling in a second one. `@docusaurus/core`,
`@docusaurus/plugin-content-docs`, `@docusaurus/theme-common`, `react` and
`react-dom` all have to be present in your site.

The package itself depends only on `clsx` and `unist-util-visit`.

## Declare the range

A caret range on the current minor:

```json
{
  "dependencies": {
    "@vantagecompute/docusaurus-theme": "^0.4.7"
  }
}
```

Below 1.0.0 npm reads a caret as "this minor only", so `^0.4.7` means
`>=0.4.7 <0.5.0`. Patch releases within 0.4.x, which is where fixes land,
arrive on their own. A 0.5.0 does not, so a release that changes the design
deliberately stays a deliberate adoption in each site.

:::caution `yarn install --immutable` will not move this on its own
`yarn install --immutable` installs exactly what the lockfile says, by design,
so a site whose CI uses it stays on whatever version the lockfile was last
regenerated against however wide the range is. That is what you want for a
site that gets published: its build should use only versions a reviewed commit
pinned.

Take new theme releases as lockfile changes instead. Locally:

```bash
yarn up @vantagecompute/docusaurus-theme   # rewrites yarn.lock
```

or let Dependabot open them, with an `npm` entry for the site's directory in
`.github/dependabot.yml`. Do not refresh the theme inside a deploy workflow:
that builds the published site from a version no commit reviewed.
:::

## Auto-merging theme patch releases

A spoke can let theme patch releases (0.5.7 to 0.5.8) merge and deploy with no
human step. The lockfile still changes in a commit, and the docs build must
still pass first. Minor and major releases still come as normal pull requests
for review.

The theme repository holds a reusable workflow,
`.github/workflows/theme-automerge.yml`. It reads the Dependabot metadata of
each pull request. It turns on auto-merge only when the pull request bumps
`@vantagecompute/docusaurus-theme`, and nothing else, by a patch version.

To opt a spoke in:

1. In `.github/dependabot.yml`, give the theme its own group in the `npm`
   entry for the site's directory, and keep it out of any catch-all group:

   ```yaml
   groups:
     theme:
       patterns: ["@vantagecompute/docusaurus-theme"]
       update-types: ["patch"]
     docs-deps:
       patterns: ["*"]
       exclude-patterns: ["@vantagecompute/docusaurus-theme"]
   ```

2. Add a caller workflow, `.github/workflows/theme-automerge.yml`. Pin the
   reusable workflow to a commit SHA:

   ```yaml
   name: Theme auto-merge
   on: pull_request
   permissions:
     contents: read
     pull-requests: read
   jobs:
     automerge:
       uses: vantagecompute/vantage-docusaurus-theme/.github/workflows/theme-automerge.yml@<sha>
       secrets:
         app-private-key: ${{ secrets.VANTAGE_CI_APP_PRIVATE_KEY }}
   ```

3. Make sure a pull request job builds the docs with
   `yarn install --immutable` and the site's build command.
4. Make sure the deploy workflow runs on a push to `main` that changes the
   site's `yarn.lock`. A spoke that deploys only from tags never publishes the
   merged bump.
5. In the repository settings, turn on "Allow auto-merge", and make the docs
   build job a required status check on `main`. Auto-merge waits for required
   checks. A required human review still blocks the merge.
6. Store the CI GitHub App's private key as a **Dependabot** secret named
   `VANTAGE_CI_APP_PRIVATE_KEY`. Runs that Dependabot starts can read
   Dependabot secrets only, not Actions secrets.
7. Make sure the CI GitHub App is installed on the repository, with Contents
   and Pull requests set to read and write.

The merge uses the App's token, not `GITHUB_TOKEN`. A merge made with
`GITHUB_TOKEN` does not start `push` workflows, so the deploy would not run.

## What lands in `node_modules`

The published tarball ships three directories:

| Directory | Contents |
|---|---|
| `lib/` | The compiled plugin entry point (`index.cjs`) and its type declarations |
| `src/` | Theme components, `css/custom.css`, and the rehype utility, shipped as source |
| `static/` | Fonts, icons, the brand mark, the favicon |

Theme components and CSS ship as source on purpose. Docusaurus resolves and
compiles them itself at build time, using your site's own toolchain, so there
is no second Babel or webpack configuration to keep aligned with yours.
