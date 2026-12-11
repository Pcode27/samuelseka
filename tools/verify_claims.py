"""Grounding check: every factual claim on the site traces to source code.

Reads a claims ledger (private/claims.json, gitignored because its source
paths and needles name private repos). Each entry:

  {"site": "<text that must appear in index.html>",
   "repo": "<repo dir name>", "file": "<path in repo>",
   "source": "<text that must appear in that file>"}

The check passes when the site text is present in index.html, app.js or a work/*.html page AND the source
text is present in the cited file of a local clone. Clones live in the
directory given by --clones or the PORTFOLIO_CLONES env var.

Exit 0 = every claim grounded, 1 = some claim failed, 2 = cannot run.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def squash(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def verify(ledger: list[dict], site_html: str, clones: Path) -> list[str]:
    page = squash(re.sub(r"<[^>]+>", " ", site_html))
    raw_page = squash(site_html)
    problems = []
    for i, c in enumerate(ledger):
        tag = f"claim {i + 1} ({c['site'][:40]}...)"
        if squash(c["site"]) not in page and squash(c["site"]) not in raw_page:
            problems.append(f"{tag}: text not on site")
        src = clones / c["repo"] / c["file"]
        if not src.exists():
            problems.append(f"{tag}: source file missing: {c['repo']}/{c['file']}")
            continue
        if squash(c["source"]) not in squash(src.read_text(encoding="utf-8", errors="replace")):
            problems.append(f"{tag}: source text not found in {c['repo']}/{c['file']}")
    return problems


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser()
    ap.add_argument("--ledger", default=str(ROOT / "private" / "claims.json"))
    ap.add_argument("--clones", default=os.environ.get("PORTFOLIO_CLONES", ""))
    args = ap.parse_args()
    ledger_path, clones = Path(args.ledger), Path(args.clones) if args.clones else None
    if not ledger_path.exists() or clones is None or not clones.exists():
        print("verify_claims: ledger or clones directory not available; skipping")
        return 2
    ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    files = [ROOT / "index.html", ROOT / "app.js"] + sorted((ROOT / "work").glob("*.html"))
    site = "\n".join(f.read_text(encoding="utf-8") for f in files if f.exists())
    problems = verify(ledger, site, clones)
    for p in problems:
        print(p)
    grounded = len(ledger) - len({p.split(":")[0] for p in problems})
    print(f"verify_claims: {grounded}/{len(ledger)} claims grounded")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
