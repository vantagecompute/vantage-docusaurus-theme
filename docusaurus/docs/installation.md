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
regenerated against however wide the range is. A normal build uses only the
versions a commit pinned.

Take new theme releases as lockfile changes. Locally:

```bash
yarn up @vantagecompute/docusaurus-theme   # rewrites yarn.lock
```

or let Dependabot open them, with an `npm` entry for the site's directory in
`.github/dependabot.yml`. A spoke can also apply theme patch releases on its
own, as the next section describes.
:::

## Theme patch releases in a spoke

A spoke deploys only from a git tag. The AWS role for each spoke trusts
`refs/tags/*` and nothing else, so that nobody can publish docs by pushing a
branch. A theme patch release therefore does not reach a spoke's live site
until the spoke makes its next release, unless the spoke opts in to the
**spoke theme update**.

The spoke theme update is the reusable workflow
`.github/workflows/spoke-theme-update.yml` in this repository. It makes a
**refresh commit**:

```text
latest release tag
  + the theme bumped to the new patch version (yarn up, nothing else)
  + .github/ of the release, or of main when the release cannot run a refresh
```

It tags that commit `docs-refresh/<release>+theme-<version>`, for example
`docs-refresh/v0.2.2+theme-0.5.9`, and starts the spoke's deploy workflow on
the tag. The live site keeps the released docs content and gets the new theme.
The refresh commit is on no branch and is not a release.
`getProjectVersion()` skips refresh tags, so the version badge still shows the
release (from theme 0.5.9).

### Which `.github` the refresh carries

The deploy workflow runs from the tag's own copy of `.github`, so the refresh
must carry a copy that can run on a `docs-refresh/` tag. The workflow keeps the
release's own `.github` by default, because that is the copy that installs the
release's docs the way the release does. It uses the `.github` of `main` only
when the release's deploy workflow cannot run a refresh. That means it has no
`workflow_dispatch` trigger, or a job `if` rejects a `refs/tags/docs-refresh/`
ref. (An `if` with an OR clause that accepts the refresh ref counts as
accepting.)

The `main` copy replaces `.github` whole, so files that `main` removed are
removed too. The workflow uses it only if the deploy workflow on `main`
installs the docs the same way as the release did: the same tool (Yarn 4, Yarn
1 or npm), the same install command, and a `packageManager` pin when
`setup-yarn` needs one. If not, the workflow skips the spoke and writes the
reason to the step summary. That spoke needs a new release. Without this
check, a spoke whose `main` moved to Yarn 4 would deploy a Yarn 1 or npm
release with the wrong install step, and the deploy would fail.

The workflow bumps the theme with Yarn 4, so it also skips a release that
locks with Yarn 1 or npm. The step summary of every run names the `.github`
source it chose. `scripts/refresh-spokes-local.py` follows the same rules.
Both call `.github/scripts/choose_github.py`.

:::warning What a spoke accepts when it opts in
A theme patch release reaches the live site with no review in the spoke. The
theme release was reviewed in this repository, and the refresh build must
pass, but nobody looks at the result in the spoke before it is published.
:::

The workflow runs in two ways:

