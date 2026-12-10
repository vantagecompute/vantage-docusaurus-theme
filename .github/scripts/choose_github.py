#!/usr/bin/env python3
"""Choose which .github a docs refresh commit carries.

A refresh commit is a spoke's latest release plus a theme bump. The spoke's
deploy workflow runs from the tag's own copy of .github, so the choice decides
whether the deploy can run at all. The rules:

  1. Keep the release's own .github when its deploy workflow can run a refresh:
     it starts on workflow_dispatch, and no job `if` rejects a docs-refresh tag.
  2. Otherwise use the default branch's .github, but only when its deploy
     installs the docs the same way as the release did (same tool, same
     install command, packageManager set when setup-yarn needs one).
  3. Otherwise skip the spoke, with a reason: it needs a new release.

Two callers share this file, so the rules live in one place:

  .github/workflows/spoke-theme-update.yml   runs it as a CLI (below)
  scripts/refresh-spokes-local.py            imports choose() and docs_tool()

CLI, run in a git checkout of the release tag (the default branch must be
fetched too). It prints key=value lines for $GITHUB_OUTPUT:

  choose_github.py --default origin/main --docs-dir docusaurus \\
      --workflow deploy-docs.yml

  source=release|main|skip   which .github the refresh uses
  tool=yarn4|yarn1|npm|      the docs tool of the release ("" if unknown)
  reason=<one line>          why (for a skip: what the spoke needs)
"""
import argparse
import json
import os
import re
import subprocess
import sys

PREFIX = "docs-refresh/"
REFRESH_REF = "refs/tags/" + PREFIX + "x"
INSTALL_RE = re.compile(r"\b(?:yarn|npm)\s+(?:install|ci)\b[^\n]*")


def header(wf):
    return wf.split("jobs:")[0]


def can_dispatch(wf):
    return "workflow_dispatch" in header(wf)


def rejects_refresh_tag(wf):
    """True when an `if:` pins the ref in a way a refresh tag cannot meet.

    A line rejects when it tests github.ref with startsWith() and no prefix
    matches a refresh ref (an OR that also accepts docs-refresh/ is fine), or
    when it only compares github.ref == '<value>' to another value.
    """
    for line in wf.splitlines():
        if not line.strip().startswith("if:"):
            continue
        prefixes = re.findall(r"startsWith\(\s*github\.ref\s*,\s*'([^']*)'", line)
        if prefixes:
            if not any(REFRESH_REF.startswith(p) for p in prefixes):
                return True
        else:
            values = re.findall(r"github\.ref\s*==\s*'([^']*)'", line)
            if values and not any(v.startswith("refs/tags/" + PREFIX) for v in values):
                return True
    return False


def runs_refresh(wf):
    """Whether this deploy workflow, as the tag's own copy, can run a refresh."""
    return bool(wf) and can_dispatch(wf) and not rejects_refresh_tag(wf)


def wf_tool(wf):
    """The docs tool that a deploy workflow's install step implies, or None."""
    if "setup-yarn" in wf or "--immutable" in wf:
        return "yarn4"
    if "--frozen-lockfile" in wf:
        return "yarn1"
    if re.search(r"\bnpm\s+(ci|install)\b", wf):
        return "npm"
    return None


def installs(wf):
    return sorted(set(" ".join(m.split()) for m in INSTALL_RE.findall(wf)))


def docs_tool(docs, deploy_wf):
    """Which tool the release's deploy uses for the docs: yarn4, yarn1 or npm."""
    if re.search(r"\bnpm (ci|install)\b", deploy_wf) and os.path.exists(os.path.join(docs, "package-lock.json")):
        return "npm"
    lock = os.path.join(docs, "yarn.lock")
    if os.path.exists(lock):
        return "yarn1" if "# yarn lockfile v1" in open(lock).read(400) else "yarn4"
    if os.path.exists(os.path.join(docs, "package-lock.json")):
        return "npm"
    return None


def main_github_problem(main_wf, rel_wf, tool, docs):
    """Why the default branch's .github cannot deploy this release, or None."""
    if not runs_refresh(main_wf):
        return "the default branch's deploy workflow cannot run a refresh either"
    if wf_tool(main_wf) != tool:
        return (f"the default branch's deploy installs with {wf_tool(main_wf)}, "
                f"the release locks with {tool}")
    if rel_wf and installs(rel_wf) != installs(main_wf):
        return (f"the install command differs (release {installs(rel_wf)}, "
                f"default branch {installs(main_wf)})")
    if "setup-yarn" in main_wf:
        pm = ""
        try:
            pm = json.load(open(os.path.join(docs, "package.json"))).get("packageManager", "")
        except (OSError, ValueError):
            pass
        if not re.fullmatch(r"yarn@\S+\+sha512\.\S+", pm):
            return f"setup-yarn needs packageManager yarn@x.y.z+sha512..., the release has '{pm}'"
    return None


def choose(rel_wf, main_wf, tool, docs, workflow):
    """Pick the .github source: ("release" | "main" | "skip", reason).

    rel_wf and main_wf are the text of the deploy workflow at the release and
    on the default branch ("" when the file is missing). docs is the docs
    directory of the checked-out release, tool its docs tool.
    """
    if runs_refresh(rel_wf):
        return "release", "its deploy accepts a refresh"
    why = ("no workflow_dispatch" if not can_dispatch(rel_wf)
           else "its job if rejects docs-refresh tags")
    if not rel_wf:
        why = f"no {workflow}"
    problem = main_github_problem(main_wf, rel_wf, tool, docs)
    if problem:
        return "skip", f"{workflow} cannot run a refresh ({why}) and {problem}; this spoke needs a new release"
    return "main", why


def git_show(rev, path):
    r = subprocess.run(["git", "show", f"{rev}:{path}"], text=True, capture_output=True)
    return r.stdout if r.returncode == 0 else ""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--default", required=True, help="default branch ref, such as origin/main")
    ap.add_argument("--docs-dir", default="docusaurus")
    ap.add_argument("--workflow", default="deploy-docs.yml")
    a = ap.parse_args()
    path = f".github/workflows/{a.workflow}"
    rel_wf = git_show("HEAD", path)
    main_wf = git_show(a.default, path)
    tool = docs_tool(a.docs_dir, rel_wf)
    source, reason = choose(rel_wf, main_wf, tool, a.docs_dir, a.workflow)
    print(f"source={source}")
    print(f"tool={tool or ''}")
    print(f"reason={reason}")


if __name__ == "__main__":
    sys.exit(main())
