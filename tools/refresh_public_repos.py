"""Refresh tools/public_repos.json from GitHub so repo links never 404.

Needs the GitHub CLI (gh) logged in. Lists the owner's repos and keeps only
PUBLIC, non-fork ones.

Usage: python tools/refresh_public_repos.py [owner]
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent / "public_repos.json"
GH_FALLBACK = r"C:\Program Files\GitHub CLI\gh.exe"


def main(owner: str = "Pcode27") -> int:
    gh = shutil.which("gh") or GH_FALLBACK
    raw = subprocess.run(
        [gh, "repo", "list", owner, "--limit", "500", "--json", "name,visibility,isFork"],
        check=True, capture_output=True, text=True,
    ).stdout
    repos = sorted(r["name"] for r in json.loads(raw) if r["visibility"] == "PUBLIC" and not r["isFork"])
    OUT.write_text(json.dumps({"owner": owner, "repos": repos}, indent=2) + "\n", encoding="utf-8")
    print(f"{len(repos)} public repos -> {OUT.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
