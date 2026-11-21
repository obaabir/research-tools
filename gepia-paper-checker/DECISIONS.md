# DECISIONS — Cancer Gene Discovery & Research Prioritization upgrade

Started 2026-11-21. Each phase appends a short report at the end of this file.

## P0 — Inspection of the existing app (what is there today)

| Area | State | Notes |
|---|---|---|
| GEPIA2 panel (content.js) | Works | Reads the **full** DE table from GEPIA2's own Download link (all pages, not 100 rows). Auto-select Log2FC/adjp/dot-gene rules. No row-count check against GEPIA2's total. |
| Literature engine (lib/engine, paper, classify, ncbi, journal) | Works, 37 offline tests | Paper labels DIRECT/SUPPORTING/MENTION/NOT_RELEVANT/UNDETERMINED → 4 cell classes. Exact-case symbol matching, ambiguous symbols (MET, SET, KIT…) need context. NCBI parser already reads MeSH, author keywords, publication types and **retraction flags**; retracted papers are excluded. Tier-1 "PubMed cross-check first" exists but is OFF by default (Scholar-only default chosen earlier). Pan-cancer mode (`PAN`) exists. |
| Rate limits / CAPTCHA | Works | Scholar 10–30 s random, stop on CAPTCHA (`sqblock`), never bypassed; NCBI 3/s (9 with key); journal 2–5 s/host + robots.txt. Raw responses cached; re-classify from cache = 0 requests. |
| Dashboard | Works | One global gene × cancer matrix, review mode, overrides, CSV. |
| Expression tab (new, lib/expr.js) | Works offline (56 tests); live batch of 20 genes OK (66 requests) | GEPIA2 web endpoints, runs history, gene sets, heatmap/bubble/gene/rank/compare/by-cancer/gap. UI not yet screenshot-reviewed. |

### What gives wrong or weak results
1. **History is overwritten.** `res:GENE|CODE` is replaced on re-check (only a manual override survives). The spec needs append-only evidence + change log.
2. **No per-cancer project.** Everything is one global queue/matrix; a 2nd GEPIA import mixes with the 1st (the "700+ genes but I selected 97" confusion).
3. **Scholar-only ⇒ many UNCLEAR, never High.** Without abstracts the gene is often "hidden" in the snippet. Expect 25–40 % UNCLEAR in Scholar-only mode (dry run: 6/20); verified mode lowered it (5/20) and raised confidence.
4. **No gene pre-filters** (biotype, clone IDs like RP11-…, expression floor) — the tool spends Scholar requests on genes where a literature search is meaningless.
5. **Export is CSV only**, not a multi-sheet workbook.

### Technical risks
- **Scholar at this scale.** 500–600 genes × several cancers × up to 3 queries at 10–30 s ≈ days, with CAPTCHAs. Only feasible with Tier-1 NCBI first + Scholar only for what NCBI can't settle.
- **GEPIA2 server is unstable** (timeouts, HTTP 500 seen on 2026-11-20 for the CHOL table). Handled with retries + "table unavailable" marking, never as a negative result.
- **chrome.storage** keeps everything in a few big keys; fine for thousands of rows, but history needs a real store.

## Data-source decisions

| Spec route | Decision | Why |
|---|---|---|
| A. User-imported GEPIA2 Download (CSV/TSV) | **Primary for gene lists.** Plus the one-click import that already reads the same Download data on the GEPIA2 page. Validate columns; user can type GEPIA2's total and the import refuses to call itself complete when counts differ. | Exactly GEPIA2's numbers; no hidden truncation. |
| B. GEPIA2 official API / Python package | **Not used.** A Chrome extension cannot run a Python package, and the package was not installed/tested here. Instead the app uses the **same public web endpoints the GEPIA2 page itself calls**, observed in the browser's network log and tested (differential_genes.php, barplot.php, call_gene_info.php). No endpoint was guessed. | Honest: route B is "untested", route "GEPIA2 page endpoints" is tested. |
| C. UCSC Xena TCGA+GTEx | **Not implemented now.** | Needed only for sample-level box/dot plots, consistency and survival. Those features are therefore marked "not available — summary statistics only". |
| Raw p-value | GEPIA2's table gives **adjusted p only**; the raw p column is stored as empty, labelled "not provided by GEPIA2". | No fabrication. |
| Literature Tier 1 | NCBI E-utilities (approved in this spec) **ON by default** for the new project workflow; Europe PMC optional (off). Scholar = Tier 2. | Cuts Scholar requests; abstracts give High confidence. Existing "Scholar only" option stays selectable. |

