"""Public-safety gate for the portfolio site.

Runs four deterministic checks over every published file (everything under
the site root except tools/, tests/, private/ and dotfiles):

1. Redaction: no term from the redaction denylist appears. The denylist is
   committed only as salted SHA-256 hashes (tools/denylist.sha256), so the
   sensitive names themselves never ship in the public repo.
2. Secrets: no string matching a credential pattern.
3. Repo links: every link to github.com/<owner>/<repo> points at a repo in
   tools/public_repos.json (refreshed from the GitHub API by
   tools/refresh_public_repos.py). Private repos 404 for visitors.
4. Local links: every relative href/src resolves to a file in the site.

Exit code 0 = clean, 1 = violations (printed one per line).
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
EXCLUDED_DIRS = {"tools", "tests", "private", ".git", "__pycache__"}
TEXT_SUFFIXES = {".html", ".css", ".js", ".txt", ".md", ".json", ".xml", ".svg", ".sql"}
SALT = "pcode27-portfolio-v1:"

SECRET_PATTERNS = {
    "aws-access-key": re.compile(r"AKIA[0-9A-Z]{16}"),
    "github-token": re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),
    "openai-style-key": re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}"),
    "google-api-key": re.compile(r"AIza[0-9A-Za-z_\-]{35}"),
    "groq-key": re.compile(r"\bgsk_[A-Za-z0-9]{20,}"),
    "slack-token": re.compile(r"xox[baprs]-[A-Za-z0-9\-]{10,}"),
    "private-key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "assigned-password": re.compile(r"(?i)\b(password|passwd|pwd|secret|api_key|apikey|token)\s*[:=]\s*['\"][^'\"\s]{4,}['\"]"),
    "connection-string": re.compile(r"(?i)\b(postgres(ql)?|mysql|mongodb(\+srv)?|snowflake)://[^\s'\"<]+"),
    "snowflake-account-url": re.compile(r"(?i)[a-z0-9_\-]+\.(snowflakecomputing)\.com"),
}

GITHUB_REPO_LINK = re.compile(r"https?://(?:www\.)?github\.com/([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+)")


def normalize_tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def term_hashes(term: str) -> set[str]:
    """A term matches in spaced form ('acme health') or compact form ('acmehealth')."""
    tokens = normalize_tokens(term)
    if not tokens:
        return set()
    forms = {" ".join(tokens), "".join(tokens)}
    return {hashlib.sha256((SALT + f).encode()).hexdigest() for f in forms}


def load_denylist(tools: Path = TOOLS) -> tuple[set[str], int]:
    """Returns (hashes, max_ngram). Lines: '<sha256> <ngram_len>'."""
    path = tools / "denylist.sha256"
    hashes: set[str] = set()
    max_n = 1
    if not path.exists():
        return hashes, max_n
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        digest, n = line.split()
        hashes.add(digest)
        max_n = max(max_n, int(n))
    return hashes, max_n


def published_files(root: Path = ROOT) -> list[Path]:
    out = []
    for p in root.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(root)
        if any(part in EXCLUDED_DIRS or part.startswith(".") for part in rel.parts):
            continue
        out.append(p)
    return sorted(out)


class _TextAndLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.text: list[str] = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if value is None:
                continue
            if name in ("href", "src"):
                self.links.append(value)
            if name in ("alt", "title", "content", "aria-label"):
                self.text.append(value)

    def handle_data(self, data):
        self.text.append(data)


def find_denied(text: str, hashes: set[str], max_n: int) -> list[str]:
    """Returns the matched n-grams (shown so the author can find them)."""
    tokens = normalize_tokens(text)
    hits = []
    for n in range(1, max_n + 1):
        for i in range(len(tokens) - n + 1):
            gram = tokens[i : i + n]
            for form in (" ".join(gram), "".join(gram)):
                if hashlib.sha256((SALT + form).encode()).hexdigest() in hashes:
                    hits.append(" ".join(gram))
                    break
    return sorted(set(hits))


def check(root: Path = ROOT, tools: Path = TOOLS) -> list[str]:
    problems: list[str] = []
    hashes, max_n = load_denylist(tools)
    public_repos_path = tools / "public_repos.json"
    public = json.loads(public_repos_path.read_text(encoding="utf-8")) if public_repos_path.exists() else {"owner": "", "repos": []}
    owner = public["owner"].lower()
    allowed = {r.lower() for r in public["repos"]}

    if not hashes:
        problems.append("tools/denylist.sha256 missing or empty: redaction check cannot run")

    for path in published_files(root):
        rel = path.relative_to(root).as_posix()
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        raw = path.read_text(encoding="utf-8")
        # Scan both the raw source and the decoded text, so entities can't hide a name.
        scan_text = raw + "\n" + html.unescape(raw)
        for hit in find_denied(scan_text, hashes, max_n):
            problems.append(f"{rel}: redacted term present: '{hit}'")
        for name, pat in SECRET_PATTERNS.items():
            for m in pat.finditer(raw):
                problems.append(f"{rel}: possible secret ({name}): '{m.group(0)[:12]}...'")
        for m in GITHUB_REPO_LINK.finditer(raw):
            o, repo = m.group(1).lower(), m.group(2).lower().removesuffix(".git")
            if o == owner and repo not in allowed:
                problems.append(f"{rel}: links to non-public repo '{m.group(1)}/{m.group(2)}'")
        if path.suffix.lower() == ".html":
            parser = _TextAndLinks()
            parser.feed(raw)
            for link in parser.links:
                u = urlparse(link)
                if u.scheme or link.startswith(("#", "mailto:", "//")):
                    continue
                target = (path.parent / u.path).resolve() if u.path else path
                if u.path.endswith("/"):
                    target = target / "index.html"
                if not target.exists():
                    problems.append(f"{rel}: broken local link '{link}'")
    return problems


def main() -> int:
    problems = check()
    for p in problems:
        print(p)
    print(f"check_site: {len(published_files())} files scanned, {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
