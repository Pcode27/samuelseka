"""Hash private/denylist.txt into tools/denylist.sha256.

private/denylist.txt is gitignored: one sensitive term per line (client,
employer, facility, schema, table, column names...). Only salted hashes are
committed, so the public repo never contains the names it guards against.

Usage: python tools/build_denylist.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_site import ROOT, normalize_tokens, term_hashes  # noqa: E402

SRC = ROOT / "private" / "denylist.txt"
OUT = ROOT / "tools" / "denylist.sha256"


def build(src: Path = SRC, out: Path = OUT) -> int:
    rows: set[tuple[str, int]] = set()
    for line in src.read_text(encoding="utf-8").splitlines():
        term = line.split("#", 1)[0].strip()
        if not term:
            continue
        n = len(normalize_tokens(term))
        for h in term_hashes(term):
            rows.add((h, n))
    out.write_text(
        "# salted sha256 of redacted terms; source list is private. format: <hash> <ngram_len>\n"
        + "\n".join(f"{h} {n}" for h, n in sorted(rows))
        + "\n",
        encoding="utf-8",
    )
    return len(rows)


if __name__ == "__main__":
    print(f"wrote {build()} hashes to {OUT.relative_to(ROOT)}")
