#!/usr/bin/env just --justfile

project_dir := justfile_directory()

export PATH := project_dir + "/node_modules/.bin:" + env_var('PATH')

[private]
default:
    @just help

# Install dependencies
[group("dev")]
install:
    @echo "📦 Installing dependencies..."
    yarn install

# Build TypeScript entry point
[group("dev")]
build: install
    @echo "🏗️ Building TypeScript..."
    yarn build

# Clean build artifacts
[group("dev")]
clean:
    @echo "🧹 Cleaning build artifacts..."
    rm -rf lib

# ---------------------------------------------------------------------------
# Documentation site (docusaurus/)
#
# Published as a spoke under docs.vantagecompute.ai/developer/docusaurus-theme/.
# It installs @vantagecompute/docusaurus-theme from the npm registry rather than through a
# file: link to this working tree. That is deliberate: the site then renders
# what consumers actually get, and a release that ships a tarball missing
# something the build needs fails here first.
#
# The declared range is ^0.4.7. The workflows install exactly what the lockfile
# pins, so patch releases arrive as Dependabot lockfile PRs. `docs-pin` is for
# crossing a minor, which stays deliberate.
# ---------------------------------------------------------------------------

# Install the docs site's dependencies
[group("docs")]
docs-install:
    @echo "📦 Installing docs dependencies..."
    cd docusaurus && yarn install

# Serve the docs site locally at /developer/docusaurus-theme/
[group("docs")]
docs-serve: docs-install
    cd docusaurus && yarn start

# Build the docs site (also link-checks it: onBrokenLinks is 'throw')
[group("docs")]
docs-build: docs-install
    @echo "🏗️ Building docs site..."
    cd docusaurus && yarn typecheck && yarn build

# Remove the docs site's build output
[group("docs")]
docs-clean:
    rm -rf docusaurus/build docusaurus/.docusaurus

# Move the docs site's theme range to ^<version>, and refresh its lockfile.
# Only needed to cross a minor: patch releases are already inside the range.
[group("docs")]
docs-pin version:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! yarn npm info "@vantagecompute/docusaurus-theme@{{version}}" --fields version >/dev/null 2>&1; then
        echo "❌ @vantagecompute/docusaurus-theme@{{version}} is not on npm yet."
        echo "   Release it first: just release {{version}}"
        exit 1
    fi
    cd docusaurus
    yarn add "@vantagecompute/docusaurus-theme@^{{version}}"
    echo "✅ Docs site now tracks ^{{version}}. Commit docusaurus/package.json and yarn.lock."

# Bump version, commit, tag, push, and create GitHub release to trigger npm publish
[group("release")]
release version:
    #!/usr/bin/env bash
    set -euo pipefail
    branch=$(git branch --show-current)
    if [[ "$branch" != main ]]; then
        echo "❌ Releases run from main only. You are on '${branch:-a detached commit}'."
        exit 1
    fi
    if [[ -n "$(git status --porcelain)" ]]; then
        echo "❌ Working tree is dirty. Commit or stash changes first."
        exit 1
    fi
    echo "📦 Bumping to v{{version}}..."
    # Yarn 4: `--immediate` writes the version now instead of staging a deferred bump.
    yarn version "{{version}}" --immediate
    git add package.json
    git commit -m "release: v{{version}}"
    # Annotated tag: tag.gpgsign needs a message, and a lightweight tag fails with "no tag message?".
    git tag -m "v{{version}}" "v{{version}}"
    git push && git push origin "v{{version}}"
    echo "🚀 Creating GitHub release v{{version}}..."
    gh release create "v{{version}}" --title "v{{version}}" --generate-notes
    echo "✅ Release v{{version}} created; the publish workflow pushes it to npm."

# Put a theme patch release on every opted-in spoke's live site now. Starts
# each spoke's theme-update.yml (spoke-theme-update.yml), which tags a refresh
# of its latest release and deploys it. Spokes are listed in .github/spokes.txt.
# Empty version = latest on npm.
[group("release")]
refresh-spokes version="":
    #!/usr/bin/env bash
    set -euo pipefail
    failed=0
    while read -r repo; do
        [[ -z "$repo" || "$repo" == \#* ]] && continue
        args=(workflow run theme-update.yml -R "vantagecompute/$repo")
        [[ -n "{{version}}" ]] && args+=(-f "theme-version={{version}}")
        if gh "${args[@]}"; then
            echo "✅ $repo"
        else
            echo "❌ $repo"; failed=1
        fi
    done < .github/spokes.txt
    echo "Runs: gh run list -w theme-update.yml -R vantagecompute/<repo>"
    exit "$failed"

# Show available commands
[group("dev")]
help:
    @echo "📚 Commands:"
    @echo "  install         - Install dependencies"
    @echo "  build           - Build TypeScript"
    @echo "  clean           - Clean build artifacts"
    @echo "  docs-serve      - Serve the docs site locally"
    @echo "  docs-build      - Build (and link-check) the docs site"
    @echo "  docs-clean      - Clean the docs site build output"
    @echo "  docs-pin x.x.x  - Move the docs site's theme range to ^x.x.x"
    @echo "  release x.x.x   - Bump, tag, push, and publish to npm"
    @echo "  refresh-spokes [x.x.x] - Put a theme patch on every opted-in spoke now"
