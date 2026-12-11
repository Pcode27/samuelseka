"""Build the case-study pages and the index card grid from one list of projects.

Each project's body lives in tools/pages/<slug>.html (plain HTML fragment). This script wraps it in the shared
page shell (head, header with facts and at-a-glance, prev/next navigation, footer) and writes work/<slug>.html.
It also regenerates the card grid in index.html between the <!-- cards:start --> and <!-- cards:end --> markers,
so every card links to a page that exists and shows the same title as that page.

Run: python tools/build_pages.py        (writes files)
     python tools/build_pages.py --check (exit 1 if any output is stale; used by the gate tests)
"""
from __future__ import annotations

import html
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRAGMENTS = ROOT / "tools" / "pages"
OUT = ROOT / "work"

# section: "bi" (analytics and data engineering) or "ai" (AI systems with guardrails)
PROJECTS = [
    dict(slug="hospital-intelligence", section="featured", viz="revenue",
         kicker="Business intelligence · Hospital group · Most recent",
         title="Revenue and inventory intelligence for a hospital group",
         card_title="Revenue and inventory intelligence for a hospital group",
         hook="The tool finance and pharmacy use to track revenue, money owed and stock across every store, with each number tied to a written rule.",
         stats=[("1×", "every shilling owed counted once"), ("4", "places a lead time can come from, labelled per item"), ("7", "views, from a daily briefing to plain-English questions")],
         pills=["Python", "SQL", "Streamlit", "Plotly", "Cloud data warehouse"],
         standfirst="A decision tool I designed and built for the finance and pharmacy teams of a private hospital group. It answers three questions every week: is revenue really moving, how much money is owed and who has to act on it, and what should each store order, move or stop buying. Every number on screen comes from a rule that is written down, so a manager can act on it without second-guessing the data.",
         facts=[("Role", "Senior Data Scientist. Sole developer of both dashboards: warehouse queries, business rules, forecasting, interface and AI briefing. Teammates later added a warehouse switch on the shared platform"), ("Used by", "Finance, pharmacy and hospital leadership"), ("Stack", "Python, SQL, Streamlit, Plotly, cloud data warehouse"), ("Status", "Part of the group's internal analytics app. Inventory rebuilt in November 2026 on the hospital's newer data feed")],
         glance=[("The problem", "Revenue seemed to collapse at every month end, money owed was counted twice, and pharmacy ordered without measured lead times or real unit costs."),
                 ("What I built", "A revenue view that knows when a month is still in progress and shows each shilling owed once. Beside it, an inventory engine that measures lead times from real deliveries, plans for seasonal disease peaks and moves stock between stores before buying more."),
                 ("The outcome", "Finance and pharmacy work from one warehouse with rules they can check. Every alert says why it fired, and the AI summary may only repeat numbers the rules produced.")]),
    dict(slug="internal-reporting", section="featured2", viz="pace",
         kicker="Internal reporting · Company leadership",
         title="Company goals and an auditable patient count",
         card_title="Company goals and an auditable patient count",
         hook="The weekly report leadership reads: five quarterly goals judged on pace, and a patient count that can be traced back to every source it came from.",
         stats=[("5", "quarterly goals judged on pace, not percent"), ("31", "deliberate faults the test suite must catch"), ("20%", "move since the last publish holds a source for review")],
         pills=["Python", "SQL stored procedures", "Streamlit", "Altair", "unittest"],
         standfirst="The weekly report my company's leadership uses to run the business. It tracks five quarterly goals and the single number the company is judged on: how many unique patients its data covers. I built it so that a goal reads \"at risk\" early enough to act on, and so that the patient count can be explained line by line to anyone who asks where it came from.",
         facts=[("Role", "Senior Data Scientist. Sole developer: dashboard, warehouse counting procedure, source-discovery tool and test suites"), ("Used by", "Company leadership, weekly"), ("Stack", "Python, SQL stored procedures, Streamlit, Altair, unittest"), ("Status", "Part of the company's internal analytics app, updated weekly")],
         glance=[("The problem", "A goal 60% complete can be on track or badly behind, depending on the week. The patient count was stitched from more than a dozen hospital data sources with duplicates, edits and deletions."),
                 ("What I built", "A pace-based status for each goal; a counting procedure that keeps the latest version of each record, drops deletions and holds suspicious results for review; and a tool that finds new sources but lets only a person decide what they mean."),
                 ("The outcome", "Leadership sees on-track, at-risk or off-track from week two of a quarter, and every published patient figure has a checked, reproducible trail.")]),
    dict(slug="product-master", section="bi", viz="master",
         kicker="Data engineering · Four hospitals",
         title="One product list for four hospitals",
         card_title="One product list for four hospitals",
         hook="Mapped 17,086 product rows from four hospitals to 1,680 master products, so group reports count each medicine once.",
         stats=[("17,086", "product rows across four hospitals"), ("1,680", "master products, keyed by drug, dose and form")],
         pills=["Python", "SQL", "Regex", "Cloud data warehouse"],
         standfirst="A pipeline that reads each hospital's own product catalogue and maps every medicine to one master product, defined by its generic drug name, its dose and its form. It made group-wide questions possible for the first time: how much of this drug do we hold, use and buy across all four sites?",
         facts=[("Role", "Sole developer: extraction, matching rules, brand dictionary and validation"), ("Used by", "Pharmacy and supply-chain analytics across four hospitals"), ("Stack", "Python, SQL, regular expressions, cloud data warehouse"), ("Status", "Pipeline complete; loading held for human review of the unmatched list")],
         glance=[("The problem", "Each hospital typed its own names: brand names, generic names, typos, pack sizes. Medicines sat in the same lists as lab reagents, furniture and repair jobs."),
                 ("What I built", "A pipeline that keeps the latest version of each product, sorts items into medicines and everything else, and matches medicines to a generic name through a hand-built brand dictionary, then assigns one master ID per drug, dose and form."),
                 ("The outcome", "1,680 master products from 17,086 rows, with 28 found in all four hospitals. Every match carries its method and a confidence score, and the 1,739 medicines it could not match go to a review queue instead of being guessed.")]),
    dict(slug="tax-reconciliation", section="bi", viz="tax",
         kicker="Compliance analytics · Tax administration",
         title="Finding under-declared income across tax systems",
         card_title="Finding under-declared income across tax systems",
         hook="Turned separate tax systems into ranked audit case lists, removing every case already settled before an officer sees it.",
         stats=[("3", "independent cross-checks on declared sales"), ("4", "kinds of settlement removed before a case is raised")],
         pills=["SQL", "Trino", "Lakehouse"],
         standfirst="Reconciliation queries I wrote for a national tax administration's risk team. They compare what each business declares on its VAT returns, its income tax return, its electronic invoices and its customers' purchase records, and turn the gaps into a ranked list of cases with an estimate of the tax at stake.",
         facts=[("Role", "Wrote the reconciliation queries, from first prototype to final version"), ("Used by", "Compliance and debt-enforcement case selection"), ("Stack", "SQL (Trino), lakehouse tables"), ("Status", "Working queries, iterated from a first prototype to a dated final version")],
         glance=[("The problem", "One business reports to the tax authority through several separate channels, on different calendars and with different IDs. Naive joins double-count, and missing a single payment record means flagging someone who already paid."),
                 ("What I built", "Queries that line every source up to the business's own accounting year, compare three independent views of its sales, and remove anything already settled by a payment, a credit, an overpayment or an approved objection."),
                 ("The outcome", "Case lists an officer can trust, segmented by taxpayer office and by how long the business has been registered, with a materiality floor so small gaps do not waste anyone's time.")]),
    dict(slug="retail-basket", section="bi", viz="basket",
         kicker="Retail analytics · Grocery and bakery chain",
         title="Cross-selling and stock risk for a retail chain",
         card_title="Cross-selling and stock risk for a retail chain",
         hook="Store-level cross-sell recommendations tied to a stock-out forecast, so the team never promotes an item about to run out.",
         stats=[("3", "decisions in one tool: what to bundle, reorder and clear"), ("7 / 14 / 30", "days of cover marking critical, warning and watch")],
         pills=["SQL", "Python", "Streamlit", "Plotly"],
         standfirst="A dashboard for the leadership and buying team of a multi-store grocery and bakery chain. It finds product pairs that genuinely sell together in each store, prices the opportunity, and links that to a stock-out forecast so the team never promotes an item it cannot sell.",
         facts=[("Role", "Sole developer: SQL, scoring logic, stock-out forecast and dashboard"), ("Used by", "Leadership and procurement"), ("Stack", "SQL, Python, Streamlit, Plotly"), ("Status", "Built on six and a half months of till and stock data")],
         glance=[("The problem", "Raw pair counts are dominated by carrier bags and bread, which appear in almost every basket. Fee lines and services sat beside real products in the stock data."),
                 ("What I built", "A pair score that subtracts how often a product sells anyway, minimum basket counts per pair, a money estimate with its assumptions written down, and a days-of-cover forecast per product and store."),
                 ("The outcome", "An action list of bundle and promote-together ideas per store, with pairs hidden while the second product is low on stock, plus a reorder list sorted by the revenue it protects.")]),
    dict(slug="branch-rebalancing", section="bi", viz="ibr",
         kicker="Decision engine · Retail pharmacy chain",
         title="Moving dead stock to the branch that will sell it",
         card_title="Moving dead stock to the branch that will sell it",
         hook="Gives each stalled product one instruction (transfer, mark down, split or review) with freight cost and shelf life checked first.",
         stats=[("4", "possible actions, one chosen per stalled item"), ("5", "checks before any transfer is suggested")],
         pills=["Python", "Streamlit", "Fuzzy matching", "Simulation"],
         standfirst="A decision engine for a five-branch retail pharmacy chain. For every product that has stopped selling at a branch, it picks one action: move it to a branch where it sells, mark it down to the market price, split it across two branches, or review it for return or write-off.",
         facts=[("Role", "Sole developer: simulation, decision engine, price matching and app"), ("Used by", "Operations and merchandising (prototype)"), ("Stack", "Python, Streamlit, Plotly, fuzzy matching"), ("Status", "Prototype on simulated sales over the chain's real public catalogue")],
         glance=[("The problem", "Stalled stock is frozen cash with an expiry date. Moving it costs freight, and some of it is stalled because it is overpriced, not because nobody wants it."),
                 ("What I built", "Category-specific stall thresholds, a transfer rule with five guards, a three-layer competitor price match, and one recommendation per item with its expected recovery."),
                 ("The outcome", "A short, ordered list of instructions: shipping manifests per route and a markdown sheet, each with the reasoning attached.")]),
    dict(slug="peerpal-safety", section="ai", viz="peerpal",
         kicker="AI safety engineering · Mental-health app",
         title="Crisis detection for an AI mental-health companion",
         card_title="Crisis detection for an AI mental-health companion",
         hook="Built the classifier that raised crisis detection on a 31-message test set from 6% with keywords alone to 100%, across English, Swahili and Sheng.",
         stats=[("6% → 100%", "risky messages caught, keywords alone vs the full system"), ("1 of 15", "everyday messages wrongly escalated in the latest run")],
         pills=["Node.js", "PostgreSQL", "LLM classifiers", "Evals"],
         standfirst="PeerPal is an anonymous mental-health support app for young adults in Kenya, which I co-founded. Its safety pipeline decides how to answer every message sent to the AI companion. I built the language-model classifier that catches indirect and multilingual warning signs, the code rule that overrides it when it contradicts itself, and the live test suite every change must pass.",
         facts=[("Role", "Co-founder. Built the contextual risk classifier, its live test suite and the outage fix; the core pipeline is my co-founder's design"), ("Used by", "Every message sent to the AI companion"), ("Stack", "Node.js, PostgreSQL, hosted open-weight LLMs, node:test"), ("Status", "Live in staging; clinical review of thresholds pending")],
         glance=[("The problem", "People in distress rarely use obvious words, often write in Swahili or Sheng, and use dramatic figures of speech that are not emergencies. The AI provider can also fail silently."),
                 ("What I built", "A classifier that reads each message with the last six turns, a code rule that raises its level when its own reasoning says it should, and a 31-case live test suite with a keyword-only baseline."),
                 ("The outcome", "Risky test messages caught rose from 6% with keywords alone to 100%, with 1 of 15 ordinary messages escalated (limit 15%). A silent model outage was found, fixed and guarded against.")]),
    dict(slug="ukweli-lens", section="ai", viz="ukweli", repo="https://github.com/Pcode27/Ukweli_Lens",
         kicker="Applied NLP · Fact-checking",
         title="Ukweli Lens: checking claims in English, Swahili and Sheng",
         card_title="Ukweli Lens: checking claims in English, Swahili and Sheng",
         hook="A claim checker that looks up trusted Kenyan sources first, explains its working, and flags dangerous language separately from false language.",
         stats=[("3", "languages: English, Kiswahili, Sheng"), ("3", "evidence passages weighed per claim")],
         pills=["Django REST", "ChromaDB", "RoBERTa-MNLI", "spaCy"],
         standfirst="An API for Kenyan fact-checkers and moderators working on online abuse against women and on ethnic incitement. It checks a claim against official documents and trusted Kenyan sites, says whether the evidence supports or contradicts it, and separately flags language that is dangerous whether or not it is true.",
         facts=[("Role", "Wrote the codebase: document ingestion, retrieval, scoring and API"), ("Used by", "Built for fact-checkers and moderators (prototype)"), ("Stack", "Django REST, ChromaDB, sentence embeddings, RoBERTa-MNLI, spaCy"), ("Status", "Working prototype; source is public")],
         glance=[("The problem", "Global fact-checkers miss local slang and coded language, and a general model cannot tell a plain falsehood from a statement that could get someone hurt."),
                 ("What I built", "A pipeline that searches a local library of official documents by meaning, falls back to a site-restricted web search with translation, scores each passage for support or contradiction, and applies a separate harm discount."),
                 ("The outcome", "Every verdict comes with the evidence, the arithmetic behind the score, and the right helpline when the claim touches gender-based violence or incitement.")]),
    dict(slug="climate-loss", section="ai", viz="eo", repo="https://github.com/Pcode27/Predictive-Earth-Observation-For-Resilient-Automotive-Manufacturing-Dealership",
         kicker="Machine learning · Climate risk",
         title="Climate data and expected vehicle losses",
         card_title="Climate data and expected vehicle losses",
         hook="Joined ten years of daily climate data to vehicle loss records and compared eight models; the best explained 84% of daily loss on held-out days.",
         stats=[("0.836", "R², tuned random forest"), ("3,834", "days of climate data, 2015 to mid-2025")],
         pills=["Earth Engine", "scikit-learn", "XGBoost", "pandas"],
         standfirst="A study of how much daily loss a vehicle manufacturer or dealer should expect from weather, using ten years of satellite-era climate data and vehicle and insurance attributes. It compares tree-based models with simpler baselines and is honest about what the climate signal does and does not explain.",
         facts=[("Role", "Sole author: data pull, modelling and evaluation"), ("Used by", "Exploratory study for insurers and vehicle stockholders"), ("Stack", "Google Earth Engine, pandas, scikit-learn, XGBoost"), ("Status", "Complete notebook; source is public")],
         glance=[("The problem", "Floods and heat damage vehicle stock, but the loss records and the weather sit in different places, on different grids and in different units."),
                 ("What I built", "A pull of daily temperature and rainfall from a global climate record, converted on Google's servers, joined to daily loss records, then eight models tuned and compared."),
                 ("The outcome", "A tuned random forest explains 84% of the variation in daily loss on held-out days. The model leans mostly on business inputs; temperature carries about 5% of its weight.")]),
]


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def shell(p: dict, prev: dict | None, nxt: dict | None, body: str) -> str:
    facts = "".join(f"<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>" for k, v in p["facts"])
    glance = "".join(f"<div><h2>{esc(k)}</h2><p>{esc(v)}</p></div>" for k, v in p["glance"])
    pager = ""
    if prev:
        pager += f'<a class="prev" href="{prev["slug"]}.html"><span>Previous</span>{esc(prev["title"])}</a>'
    if nxt:
        pager += f'<a class="next" href="{nxt["slug"]}.html"><span>Next</span>{esc(nxt["title"])}</a>'
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(p["title"])} · Samuel Seka</title>
<meta name="description" content="{esc(p["hook"])}">
<meta name="referrer" content="no-referrer">
<link rel="stylesheet" href="../styles.css">
<script src="../app.js" defer></script>
</head>
<body class="case-page">

