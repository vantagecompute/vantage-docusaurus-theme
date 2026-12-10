#!/usr/bin/env python3
"""Refresh spokes' live docs with a theme release, from your own machine.

This does by hand what .github/workflows/spoke-theme-update.yml does in CI,
for spokes where that workflow cannot push the refresh tag yet. For each spoke:

  1. clone it (blobless) into a work directory
  2. find its latest release tag: the newest tag that matches the tag filters
     of its deploy workflow
  3. check that tag out, and `yarn up` the theme to the new version
  4. commit, and tag the commit docs-refresh/<release>+theme-<version>
  5. push the tag (as you), and start the deploy workflow on it

The deploy workflow runs from the tag's own copy of .github. By default the
refresh keeps the release's own .github. That works when the release's deploy
workflow starts on workflow_dispatch and its job `if` accepts a docs-refresh
tag. When it does not (no workflow_dispatch, or an `if` that wants refs/tags/v),
the refresh takes .github from the default branch instead, but only when the
default branch's deploy installs the docs the same way as the release did
(same tool, same install command, packageManager set when it needs one).
Otherwise the spoke is skipped: it needs a new release.

Spokes deploy only from tags (the spoke AWS roles trust refs/tags/*), so the
refresh tag is what lets the deploy run. The live site keeps the released
docs and gets the new theme. The theme's getProjectVersion() hides refresh
tags (theme >= 0.5.9), so the version badge still shows the release.

Dry run by default: it prints what it would do and pushes nothing.

  scripts/refresh-spokes-local.py --version 0.5.9 repo1 repo2 ...
  scripts/refresh-spokes-local.py --version 0.5.9 --apply repo1 ...
"""
import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ORG = "vantagecompute"
THEME = "@vantagecompute/docusaurus-theme"

# The .github choice lives in one file, shared with the workflow.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "scripts"))
from choose_github import PREFIX, choose, docs_tool  # noqa: E402


def run(cmd, cwd=None, check=True, quiet=True):
    r = subprocess.run(cmd, cwd=cwd, text=True, capture_output=quiet)
    if check and r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)} failed:\n{(r.stderr or '')[-1500:]}")
    return (r.stdout or "").strip()


def deploy_tag_filters(workflow_text):
    """The tag filters under on.push.tags of a workflow, as regexes."""
    m = re.search(r"^on:(.*?)^\S", workflow_text + "\nZ", re.S | re.M)
    on = m.group(1) if m else ""
    if "tags:" not in on:
        return []
    block = on.split("tags:", 1)[1]
    pats = []
    for line in block.splitlines()[1:]:
        s = line.strip()
        if not s.startswith("-"):
            if s and not s.startswith("#"):
                break
            continue
        pats.append(s.lstrip("-").strip().strip("'\""))
    regexes = []
    for p in pats:
        # GitHub filter syntax: * = any chars but '/', ** = any, + = one or more.
        out, i = "", 0
        while i < len(p):
            c = p[i]
            if p.startswith("**", i):
                out += ".*"; i += 2; continue
            if c == "*":
                out += "[^/]*"
            elif c == "[":
                j = p.index("]", i)
                out += p[i:j + 1]; i = j + 1; continue
            elif c in "+?":
                out += c
            else:
                out += re.escape(c)
            i += 1
        regexes.append(re.compile(f"^{out}$"))
    return regexes


def locked_theme(docs, tool):
    """The theme version that the lockfile for `tool` pins, or None."""
    if tool == "npm":
        path = os.path.join(docs, "package-lock.json")
        if not os.path.exists(path):
            return None
        pkgs = json.load(open(path)).get("packages", {})
        return (pkgs.get(f"node_modules/{THEME}") or {}).get("version")
    path = os.path.join(docs, "yarn.lock")
    if not os.path.exists(path):
        return None
    lines = open(path).read().splitlines()
    for i, l in enumerate(lines):
        # Yarn 4: "@x@npm:^1":  version: 1.2.3   Yarn 1: "@x@^1":  version "1.2.3"
        if l.lstrip('"').startswith(f"{THEME}@"):
            for l2 in lines[i + 1:i + 4]:
                m = re.match(r'\s+version:?\s*"?([^"\s]+)"?', l2)
                if m:
                    return m.group(1)
    return None


def bump(docs, tool, version):
    spec = f"{THEME}@^{version}"
    if tool == "yarn4":
        run(["yarn", "up", spec], cwd=docs)
    elif tool == "yarn1":
        run(["npx", "--yes", "yarn@1.22.22", "upgrade", spec, "--ignore-engines"], cwd=docs)
    else:
        run(["npm", "install", spec, "--package-lock-only", "--ignore-scripts",
             "--no-audit", "--no-fund"], cwd=docs)
    return {"yarn4": "yarn.lock", "yarn1": "yarn.lock", "npm": "package-lock.json"}[tool]