## Architecture decisions
- **Database:** IndexedDB inside the extension (`lib/store.js`), an append-only design: `projects`, `genes` (per project + params hash, versioned imports), `screens` (one row per screening event, never overwritten), `changes` (classification change log). SQLite is not available to an MV3 extension without a WASM build; IndexedDB is the browser's built-in transactional DB. A small in-memory backend with the same API runs the node tests.
- **Unique key:** `(cancer_code, gene_id || symbol, params_hash)`; params hash = dataset+method+|log2FC| cutoff+q cutoff+type. Re-import with same hash → new version of the import, rows de-duplicated.
- **PAN** is a search type (`searchType: 'pancancer'`), never a cancer code in projects.
- **Excel:** own small XLSX writer (`lib/xlsx.js`, stored ZIP + SpreadsheetML). No remote libraries (MV3 forbids remote code). Atomic: the whole file is built in memory, validated (row counts, duplicates), and only then downloaded.
- **Prioritization:** two axes kept separate. Biological score uses only what exists: within-cancer percentile of |log2FC| and of −log10(q), expression floor, normal-sample quality (TCGA+GTEx > GTEx-only > n<10). No raw-TPM ranking across cancers. Consistency/survival = "not available".
- **No automatic deletion** of projects/history; archive + manual delete with confirmation.

## Blocking questions
None at this point. Non-blocking defaults (editable later in Settings): expression floor 1 TPM (tumor or normal median), protein-coding prioritised, clone IDs flagged.

## Phase reports
(appended below)

### P1 report — data layer, import, pre-filters (2026-11-21)
1. `lib/genes.js`: GEPIA2 Download parser (TSV/CSV, flexible headers, per-line errors, duplicates, declared-total check refuses a 100-row partial file), params hash, flags (clone IDs, HGNC biotype, expression floor 1 TPM). Pseudogenes are NOT guessed from names (AKAP12/TP53 false hits) — HGNC file needed.
2. `lib/store.js`: IndexedDB / in-memory store; projects per cancer + params hash (no duplicates; PAN and unknown codes refused); versioned re-imports keep previous values; append-only screenings + change log; archive; delete keeps history unless purge.
3. HGNC parser now keeps locus_group / locus_type / Ensembl ID (for biotype).
4. Tests: `node tests/project-tests.js` → 29/29 pass (synthetic data). Older suites still pass (37 + 56).
5. Not yet wired into the UI (P3).

### P2 report — tiered literature screening (2026-11-21)
1. Existing engine kept (37 tests). New `lib/projrun.js`: Tier 1 NCBI (cross-check first, Gene↔PubMed links, abstracts/MeSH/keywords/retractions) then Tier 2 Scholar (≤3 queries, top 10) only when Tier 1 is not decisive.
2. Every result appended to the project store; resume skips genes already screened; CAPTCHA/pause saves nothing for the current gene.
3. User-initiated Scholar searches: any Scholar results page the user opens is already saved by `scholar.js` under the same cache key, so the engine reuses it (no extra request).
4. Europe PMC: not implemented (optional in the spec) — documented as a gap.
5. Tests S1–S9 pass (tier-1 skip, CAPTCHA stop, failed search → UNCLEAR, resume, PAN never searched, retraction excluded, evidence stored).

### P4 report — Excel (2026-11-21)
1. `lib/xlsx.js` writes real .xlsx (stored ZIP + SpreadsheetML), no external library; verified by opening the file in Microsoft Excel via COM (values, numbers, escaping OK).
2. `lib/exportbook.js`: README/Parameters, Research Candidates (MENTION + NO RELEVANT), Needs Review (UNCLEAR), Complete Audit History; flagged genes excluded unless the option is on (then marked).
3. Atomic: built and read back in memory; row-count or duplicate problem → error, nothing downloaded.
4. FOUND rows are never exported as candidates and never deleted.
5. Tests X1–X7 pass.

### P6 report — prioritization logic (2026-11-21)
1. `lib/priority.js`: novelty axis (class) and biological axis (within-cancer percentiles of |log2FC| and −log10 adj p, expression floor, normal-sample quality) kept separate; tier = editable matrix.
2. Not significant (adj p > 0.05) caps evidence at Low; raw TPM never compared across cancers.
3. Global ranking: one row per cancer × gene, no duplicates, multi-cancer flag, one-sentence reason.
4. Not scored (data not available): sample-level consistency, survival.
5. Tests R1–R7 pass (high expression but insignificant ranks last; different-scale cancers comparable).