<nav class="topbar" aria-label="Site">
  <div class="container topbar-in">
    <a class="wordmark" href="../index.html">Samuel Seka</a>
    <div class="topnav"><a href="../index.html#work">Work</a><a href="../index.html#about">About</a><a href="https://github.com/Pcode27">GitHub</a><a href="mailto:samuelseka27@gmail.com">Contact</a></div>
  </div>
</nav>

<header class="page-head">
  <div class="container">
    <a class="back" href="../index.html">All work</a>
    <p class="eyebrow">{esc(p["kicker"])}</p>
    <h1>{esc(p["title"])}</h1>
    <p class="standfirst">{esc(p["standfirst"])}</p>
    <dl class="facts">{facts}</dl>
  </div>
</header>

<main class="container" id="main">
  <section class="glance" aria-label="At a glance">{glance}</section>
{body.rstrip()}
  <nav class="pager" aria-label="More case studies">{pager}</nav>
</main>

<div id="tip" class="tip" role="status" hidden></div>

<footer class="site-footer">
  <div class="container">
    <p><strong>A note on anonymisation.</strong> Most of this work was built for organisations under confidentiality, and its code is private. Organisation names, schemas, endpoints and business figures are removed, and code excerpts are rewritten with identifiers replaced. Charts marked illustrative run synthetic data through the same rules as the real system; every other number comes from the code, its committed output or its own documentation.</p>
    <p>Samuel Seka · <a href="mailto:samuelseka27@gmail.com">samuelseka27@gmail.com</a> · <a href="https://github.com/Pcode27">github.com/Pcode27</a></p>
  </div>
