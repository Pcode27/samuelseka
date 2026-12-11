"""Gate tests for the public-safety checker and the site itself.

Run: python -m unittest discover -s tests   (stdlib only, < 1 s)
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import check_site as cs  # noqa: E402


def make_tools(tmp: Path, terms: list[str], owner="someone", public=("open-repo",)) -> Path:
    tools = tmp / "tools"
    tools.mkdir()
    rows = []
    for t in terms:
        n = len(cs.normalize_tokens(t))
        rows += [f"{h} {n}" for h in cs.term_hashes(t)]
    (tools / "denylist.sha256").write_text("# test\n" + "\n".join(rows) + "\n", encoding="utf-8")
    (tools / "public_repos.json").write_text(json.dumps({"owner": owner, "repos": list(public)}), encoding="utf-8")
    return tools


def site(tmp: Path, html: str, extra: dict[str, str] | None = None) -> Path:
    root = tmp / "site"
    root.mkdir()
    (root / "index.html").write_text(html, encoding="utf-8")
    for name, body in (extra or {}).items():
        (root / name).write_text(body, encoding="utf-8")
    return root


class RedactionTests(unittest.TestCase):
    def run_check(self, html, terms, **kw):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            return cs.check(site(tmp, html), make_tools(tmp, terms, **kw))

    def test_clean_page_passes(self):
        self.assertEqual(self.run_check("<p>Hospital group analytics.</p>", ["Acme Health"]), [])

    def test_spaced_term_caught(self):
        probs = self.run_check("<p>Built for Acme Health in 2025.</p>", ["Acme Health"])
        self.assertTrue(any("redacted term" in p for p in probs), probs)

    def test_compact_and_case_variants_caught(self):
        for text in ("ACMEHEALTH", "acme-health", "Acme_Health", "acme   health"):
            probs = self.run_check(f"<p>{text}</p>", ["Acme Health"])
            self.assertTrue(probs, text)

    def test_html_entity_obfuscation_caught(self):
        probs = self.run_check("<p>Ac&#109;e Health</p>", ["Acme Health"])
        self.assertTrue(probs)

    def test_attribute_text_caught(self):
        probs = self.run_check('<img src="index.html" alt="Acme Health logo">', ["Acme Health"])
        self.assertTrue(probs)

    def test_table_name_caught_in_code_block(self):
        probs = self.run_check("<pre>SELECT * FROM fact_orders_raw</pre>", ["fact_orders_raw"])
        self.assertTrue(probs)

    def test_substring_inside_longer_word_not_flagged(self):
        # 'ksh' should not fire inside 'workshop'
        self.assertEqual(self.run_check("<p>workshop</p>", ["KSH"]), [])

    def test_css_and_other_text_files_scanned(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            root = site(tmp, "<p>ok</p>", {"styles.css": "/* Acme Health theme */"})
            probs = cs.check(root, make_tools(tmp, ["Acme Health"]))
            self.assertTrue(any("styles.css" in p for p in probs))

    def test_missing_denylist_is_a_failure(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            tools = make_tools(tmp, [])
            (tools / "denylist.sha256").unlink()
            probs = cs.check(site(tmp, "<p>ok</p>"), tools)
            self.assertTrue(any("denylist" in p for p in probs))


class SecretTests(unittest.TestCase):
    def check_text(self, text):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            return cs.check(site(tmp, f"<pre>{text}</pre>"), make_tools(tmp, ["zzzz"]))

    def test_patterns(self):
        samples = {
            "aws": "AKIAABCDEFGHIJKLMNOP",
            "github": "ghp_" + "a" * 30,
            "openai": "sk-" + "b" * 30,
            "google": "AIza" + "c" * 35,
            "groq": "gsk_" + "d" * 30,
            "pem": "-----BEGIN RSA PRIVATE KEY-----",
            "password": "password = 'hunter22'",
            "conn": "postgres://user:pw@host/db",
            "snowflake": "ab12345.eu-west-1.snowflakecomputing.com",
        }
        for name, s in samples.items():
            self.assertTrue(self.check_text(s), name)

    def test_placeholders_not_flagged(self):
        self.assertEqual(self.check_text("api_key = os.environ['KEY']"), [])


class LinkTests(unittest.TestCase):
    def run_links(self, html):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            return cs.check(site(tmp, html), make_tools(tmp, ["zzzz"], owner="Owner", public=("open-repo",)))

    def test_public_repo_allowed(self):
        self.assertEqual(self.run_links('<a href="https://github.com/Owner/open-repo">x</a>'), [])

    def test_private_repo_blocked(self):
        probs = self.run_links('<a href="https://github.com/Owner/secret-repo">x</a>')
        self.assertTrue(any("non-public repo" in p for p in probs))

    def test_owner_match_is_case_insensitive(self):
        probs = self.run_links('<a href="https://github.com/owner/Secret-Repo.git">x</a>')
        self.assertTrue(probs)

    def test_profile_link_allowed(self):
        self.assertEqual(self.run_links('<a href="https://github.com/Owner">x</a>'), [])

    def test_broken_local_link(self):
        probs = self.run_links('<a href="missing.html">x</a>')
        self.assertTrue(any("broken local link" in p for p in probs))

    def test_anchor_and_mailto_ignored(self):
        self.assertEqual(self.run_links('<a href="#top">x</a><a href="mailto:a@b.c">y</a>'), [])


class LiveSiteTests(unittest.TestCase):
    """The real site must pass the gate and keep its editorial rules."""

    def test_site_passes_gate(self):
        self.assertEqual(cs.check(), [])

    def test_denylist_file_holds_only_hashes(self):
        for line in (ROOT / "tools" / "denylist.sha256").read_text(encoding="utf-8").splitlines():
            if line.startswith("#") or not line.strip():
                continue
            self.assertRegex(line, r"^[0-9a-f]{64} \d+$")

    def test_private_dir_is_gitignored(self):
        self.assertIn("private/", (ROOT / ".gitignore").read_text(encoding="utf-8"))

    def test_private_cases_never_link_to_repos(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        dialogs = dict(re.findall(r'<dialog id="d-([a-z]+)"(.*?)</dialog>', html, re.S))
        self.assertEqual(len(dialogs), 10)
        public = {"ukweli", "eo"}
        for name, body in dialogs.items():
            if name not in public:
                self.assertNotIn("github.com/", body, name)

    def test_anonymisation_note_in_footer_not_on_cards(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("[Private / Proprietary Codebase]", html)
        footer = html[html.index('<footer'):]
        self.assertIn("anonymisation", footer)

    def test_case_studies_stay_under_250_words(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        for name, body in re.findall(r'<dialog id="d-([a-z]+)"(.*?)</dialog>', html, re.S):
            body = re.sub(r"<details.*?</details>", " ", body, flags=re.S)
            body = re.sub(r"<figure.*?</figure>", " ", body, flags=re.S)
            words = re.sub(r"<[^>]+>", " ", body).split()
            self.assertLessEqual(len(words), 250, f"{name}: {len(words)} words")

    def test_every_card_has_preview_dialog_and_known_chart(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "app.js").read_text(encoding="utf-8")
        known = set(re.findall(r"(\w+): viz\w+", js[js.index("var VIZ = {"):]))
        cards = re.findall(r'<article class="card" data-project="([a-z]+)">', html)
        self.assertEqual(len(cards), 10)
        for c in cards:
            self.assertIn(f'data-viz="{c}" data-mini', html, c)
            self.assertIn(f'<dialog id="d-{c}"', html, c)
            self.assertIn(c, known, c)
            self.assertEqual(html.count(f'data-viz="{c}"'), 2, c)

    def test_code_only_inside_collapsed_details(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        stripped = re.sub(r'<details class="logic">.*?</details>', "", html, flags=re.S)
        self.assertNotIn("<pre", stripped)
        self.assertNotIn("<details open", html)

    def test_no_em_dashes_or_template_vocabulary(self):
        for f in ("index.html", "app.js"):
            text = (ROOT / f).read_text(encoding="utf-8")
            self.assertNotIn("\u2014", text, f)
            banned = ["delve", "robust", "comprehensive", "seamless", "cutting-edge", "leverage",
                      "game-changer", "unlock", "empower", "synergy", "tapestry", "landscape"]
            for word in banned:
                self.assertNotRegex(text.lower(), rf"\b{re.escape(word)}\b", f"{f}: {word}")

    def test_no_tabs_and_no_third_party_scripts(self):
        text = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('role="tablist"', text)
        for src in re.findall(r'<script[^>]*src="([^"]+)"', text):
            self.assertFalse(src.startswith(("http", "//")), src)
        self.assertNotRegex((ROOT / "styles.css").read_text(encoding="utf-8"), r"@import|url\(http")


@unittest.skipUnless(shutil.which("node"), "node not installed")
class ChartLogicTests(unittest.TestCase):
    """The illustrative charts run ported project logic; check it behaves like the original."""

    @classmethod
    def setUpClass(cls):
        script = r"""
