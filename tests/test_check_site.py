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

    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(ROOT / "tools"))
        import build_pages
        cls.bp = build_pages
        cls.index = (ROOT / "index.html").read_text(encoding="utf-8")
        cls.pages = {p["slug"]: (ROOT / "work" / f"{p['slug']}.html").read_text(encoding="utf-8")
                     for p in build_pages.PROJECTS}
        cls.js = (ROOT / "app.js").read_text(encoding="utf-8")
        cls.known = set(re.findall(r"(\w+): viz\w+", cls.js[cls.js.index("var VIZ = {"):cls.js.index("};", cls.js.index("var VIZ = {"))]))

    def all_html(self):
        return {"index.html": self.index, **{f"work/{k}.html": v for k, v in self.pages.items()}}

    def test_site_passes_gate(self):
        self.assertEqual(cs.check(), [])

    def test_pages_are_built_from_current_sources(self):
        self.assertEqual(subprocess.run([sys.executable, str(ROOT / "tools" / "build_pages.py"), "--check"],
                                        capture_output=True, text=True).returncode, 0)

    def test_denylist_file_holds_only_hashes(self):
        for line in (ROOT / "tools" / "denylist.sha256").read_text(encoding="utf-8").splitlines():
            if line.startswith("#") or not line.strip():
                continue
            self.assertRegex(line, r"^[0-9a-f]{64} \d+$")

    def test_private_dir_is_gitignored(self):
        self.assertIn("private/", (ROOT / ".gitignore").read_text(encoding="utf-8"))

    def test_every_card_links_to_its_page_with_a_known_preview(self):
        cards = re.findall(r'<a class="card(?: featured)?" href="work/([a-z-]+)\.html" data-project="([a-z-]+)">\s*'
                           r'<div class="viz viz-mini" data-viz="([a-z]+)" data-mini', self.index)
        self.assertEqual([c[0] for c in cards], [p["slug"] for p in self.bp.PROJECTS])
        for href, proj, viz in cards:
            self.assertEqual(href, proj)
            self.assertTrue((ROOT / "work" / f"{href}.html").exists(), href)
            self.assertIn(viz, self.known, viz)

    def test_brand_card_removed(self):
        for name, text in {**self.all_html(), "app.js": self.js}.items():
            self.assertNotIn("brand check", text.lower(), name)
            self.assertNotIn("vizBrand", text, name)

    def test_every_page_chart_is_registered(self):
        for slug, html in self.pages.items():
            charts = re.findall(r'data-viz="([a-z]+)"', html)
            self.assertGreaterEqual(len(charts), 1, slug)
            for c in charts:
                self.assertIn(c, self.known, f"{slug}: {c}")

    def test_pages_have_the_full_case_study_structure(self):
        for slug, html in self.pages.items():
            for part in ('class="back" href="../index.html"', '<dl class="facts">', 'class="glance"',
                         "<h2>Context</h2>", "Trade-offs and what I would do next", '<nav class="pager"'):
                self.assertIn(part, html, f"{slug}: {part}")

    def test_pages_go_deep_enough_to_stand_alone(self):
        for slug, html in self.pages.items():
            body = html[html.index("<main"):html.index("</main>")]
            body = re.sub(r"<details.*?</details>", " ", body, flags=re.S)
            words = re.sub(r"<[^>]+>", " ", body).split()
            self.assertGreaterEqual(len(words), 650, f"{slug}: {len(words)} words")

    def test_private_projects_never_link_to_repos(self):
        public = {p["slug"] for p in self.bp.PROJECTS if p.get("repo")}
        self.assertEqual(public, {"ukweli-lens", "climate-loss"})
        for slug, html in self.pages.items():
            main = html[html.index("<main"):html.index("</main>")]
            if slug not in public:
                self.assertNotIn("github.com/", main, slug)

    def test_anonymisation_note_in_every_footer(self):
        for name, html in self.all_html().items():
            footer = html[html.index("<footer"):]
            self.assertIn("anonymisation", footer, name)
            self.assertNotIn("[Private / Proprietary Codebase]", html, name)

    def test_code_only_inside_collapsed_details(self):
        for name, html in self.all_html().items():
            stripped = re.sub(r'<details class="logic">.*?</details>', "", html, flags=re.S)
            self.assertNotIn("<pre", stripped, name)
            self.assertNotIn("<details open", html, name)

    def test_no_em_dashes_or_template_vocabulary(self):
        texts = {**self.all_html(), "app.js": self.js, "tools/build_pages.py": (ROOT / "tools" / "build_pages.py").read_text(encoding="utf-8")}
        banned = ["delve", "robust", "comprehensive", "seamless", "cutting-edge", "leverage", "game-changer",
                  "unlock", "empower", "synergy", "tapestry", "landscape", "crucial", "nuanced", "multifaceted",
                  "furthermore", "moreover", "pivotal", "underscore", "foster", "showcase", "intricate",
                  "vibrant", "fundamental", "significant", "interplay"]
        for name, text in texts.items():
            self.assertNotIn("—", text, name)
            for word in banned:
                self.assertNotRegex(text.lower(), rf"\b{re.escape(word)}\b", f"{name}: {word}")

    def test_no_builder_jargon_in_prose(self):
        jargon = ["UPD", "HMIS", "INN", "SOH", "SKU", "CSUC", "PRWPS", "RAG", "ROP"]
        for name, html in self.all_html().items():
            prose = re.sub(r"<details.*?</details>", " ", html, flags=re.S)
            prose = re.sub(r"<[^>]+>", " ", prose)
            for term in jargon:
                self.assertNotRegex(prose, rf"\b{term}s?\b", f"{name}: {term}")

    def test_no_tabs_and_no_third_party_scripts(self):
        for name, text in self.all_html().items():
            self.assertNotIn('role="tablist"', text, name)
            self.assertNotIn("<dialog", text, name)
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
const T = m.TRANSFER_CASES, fac = {median: 10, sd: 3};
const base = m.countSource(m.countRows(0));
const dup = m.countRows(0); const resend = dup.concat(dup.map(r => Object.assign({}, r, {rk: r.rk + 'b'})));
console.log(JSON.stringify({
  viz: m.VIZ,
  complete: m.revenueData().map(r => r.complete),
  fees: [10, 50, 51, 200, 500, 1000, 5000].map(m.fee),
  ex: m.exposureBridge({pending: 60, submitted: 40, unknown: 8, unknownPending: 8, pharmacy: 5, theatre: 1, credit: 1}),
  pace: [m.paceStatus(10, 10, null, null), m.paceStatus(5, 10, null, 1), m.paceStatus(5, 10, 1, null),
         m.paceStatus(5, 10, 0.95, 1), m.paceStatus(5, 10, 0.94, 1), m.paceStatus(5, 10, 0.7, 1), m.paceStatus(5, 10, 0.69, 1)],
  track: m.trackAt({target: 100, s: [10, 20, 30, 40, 50, 60]}, 6),
  status: [m.stockStatus({qty: -1, adc: 2}), m.stockStatus({qty: 5, adc: 0}), m.stockStatus({qty: 0, adc: 2}),
           m.stockStatus({qty: 13, adc: 2}), m.stockStatus({qty: 14, adc: 2}), m.stockStatus({qty: 59, adc: 2}), m.stockStatus({qty: 60, adc: 2})],
  tr: [m.redistribute(T.antibiotic.stores), m.redistribute(T.fluid.stores), m.redistribute(T.reagent.stores)],
  donorKeeps: m.redistribute([{name: 'A', qty: 1000, adc: 10}, {name: 'B', qty: 0, adc: 30}]),
  lt: [m.itemLeadTime([5, 6], fac), m.itemLeadTime([8, 9, 10], fac), m.itemLeadTime([30, 40, 50], fac)],
  mad: m.madSpread([1, 2, 3, 4, 100]),
  ss: [m.safetyStock(1.645, 10, 4, 10, 0), m.safetyStock(1.645, 10, 4, 10, 3)],
  alpha: [0, 1, 2, 3, 4, 7].map(m.seasonalAlpha),
  blend: [m.seasonalBlend(1.45, 1.0, 0), m.seasonalBlend(1.45, 1.0, 4), m.seasonalBlend(3, 3, 4), m.seasonalBlend(0.1, 0.1, 2)],
  act: [{usedIn: 'X', store: 'Y', idle: 400}, {usedIn: 'Y', store: 'Y', idle: 400}, {idle: null}, {idle: 180}, {idle: 179}, {idle: 90}, {idle: 89}].map(m.idleActionV3),
  idle: [60, 90, 180].map(t => m.idleSummaryV3(m.idleData(), t)),
  cap: m.idleSummaryV3([{store: 'A', usedIn: 'B', idle: 120, qty: 1000, cost: 2, value: 2000, usedRate: 1}], 90),
  excess: m.idleSummaryV3([{store: 'A', idle: 0, qty: 500, cost: 1, value: 500, adc: 2}], 90),
  cs: m.countSource([{rk: 'a', ver: 1, del: '0', uk: 'p1'}, {rk: 'a', ver: 2, del: '0', uk: 'p1'},
                     {rk: 'b', ver: 1, del: '1', uk: 'p2'}, {rk: 'c', ver: 1, del: 'false', uk: ''},
                     {rk: 'd', ver: 1, del: null, uk: 'p1'}]),
  base: base,
  grow: m.countSource(m.countRows(18), base),
  resend: m.countSource(resend, base),
  empty: m.countSource([]),
  impossible: m.countSource([{rk: null, del: '0', uk: 'p1'}, {rk: null, del: '0', uk: 'p2'}].slice(0, 1))
}));
"""
        out = subprocess.run(["node", "-e", script, str(ROOT / "app.js")], capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out)

    def test_all_page_charts_registered(self):
        self.assertEqual(set(self.r["viz"]), {"revenue", "exposure", "transfer", "leadtime", "seasonal", "idle", "pace",
                                              "counts", "master", "tax", "peerpal", "basket", "ibr", "ukweli", "eo"})

    def test_only_last_month_flagged_partial(self):
        self.assertEqual(self.r["complete"], [True] * (len(self.r["complete"]) - 1) + [False])

    def test_fee_tiers_match_code(self):
        self.assertEqual([round(f * 350) for f in self.r["fees"]], [350, 350, 800, 800, 1800, 3200, 5500])

    def test_exposure_counts_unknown_payer_once(self):
        ex = self.r["ex"]
        self.assertEqual(ex["totalAr"], 100)
        self.assertEqual(ex["totalExposure"], 107)          # balance + flow, unknown not added
        self.assertEqual(ex["recoverableInternal"], 67)     # pending + flow
        self.assertEqual(ex["attributedPending"], 52)
        self.assertEqual(ex["doubleCounted"] - ex["totalExposure"], 8)

    def test_pace_status_thresholds(self):
        self.assertEqual(self.r["pace"], ["met", None, "off", "on", "risk", "risk", "off"])

    def test_track_uses_last_four_weekly_gains(self):
        t = self.r["track"]
        self.assertAlmostEqual(t["rate"], 10)
        self.assertEqual(t["status"], "on")

    def test_stock_status_bands(self):
        self.assertEqual(self.r["status"], ["Negative", "No recent demand", "Stocked out", "Critical", "Low", "Low", "Adequate"])

    def test_transfer_fills_to_thirty_days_largest_need_first(self):
        ab, fl, rg = self.r["tr"]
        self.assertEqual([(m["to"], m["qty"]) for m in ab], [("Outpatient pharmacy", 620), ("Inpatient pharmacy", 240)])
        self.assertTrue(all(abs(m["coverAfter"] - 30) < 1e-9 for m in ab + fl))
        self.assertEqual({m["from"] for m in fl}, {"Theatre"})

    def test_store_without_usage_never_donates(self):
        self.assertEqual(self.r["tr"][2], [])

    def test_donor_keeps_sixty_days(self):
        mv = self.r["donorKeeps"]
        self.assertEqual(mv[0]["qty"], 400)   # 1000 on hand, keeps 60 x 10 = 600, receiver needs 900

    def test_lead_time_sources_and_cap(self):
        few, own, slow = self.r["lt"]
        self.assertEqual(few["source"], "Facility median")
        self.assertEqual((own["lt"], own["source"]), (9, "Measured (this item)"))
        self.assertEqual((slow["lt"], slow["source"]), (20, "Measured, capped"))

    def test_median_spread_ignores_one_outlier(self):
        self.assertAlmostEqual(self.r["mad"], 1.4826, places=4)

    def test_safety_stock_grows_with_lead_time_spread(self):
        a, b = self.r["ss"]
        self.assertAlmostEqual(a, 1.645 * (10 * 16) ** 0.5)
        self.assertGreater(b, a)

    def test_seasonal_trust_and_clip(self):
        self.assertEqual(self.r["alpha"], [0, 0.2, 0.4, 0.6, 0.75, 0.75])
        b = self.r["blend"]
        self.assertAlmostEqual(b[0], 1.45)
        self.assertAlmostEqual(b[1], 0.25 * 1.45 + 0.75)
        self.assertEqual((b[2], b[3]), (1.8, 0.7))

    def test_idle_actions_in_source_order(self):
        self.assertEqual(self.r["act"], ["Transfer to a store that uses it", "Review: return or write off",
                                         "Review: return or write off", "Review: return or write off",
                                         "Stop reordering", "Stop reordering", "Reduce next order"])

    def test_idle_value_shrinks_as_threshold_rises(self):
        v = [s["idleValue"] for s in self.r["idle"]]
        self.assertGreater(v[0], v[1])
        self.assertGreater(v[1], v[2])
        self.assertEqual(len({round(s["excess"]) for s in self.r["idle"]}), 1)

    def test_releasable_capped_at_six_months_of_receiver_use(self):
        self.assertAlmostEqual(self.r["cap"]["releasable"], 182 * 2)

    def test_excess_is_only_the_part_above_180_days(self):
        self.assertEqual(self.r["excess"]["excess"], 500 - 360)
        self.assertEqual(self.r["excess"]["idleValue"], 0)

    def test_count_keeps_latest_version_drops_deleted(self):
        cs = self.r["cs"]
        self.assertEqual((cs["raw"], cs["superseded"], cs["deleted"], cs["records"], cs["patients"], cs["nokey"]),
                         (5, 1, 1, 3, 1, 1))

    def test_normal_growth_publishes(self):
        self.assertEqual(self.r["base"]["status"], "ok")
        self.assertEqual(self.r["grow"]["status"], "ok")

    def test_resent_history_is_held_for_review(self):
        rs = self.r["resend"]
        self.assertEqual(rs["status"], "review")
        self.assertTrue(any("records moved over 20%" in x for x in rs["reasons"]))

    def test_impossible_or_empty_results_need_review(self):
        self.assertIn("no records", self.r["empty"]["reasons"])