### Expression route validation (live, 2026-11-20/21)
20 genes run live through GEPIA2 endpoints (66 requests). Concordance with GEPIA2's own per-gene profile chart (cancer label red = up, green = down, black = n.s.; vector SVG text, not image reading) for NPTX2, IGF2, ERBB2, CEACAM6, TOP2A:
**149/150 gene × cancer calls agree** at |log2FC| ≥ 1, q ≤ 0.01. The 1 difference (IGF2/UCS, q = 0.036) is coloured by GEPIA2's chart, so the chart uses a looser q cut-off than its 0.01 table default. Sample sizes (n tumor / n normal) match GEPIA2 for all 33 cancers. GEPIA2 returned **no DE table for CHOL, PCPG and SARC** (repeated server errors) and its chart leaves them uncoloured too → shown as "?" (no call), never as "not significant". HER2 → ERBB2 resolved; NOTAGENE1 reported as not found.

### P3 report — dashboards & history UI (2026-11-21)
1. New `projects.html/js/css` + `lib/runtime.js`: per-cancer dashboard (import, flags with one-click include, status filter, evidence drawer with history + manual decision), All-cancers overview, archive / delete-with-confirmation (history kept unless purge ticked), notice when > 12 active projects.
2. GEPIA2 panel: new "📁 Send full list to Projects" button sends the complete Download data (all pages) + the method/cutoffs.
3. Tested end-to-end in a browser harness (chrome.* shim, real GEPIA2 COAD/LIHC values, SYNTHETIC Scholar answers): import refused at a wrong total, accepted at 150; screening 140 included genes with pause/resume; LIHC second project.
4. Fixed during review: overview badge headers too wide; progress counted skipped flagged genes (showed 93 % when done); ranking rows were written into the tier-matrix table.
5. Only one page drives Scholar at a time (shared lock with the Research dashboard).

### P5 report — gene quick search (2026-11-21)
1. Gene card from GEPIA2 gene lookup (description, aliases, Ensembl) + HGNC biotype + links (GeneCards, NCBI, Ensembl, HPA, cBioPortal, GEPIA2); no GEPIA2 graphics copied — own SVG chart.
2. Tumor vs normal across cancers with log2FC, adj p, n tumor/normal, normal source; cancers without a downloaded GEPIA2 table show "?" (bug found in review: they were shown as n.s. — fixed).
3. Box / dot plots NOT implemented: they need sample-level data (UCSC Xena), not available from GEPIA2 endpoints. Stated in the UI.
4. Network failure → plain message "network problem, not missing data".
5. Literature status of the gene in every project is listed and opens the evidence drawer.

### P7 — QA and final report (2026-11-21)
**Tests (all offline, synthetic or cached fixtures):** run-tests 37/37, expr-tests 56/56, project-tests 53/53. Spec test map: 1→#4 · 2→#2,#6 · 3→#3 · 4→#10b · 5→#7–7e, C1 · 6→I1,I2,P5 · 7→P9,R3 · 8→S2,S4,S5,B1,11c · 9→S3,10,B8 · 10→X1–X7 (+ file opened in Microsoft Excel) · 11→R1 · 12→R2 · 13→D1–D3 + browser harness · 14→H1 · 15→H2 · 16→R3 · 17→R4,P8 · 18→9,S8 · 19→F1–F8 · 20→S7,E2 · 21→P1,S6.
**Live checks:** GEPIA2 expression route 149/150 concordant (see above). Literature screening was NOT run live against Google Scholar or NCBI in this phase (harness used synthetic Scholar answers; NCBI parsing is covered by fixtures and the earlier 20-combo dry run).
**What improved:** per-cancer projects with versioned imports and row-count checks; flags instead of wasted searches; Tier-1 NCBI first; append-only evidence + change log; multi-sheet Excel; two-axis prioritization and global ranking; gene quick search; report.
**Still incomplete / limits:** Europe PMC not implemented; GEPIA2 Python API not used (cannot run in an extension); no sample-level stats, box plots or survival (needs UCSC Xena); GEPIA2 gives no raw p and no tables for CHOL/PCPG/SARC; pseudogene biotype needs the HGNC file; the Research dashboard (old global matrix) still exists separately and is not merged into projects.
**Known risks:** Google Scholar CAPTCHAs at large scale (the tool stops, never bypasses); GEPIA2 server instability; classification is automatic and not 100 % accurate.
**Expected UNCLEAR share:** Scholar-only ≈ 25–40 %; with Tier 1 NCBI on, lower (dry run: 6/20 → 5/20) — still expect a review queue.