const m = require(process.argv[1]);
const t = m.reorderSim('transient'), s = m.reorderSim('sustained');
const rv = m.revenueData();
console.log(JSON.stringify({
  t: {label: t.label, z: t.z, ropBase: t.ropBase, ropNew: t.ropNew, minStock: Math.min(...t.stock)},
  s: {label: s.label, z: s.z, ropBase: s.ropBase, ropNew: s.ropNew, minStock: Math.min(...s.stock)},
  complete: rv.map(r => r.complete),
  fees: [10, 50, 51, 200, 500, 1000, 5000].map(m.fee),
  cls: [m.classifySpike([20,20,20,20,20,20,20,150,20,20,20,20,20,20], 20),
        m.classifySpike([40,40,40,40,40,40,40,40,40,40,40,40,40,40], 20),
        m.classifySpike([60,60,60,60,60,60,60,20,20,20,20,20,20,20], 20),
        m.classifySpike([20,20], 20)],
  ss: [m.safetyStock(4, 14, 0, 20), m.safetyStock(4, 14, 3, 20)],
  viz: m.VIZ
}));
"""
        out = subprocess.run(["node", "-e", script, str(ROOT / "app.js")], capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out)

    def test_transient_spike_does_not_move_reorder_point(self):
        self.assertEqual(self.r["t"]["label"], "TRANSIENT")
        self.assertGreaterEqual(self.r["t"]["z"], 2.0)
        self.assertAlmostEqual(self.r["t"]["ropBase"], self.r["t"]["ropNew"])

    def test_sustained_shift_raises_reorder_point(self):
        self.assertEqual(self.r["s"]["label"], "SUSTAINED")
        self.assertGreaterEqual(self.r["s"]["z"], 2.0)
        self.assertGreater(self.r["s"]["ropNew"], self.r["s"]["ropBase"] * 1.3)

    def test_simulated_stock_never_negative(self):
        self.assertGreaterEqual(self.r["t"]["minStock"], 0)
        self.assertGreaterEqual(self.r["s"]["minStock"], 0)

    def test_only_last_month_flagged_partial(self):
        self.assertEqual(self.r["complete"], [True] * 13 + [False])

    def test_fee_tiers_match_code(self):
        self.assertEqual([round(f * 350) for f in self.r["fees"]], [350, 350, 800, 800, 1800, 3200, 5500])

    def test_classifier_port_matches_python_rules(self):
        self.assertEqual(self.r["cls"], ["TRANSIENT", "SUSTAINED", "DECLINING", "SUSTAINED"])

    def test_safety_stock_formula(self):
        import math
        self.assertAlmostEqual(self.r["ss"][0], 1.645 * 4 * math.sqrt(14), places=6)
        self.assertAlmostEqual(self.r["ss"][1], 1.645 * math.sqrt(14 * 16 + 400 * 9), places=6)

    def test_all_ten_charts_registered(self):
        self.assertEqual(len(self.r["viz"]), 10)


if __name__ == "__main__":
    unittest.main()