def refresh(repo, version, workdir, apply, workflow):
    d = os.path.join(workdir, repo)
    shutil.rmtree(d, ignore_errors=True)
    run(["git", "clone", "-q", "--filter=blob:none", "--no-checkout",
         f"https://github.com/{ORG}/{repo}.git", d])
    wf_path = f".github/workflows/{workflow}"
    default = run(["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], cwd=d)
    wf = run(["git", "show", f"{default}:{wf_path}"], cwd=d, check=False)
    filters = deploy_tag_filters(wf)
    if not filters:
        return "skip", f"{workflow} has no push tag filters"
    tags = run(["git", "for-each-ref", "--sort=-creatordate", "--format=%(refname:short)",
                "refs/tags"], cwd=d).splitlines()
    release = next((t for t in tags if not t.startswith(PREFIX)
                    and any(f.match(t) for f in filters)), None)
    if not release:
        return "skip", "no release tag matches the deploy workflow"
    name = f"{PREFIX}{release}+theme-{version}"
    if name in tags:
        return "skip", f"{name} already exists"
    run(["git", "checkout", "-q", "--detach", release], cwd=d)
    docs = os.path.join(d, "docusaurus")
    rel_wf = run(["git", "show", f"{release}:{wf_path}"], cwd=d, check=False)
    tool = docs_tool(docs, rel_wf)
    if not tool:
        return "skip", f"{release} has no docs lockfile"
    current = locked_theme(docs, tool)
    if not current:
        return "skip", f"{release} ({tool}) does not lock the theme"
    if current.rsplit(".", 1)[0] != version.rsplit(".", 1)[0]:
        return "skip", f"{release} uses theme {current}, another minor than {version}"
    if current == version:
        return "skip", f"{release} already has theme {version}"
    # Keep the release's own .github when its deploy can run a refresh. Else
    # try the default branch's, if it installs the docs the same way.
    source, reason = choose(rel_wf, wf, tool, docs, workflow)
    if source == "skip":
        return "skip", f"{release}: {reason}"
    use_main = source == "main"
    gh_note = (f".github from {default} ({reason} at {release})" if use_main
               else f".github from {release} ({reason})")
    plan = f"{release}: {tool}, theme {current} -> {version}, {gh_note}, tag {name}"
    if not apply:
        return "plan", plan
    if use_main:
        # Make .github equal to the default branch's, deleted files included.
        run(["git", "restore", "--source", default, "--staged", "--worktree", "--", ".github"], cwd=d)
    lockname = bump(docs, tool, version)
    if locked_theme(docs, tool) != version:
        return "fail", f"{tool} bump left theme {locked_theme(docs, tool)}"
    changed = run(["git", "diff", "--name-only", "HEAD"], cwd=d).splitlines()
    changed += run(["git", "ls-files", "--others", "--exclude-standard"], cwd=d).splitlines()
    allowed = {"docusaurus/package.json", f"docusaurus/{lockname}"}
    # .github changes only when it comes from the default branch.
    is_ok = lambda c: (use_main and c.startswith(".github/")) or c in allowed
    if tool == "npm":
        # npm also rewrites a yarn.lock that sits next to package-lock.json.
        allowed.add("docusaurus/yarn.lock")
    extra = [c for c in changed if not is_ok(c)]
    if extra:
        return "fail", f"the bump changed more than {sorted(allowed)}: {extra[:3]}"
    run(["git", "add", "-A", *([".github"] if use_main else []),
         *sorted(c for c in changed if c in allowed)], cwd=d)
    run(["git", "commit", "-q", "-m", f"docs: refresh {release} to theme {version}",
         "-m", "Made by scripts/refresh-spokes-local.py in vantage-docusaurus-theme. Not a release."],
        cwd=d)
    run(["git", "tag", "-a", name, "-m", f"Docs refresh: {release} with theme {version}"], cwd=d)
    run(["git", "push", "-q", "origin", f"refs/tags/{name}"], cwd=d)
    url = run(["gh", "workflow", "run", workflow, "-R", f"{ORG}/{repo}", "--ref", name])
    return "done", f"{plan}; deploy started {url}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--version", required=True, help="theme version, x.y.z")
    ap.add_argument("--apply", action="store_true", help="push tags and start deploys")
    ap.add_argument("--workflow", default="deploy-docs.yml")
    ap.add_argument("--workdir", default=None)
    ap.add_argument("repos", nargs="+")
    a = ap.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", a.version):
        sys.exit("--version must be x.y.z")
    workdir = a.workdir or tempfile.mkdtemp(prefix="refresh-spokes-")
    print(f"{'APPLY' if a.apply else 'DRY RUN'}: theme {a.version}, work dir {workdir}")
    failed = False
    for repo in a.repos:
        try:
            status, msg = refresh(repo, a.version, workdir, a.apply, a.workflow)
        except Exception as e:  # report and go on with the next spoke
            status, msg = "fail", str(e).splitlines()[0][:300]
        failed |= status == "fail"
        print(f"{status:5} {repo:32} {msg}", flush=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