1. **A Dependabot pull request** that bumps the theme alone, by a patch
   version. The workflow checks the pull request (see "How the pull request
   is checked" below) and merges it, so `main` keeps the new lockfile. If
   `main` has merge rules, it turns on auto-merge instead. The merge is
   pinned to the head commit that was checked (`--match-head-commit`), for
   the direct merge and for auto-merge. Then it starts the caller workflow
   again on `main`, with `workflow_dispatch`. The pull request run itself
   makes no refresh.
2. **By hand**, with `workflow_dispatch`. It makes the refresh at once, with
   no pull request. `just refresh-spokes` in this repository starts it in
   every spoke after a theme release.

#### How the pull request is checked

By default the `build` job runs `build-command` (`yarn build`) in `docs-dir`.
That works for a plain docs build. It fails when the site build needs more
than that, for example a Go toolchain and a private module that the
reusable workflow must not hold a token for.

For such a spoke, set the input `required-checks`. It is a comma separated
list of names of GitHub Actions checks of the spoke's own CI, for example
`docs site build`. Then the workflow runs no `build`. The `wait` job waits
until every named check has succeeded on the pull request head commit. Then
`merge` and `dispatch` run, as with `build`.

- The wait fails closed. A check that is missing, failed, cancelled, skipped
  or neutral, a check that comes from another app than GitHub Actions, or a
  timeout (`checks-timeout-minutes`, default 30) means no merge and no
  refresh.
- The `wait` job ignores check runs of its own workflow run, so it never
  waits for itself.
- The `wait` job has no App key and runs no package manager code. It reads
  check runs with `GITHUB_TOKEN`. Every caller must grant `checks: read` in
  `permissions`, as in the example below, even when it sets no
  `required-checks`. GitHub checks the permissions of a reusable workflow's
  jobs against the caller's grant before any job runs, so a caller without it
  fails at startup even when `wait` is skipped.
- `merge` and `dispatch` run when `build` or `wait` succeeded, and not when
  either failed or the run was cancelled. `dispatch` does not depend on
  `merge`, so the refresh starts even when the merge needed auto-merge.

The check is matched by name, so a person with write access could add a
workflow that reports the same name. Protect `main` and its workflow files
with a ruleset.

Only a `workflow_dispatch` run makes the refresh, in three jobs:

1. `plan` finds the release and chooses the `.github`. It reads git only.
2. `bump` runs `yarn up --mode=update-lockfile`. That mode skips Yarn's link
   step, so no package is installed and no install script runs. The job has
   no secrets and a read-only token. It hands over `package.json` and
   `yarn.lock` as an artifact.
3. `push` checks those two files, makes the refresh commit, pushes the tag
   and starts the deploy. It runs git and `gh` only, no npm or Yarn code.

It uses the spoke's `GITHUB_TOKEN`. It also checks out this repository's
`.github/scripts` (public, so no extra token) at the commit the workflow was
called at, which is the SHA the spoke pinned. A `workflow_dispatch` sent with
`GITHUB_TOKEN` does start a run, which is how the deploy starts. A tag pushed
with `GITHUB_TOKEN` starts no workflow, so no release workflow fires.

The one exception is a spoke whose tag ruleset limits tag creation. A ruleset
accepts only org Apps as bypass actors, not GitHub Actions, so there the
caller passes the theme publisher App's key as `app-private-key`, and the workflow
pushes the tag with that App's token. A tag pushed by an App does start push
workflows. `docs-refresh/*` matches no release trigger such as `v*`, but a
workflow that triggers on every tag must exclude it.

:::danger Keep the App key in a protected environment
The key can make a token for every repository the App is installed on. A
repository secret is readable by a workflow on any branch, so anyone (or any
bot) that can push a branch can take it. Store the key only as a secret of
the `docs-refresh` environment, and give that environment a deployment branch
rule for `main` only. GitHub matches the rule against the run's `GITHUB_REF`,
so a run on another branch, on a tag, or on a pull request
(`refs/pull/<n>/merge`) cannot start the `push` job or read the key. Do not
store the key as a repository secret or as a Dependabot secret. Do not add
`refs/pull/*/merge` to the rule: a pull request run takes its workflow file
from the pull request. Protect `main` itself with a branch ruleset.
:::

To opt a spoke in:

1. In `.github/dependabot.yml`, give the theme its own group in the `npm`
   entry for the site's directory, and keep it out of any catch-all group.
   Exclude it from the cooldown too: by default Dependabot waits 3 days before
   it offers a new release.

   ```yaml
   cooldown:
     default-days: 3
     exclude: ["@vantagecompute/docusaurus-theme"]
   groups:
     theme:
       patterns: ["@vantagecompute/docusaurus-theme"]
       update-types: ["patch"]
     docs-deps:
       patterns: ["*"]
       exclude-patterns: ["@vantagecompute/docusaurus-theme"]
   ```

2. Add a caller workflow, `.github/workflows/theme-update.yml`. Pin the
   reusable workflow to a commit SHA, and set `release-tag-pattern` to the
   spoke's release tags:

   ```yaml
   name: Theme update
   on:
     pull_request:
       branches: [main]
     workflow_dispatch:
       inputs:
         theme-version:
           description: "Theme version (empty = latest)"
           required: false
   permissions:
     contents: read
   jobs:
     update:
       uses: vantagecompute/vantage-docusaurus-theme/.github/workflows/spoke-theme-update.yml@<sha>
       with:
         release-tag-pattern: "v[0-9]*"
         theme-version: ${{ inputs.theme-version || '' }}
       permissions:
         contents: write
         pull-requests: write
         actions: write
         checks: read
   ```

   `checks: read` is required in every caller. If the docs build needs more
   than `yarn build`, also add `required-checks: "docs site build"` (the name
   of your CI check) to `with`.

3. Make sure the deploy workflow builds and deploys when it runs by hand on a
   refresh tag. Its jobs often check `github.event_name == 'push'`; also
   accept `startsWith(github.ref, 'refs/tags/docs-refresh/')`.
4. Only if a tag ruleset limits who can create tags. Without one, the spoke
   needs no App, key or environment: `GITHUB_TOKEN` pushes the tag.
   1. Exclude `refs/tags/docs-refresh/*` from that ruleset.
   2. Add a ruleset for `refs/tags/docs-refresh/*` that limits creation,
      update and deletion, with the theme publisher App
      (`vantage-docusaurus-theme-publisher`, App id 6154707) as the bypass
      actor. Install the App on the repository first: GitHub rejects a bypass
      actor that is not installed.
   3. Create the `docs-refresh` environment in the spoke (Settings,
      Environments). Under "Deployment branches and tags", choose "Selected
      branches and tags" and add the branch `main` only. Add no reviewers.
   4. Store the App's private key as the secret `DOCS_REFRESH_APP_KEY` of that
      environment, not of the repository and not as a Dependabot secret.
   5. Pass the key by name in the caller:
      `secrets: {app-private-key: ${{ secrets.DOCS_REFRESH_APP_KEY }}}`.
      The caller job cannot set `environment`. The `push` job of the reusable
      workflow sets it, and GitHub then gives that job the environment's
      value. The `environment` input changes the name.

### The hub

vantage-docs deploys on a push to `main`, not from tags, so it uses the
other reusable workflow, `.github/workflows/theme-automerge.yml`. That
workflow waits for the checks you name, then merges the theme patch pull
request. It merges with a GitHub App token, because a merge made with
`GITHUB_TOKEN` does not start `push` workflows, and then the deploy would
not run. The App is the theme publisher App, not the CI App.

The workflow does not use `gh pr merge --auto`. It waits for the checks
itself and then calls the REST endpoint
`PUT /repos/{owner}/{repo}/pulls/{number}/merge`. So the repository needs
neither "Allow auto-merge" nor a required status check on `main`.

A pull request run takes its workflow file from the pull request, so it must
never hold the App key. The workflow therefore runs in two steps:

1. **The pull request run** uses `GITHUB_TOKEN` only. If Dependabot opened
   the pull request and it looks like a theme patch bump, the `request` job
   starts the caller workflow again on `main`, with `workflow_dispatch` and
   the pull request number.
2. **The `workflow_dispatch` run on `main`** has the `merge` job, which holds
   the key. It does not trust the pull request run or the number. It reads
   the pull request again from the API and refuses it unless all of these
   are true:
   - The author is `dependabot[bot]`, the pull request is open, and it goes
     from a branch of the repository into the default branch.
   - It is one commit, made by Dependabot and signed by GitHub.
   - It changes only `package.json` and `yarn.lock` in `docs-dir`.
   - `package.json` changes in the theme's entry only.
   - `yarn.lock` moves the theme up by a patch, within the same minor.

   Then the job does these steps in order:
   1. It waits for every check in `required-checks` to succeed on the head
      commit. A check counts only if it comes from the GitHub Actions app.
      A missing, failed, cancelled or skipped check, or a timeout
      (`checks-timeout-minutes`, 30 by default), means no merge.
   2. It reads the pull request again. If the head moved or the pull
      request closed, it stops.
   3. It makes an App token with `Contents: write` for this repository only.
      Merging through the REST endpoint needs Contents write, not Pull
      requests write ([Permissions required for GitHub
      Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps),
      section "Repository permissions for Contents").
   4. It merges with `sha` set to the head it checked. GitHub answers 409
      and merges nothing if the head changed.

   The job checks out nothing and runs no npm or Yarn code.

The caller workflow in vantage-docs, `.github/workflows/theme-automerge.yml`:

```yaml
name: Theme auto-merge
on:
  pull_request:
    branches: [main]
  workflow_dispatch:
    inputs:
      pr-number:
        description: "Number of the Dependabot theme pull request"
        required: true
permissions:
  contents: read
jobs:
  automerge:
    uses: vantagecompute/vantage-docusaurus-theme/.github/workflows/theme-automerge.yml@<sha>
    with:
      pr-number: ${{ inputs.pr-number || '' }}
      app-client-id: Iv23likmKYFG8vGEJSZT
      required-checks: docs-build
    permissions:
      contents: read
      pull-requests: read
      actions: write
      checks: read
    secrets:
      app-private-key: ${{ secrets.DOCS_REFRESH_APP_KEY }}
```

`actions: write` lets the pull request run start the `workflow_dispatch`
run. `checks: read` lets the `merge` job read the check runs. You can also
start the `workflow_dispatch` run by hand with a pull request number. The
same checks apply.

The repository needs these settings:

1. The publisher App (`vantage-docusaurus-theme-publisher`) is installed on
   the repository. It needs Contents read and write, and Metadata read.
2. An environment named `theme-automerge` (Settings, Environments). Under
   "Deployment branches and tags", choose "Selected branches and tags" and
   add the branch `main` only. Add no reviewers. The `environment` input
   changes the name.
3. The App's key as a secret of that environment, named
   `DOCS_REFRESH_APP_KEY`. The caller job cannot set `environment`.
   The `merge` job of the reusable workflow sets it, and GitHub then gives
   that job the environment's value.
4. If a ruleset limits who can update branches, add the App as a bypass
   actor with bypass mode "Pull request" (`pull_request`). That mode lets
   the actor bypass the rules on pull requests only
   ([Repository rules API](https://docs.github.com/en/rest/repos/rules)).

:::danger Do not store the key as a Dependabot secret
An earlier version of this page said to store the key as a Dependabot
secret. Do not do that, and remove it if it is there. A Dependabot secret is
readable by pull request runs that Dependabot starts, and a pull request run
takes its workflow file from the pull request. The same is true for a
repository secret and any branch. Only the environment's branch rule keeps
the key on `main`: GitHub matches the rule against the run's `GITHUB_REF`,
so a run on another branch, on a tag, or on a pull request
(`refs/pull/<n>/merge`) cannot start the `merge` job or read the key.
:::

:::warning Checks are matched by name
The workflow matches each required check by its name and by the GitHub
Actions app. A person with write access can add a workflow that reports the
same name. Protect `main` and its workflow files with a branch ruleset.
:::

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