</footer>
</body>
</html>
"""


def card(p: dict) -> str:
    featured = p["section"].startswith("featured")
    stats = "".join(f"<div><b>{esc(b)}</b><span>{esc(s)}</span></div>" for b, s in p["stats"])
    pills = "".join(f"<li>{esc(x)}</li>" for x in p["pills"])
    cls = "card featured" if featured else "card"
    scls = " stats-3" if len(p["stats"]) == 3 else ""
    return f"""    <a class="{cls}" href="work/{p["slug"]}.html" data-project="{p["slug"]}">
      <div class="viz viz-mini" data-viz="{p["viz"]}" data-mini aria-hidden="true"></div>
      <div class="card-body">
        <p class="kicker">{esc(p["kicker"])}</p>
        <h3>{esc(p["card_title"])}</h3>
        <p class="hook">{esc(p["hook"])}</p>
        <div class="stats{scls}">{stats}</div>
        <ul class="pills">{pills}</ul>
        <span class="open">Read the case study</span>
      </div>
    </a>
"""


def cards_block() -> str:
    out = ["<!-- cards:start -->\n", '  <h2 class="section-title">Featured: most recent work</h2>\n']
    out += [card(p) for p in PROJECTS if p["section"].startswith("featured")]
    out.append('\n  <h2 class="section-title section-gap">Analytics and data engineering</h2>\n  <div class="grid">\n')
    out += [card(p) for p in PROJECTS if p["section"] == "bi"]
    out.append('  </div>\n\n  <h2 class="section-title section-gap">AI and machine learning</h2>\n  <div class="grid">\n')
    out += [card(p) for p in PROJECTS if p["section"] == "ai"]
    out.append("  </div>\n  <!-- cards:end -->")
    return "".join(out)


def render_all() -> dict[Path, str]:
    files = {}
    for i, p in enumerate(PROJECTS):
        body = (FRAGMENTS / f"{p['slug']}.html").read_text(encoding="utf-8")
        prev = PROJECTS[i - 1] if i > 0 else None
        nxt = PROJECTS[i + 1] if i + 1 < len(PROJECTS) else None
        files[OUT / f"{p['slug']}.html"] = shell(p, prev, nxt, body)
    idx = (ROOT / "index.html").read_text(encoding="utf-8")
    a, b = idx.index("<!-- cards:start -->"), idx.index("<!-- cards:end -->") + len("<!-- cards:end -->")
    files[ROOT / "index.html"] = idx[:a] + cards_block() + idx[b:]
    return files


def main() -> int:
    check = "--check" in sys.argv
    stale = []
    for path, text in render_all().items():
        current = path.read_text(encoding="utf-8") if path.exists() else None
        if current != text:
            stale.append(path.relative_to(ROOT).as_posix())
            if not check:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text, encoding="utf-8", newline="\n")
    if check and stale:
        print("build_pages: stale outputs (run python tools/build_pages.py): " + ", ".join(stale))
        return 1
    print(f"build_pages: {'up to date' if not stale else 'wrote ' + ', '.join(stale)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
