# Portfolio

Static portfolio site for GitHub Pages: plain HTML, CSS and JavaScript. No build step, no dependencies, no third-party scripts, no trackers.

## Layout

| Path | Purpose |
|---|---|
| `index.html`, `styles.css` | The site: hero, card grid, case-study dialogs |
| `app.js` | Plain-JS SVG charts and dialog wiring; illustrative charts run ported project logic on seeded synthetic data |
| `tools/check_site.py` | Public-safety gate: redaction, secrets, repo links, local links |
| `tools/denylist.sha256` | Salted hashes of terms that must never appear (the plain list is private) |
| `tools/build_denylist.py` | Rebuilds the hash file from `private/denylist.txt` |
| `tools/public_repos.json` | Repos the site may link to; refresh with `tools/refresh_public_repos.py` |
| `tools/verify_claims.py` | Grounding check: each claim on the page traces to text in a source file |
| `tests/` | Gate tests (`python -m unittest discover -s tests`; stdlib only, chart-logic tests need Node) |
| `private/` | Gitignored: plain-text denylist and claims ledger |

## Before every publish

```
python tools/refresh_public_repos.py      # if repo visibility changed
python tools/build_denylist.py            # if private/denylist.txt changed
python -m unittest discover -s tests
python tools/verify_claims.py --clones <dir with local clones>
```

The pre-commit hook in `.githooks/pre-commit` runs the gate tests. Enable it once with
`git config core.hooksPath .githooks`.

## Where the checks stop

- The denylist only catches terms someone put on it. A new client name needs a new line in `private/denylist.txt`.
- Hash matching works on whole words and phrases up to the longest listed term. It will not catch a name split across an HTML tag boundary inside a word.
- The grounding check proves the cited text exists in the source; it does not prove the page's paraphrase of it is fair. That part is still a human read.
