// Offline tests for projects / import / flags / history (SYNTHETIC TEST DATA — not real GEPIA2 values).
// Run:  node tests/project-tests.js
const G = require('../lib/genes.js');
const ST = require('../lib/store.js');
const PR = require('../lib/projrun.js');
const RULES = require('../lib/rules.js');
const EN = require('../lib/engine.js');
const F = require('./fixtures.js');
const NC = require('../lib/ncbi.js');
const XL = require('../lib/xlsx.js');
const EX = require('../lib/exportbook.js');
const PRI = require('../lib/priority.js');
const PA = require('../lib/paper.js');

const rows = [];
const check = (id, name, expected, got, ok) => rows.push({ id, name, expected: String(expected), got: String(got), ok: !!ok });
const HEAD = 'Gene Symbol\tGene ID\tMedian (Tumor)\tMedian (Normal)\tLog2(Fold Change)\tadjp';
const line = (s, id, tm, nm, fc, q) => [s, id, tm, nm, fc, q].join('\t');
// synthetic COAD-like table with 150 genes (> 100, i.e. more than one GEPIA2 page)
const big = [HEAD]; for (let i = 0; i < 150; i++) big.push(line('TESTG' + i, 'ENSG9000000' + String(i).padStart(4, '0') + '.1', (10 + i).toFixed(3), '2.000', (1 + i / 100).toFixed(3), '1e-5'));
const BIG = big.join('\n');

let tick = 1_800_000_000_000;
const store = ST.createStore(ST.memoryBackend(), { now: () => (tick += 1000) });
const R = (cls, papers) => ({ cls, confidence: 'Medium', papers: papers || [], queries: [{ q: 'q', status: 'ok', count: 1 }] });

(async () => {
  // ---- import (spec test 6) ----
  const p1 = G.parseDETable(BIG, { declaredTotal: 150 });
  check('I1', 'import 150 rows (> 1 GEPIA2 page), count matches declared total', '150 rows, 0 errors', `${p1.rows.length} rows, ${p1.errors.length} errors`, p1.rows.length === 150 && !p1.errors.length);
  const p2 = G.parseDETable(BIG.split('\n').slice(0, 101).join('\n'), { declaredTotal: 150 });
  check('I2', 'only the first 100 rows downloaded -> refused', 'row count mismatch error', p2.errors[0] || 'none', /Row count mismatch: GEPIA2 shows 150 .* 100 data rows/.test(p2.errors[0] || ''));
  const p3 = G.parseDETable('Gene Symbol,Gene ID,Median (Tumor),Median (Normal),Log2(Fold Change),adjp\n"NPTX2",ENSG00000106236.3,1.470,5.640,-1.427,5.32e-4\nNPTX2,ENSG00000106236.3,1,1,1,0.1\n');
  check('I3', 'CSV parsed; duplicate row detected, not double-counted', '1 row, 1 duplicate', `${p3.rows.length} row, ${p3.duplicates.length} duplicate`, p3.rows.length === 1 && p3.duplicates.length === 1 && p3.rows[0].fc === -1.427);
  const p4 = G.parseDETable('Symbol\tSomething\nA\t1\n');
  check('I4', 'wrong file -> clear missing-column error', 'Missing column(s)', p4.errors[0], /Missing column/.test(p4.errors[0]));
  const p5 = G.parseDETable(HEAD + '\n' + line('BAD', 'E1', 'abc', '1', '2', '0.01') + '\n' + line('BADQ', 'E2', '1', '1', '2', '7'));
  check('I5', 'non-numeric value and q outside 0–1 are reported per line', '2 errors', p5.errors.length, p5.errors.length === 2);
  check('I6', 'raw p missing -> warning (GEPIA2 gives adjp only)', 'warning', p1.warnings[0], /raw p/i.test(p1.warnings[0] || ''));

  // ---- projects (spec tests 13, 21) ----
  let err = null; try { await store.createProject({ cancer: 'PAN' }); } catch (e) { err = e.message; }
  check('P1', '"PAN" is not accepted as a cancer', 'error', err, /search type/.test(err || ''));
  err = null; try { await store.createProject({ cancer: 'COLON' }); } catch (e) { err = e.message; }
  check('P2', 'invalid cancer name', 'error', err, /Unknown cancer code/.test(err || ''));
  const { project: coad } = await store.createProject({ cancer: 'coad' });
  const { project: lihc } = await store.createProject({ cancer: 'LIHC' });
  const again = await store.createProject({ cancer: 'COAD' });
  check('P3', 'same cancer + same parameters -> no duplicate project', 'existed, same id', `${again.existed}, ${again.project.id === coad.id}`, again.existed && again.project.id === coad.id);
  const other = await store.createProject({ cancer: 'COAD', params: { method: 'LIMMA' } });
  check('P4', 'different parameters (LIMMA) -> separate project', 'new project', other.existed, !other.existed && other.project.paramsHash !== coad.paramsHash);

  const imp = await store.importGenes(coad.id, p1, { declaredTotal: 150 });
  check('P5', 'import into COAD project', 'v1, 150 added, complete', `v${imp.version}, ${imp.added} added, complete ${imp.complete}`, imp.version === 1 && imp.added === 150 && imp.complete === true);
  err = null; try { await store.importGenes(coad.id, p2); } catch (e) { err = e.message; }
  check('P6', 'import with errors is refused (nothing written)', 'refused', err, /Import refused/.test(err || '') && (await store.listGenes(coad.id)).length === 150);

  // re-import: one value changed -> new version, old value kept
  const changed = BIG.replace('TESTG5\tENSG90000000005.1\t15.000\t2.000\t1.050', 'TESTG5\tENSG90000000005.1\t15.000\t2.000\t1.500');
  const imp2 = await store.importGenes(coad.id, G.parseDETable(changed));
  const g5 = await store.getGene(coad.id, 'ENSG90000000005');
  check('P7', 're-import = new version; changed gene keeps its previous values', 'v2: 1 updated, 149 unchanged; prev fc 1.05', `v${imp2.version}: ${imp2.updated} updated, ${imp2.unchanged} unchanged; prev fc ${g5.prev[0] && g5.prev[0].fc}`,
    imp2.version === 2 && imp2.updated === 1 && imp2.unchanged === 149 && g5.fc === 1.5 && g5.prev[0].fc === 1.05);
  check('P8', 'no duplicate genes after re-import', '150', (await store.listGenes(coad.id)).length, (await store.listGenes(coad.id)).length === 150);

  // same gene in two cancers (spec test 7)
  await store.importGenes(lihc.id, G.parseDETable(HEAD + '\n' + line('TESTG5', 'ENSG90000000005.1', '3', '30', '-3.2', '1e-9')));
  const a = await store.getGene(coad.id, 'ENSG90000000005'), b = await store.getGene(lihc.id, 'ENSG90000000005');
  check('P9', 'same gene in COAD and LIHC = two independent rows', 'COAD fc 1.5 / LIHC fc -3.2', `COAD ${a.fc} / LIHC ${b.fc}`, a.fc === 1.5 && b.fc === -3.2 && a.cancer === 'COAD' && b.cancer === 'LIHC');

  // ---- flags (spec test 19) ----
  const hg = { map: { EIF5AP4: { lg: 'pseudogene', lt: 'pseudogene' }, LINC00473: { lg: 'non-coding RNA', lt: 'RNA, long non-coding' }, NPTX2: { lg: 'protein-coding gene', lt: 'gene with protein product' } } };
  const f1 = G.flagGene({ symbol: 'RP11-40C6.2', tm: 5, nm: 1 }, null);
  const f2 = G.flagGene({ symbol: 'EIF5AP4', tm: 5, nm: 1 }, hg.map.EIF5AP4);
  const f3 = G.flagGene({ symbol: 'NPTX2', tm: 0.2, nm: 0.4 }, hg.map.NPTX2);
  const f4 = G.flagGene({ symbol: 'NPTX2', tm: 1.47, nm: 5.64 }, hg.map.NPTX2);
  const f5 = G.flagGene({ symbol: 'AC012345.1', tm: 9, nm: 1 }, null);
  const f6 = G.flagGene({ symbol: 'AKAP12', tm: 9, nm: 1 }, null);
  check('F1', 'clone ID RP11-40C6.2 flagged', 'clone', f1.flags.map(f => f.code), f1.flags.some(f => f.code === 'clone'));
  check('F2', 'pseudogene (HGNC) flagged', 'biotype pseudogene', `${f2.flags.map(f => f.code)} ${f2.biotype}`, f2.flags.some(f => f.code === 'biotype') && f2.biotype === 'pseudogene');
  check('F3', 'low expression (both medians < 1 TPM) flagged', 'lowexpr', f3.flags.map(f => f.code), f3.flags.some(f => f.code === 'lowexpr'));
  check('F4', 'protein-coding, expressed gene not flagged', 'no flags', f4.flags.length, !f4.flags.length && f4.biotype === 'protein-coding');
  check('F5', 'AC012345.1 style clone ID flagged', 'clone', f5.flags.map(f => f.code), f5.flags.some(f => f.code === 'clone'));
  check('F6', 'AKAP12 NOT guessed as pseudogene without HGNC', 'no flags', f6.flags.length, !f6.flags.length);
  const { project: brca } = await store.createProject({ cancer: 'BRCA' });
  await store.importGenes(brca.id, G.parseDETable(HEAD + '\n' + line('RP11-40C6.2', 'ENSG1.1', '5', '1', '2.3', '1e-4') + '\n' + line('NPTX2', 'ENSG00000106236.3', '9', '1', '3', '1e-6')), { hgnc: hg });
  const bg = await store.listGenes(brca.id);
  check('F7', 'flagged gene stays in the project (excluded by default, one click to include)', '2 genes; RP11 include=false', `${bg.length} genes; RP11 include=${bg[0].include}`, bg.length === 2 && bg[0].include === false && bg[1].include === true);
  await store.setInclude(brca.id, bg[0].key, true);
  check('F8', 'include flagged gene with one click', 'include=true', (await store.getGene(brca.id, bg[0].key)).include, (await store.getGene(brca.id, bg[0].key)).include === true);

  // ---- history (spec tests 14, 15) ----
  const K = 'ENSG90000000001';
  await store.recordScreen(coad.id, K, R('NO_RELEVANT', []));
  const r2 = await store.recordScreen(coad.id, K, R('RESEARCH_FOUND', [{ title: 'TESTG1 promotes colon cancer', year: 2027, label: 'DIRECT', pmid: '999' }]));
  const hist = await store.screensOf(coad.id, K), ch = await store.changesOf(coad.id);
  check('H1', 're-analysis appends; old evidence kept', '2 screenings stored', hist.length, hist.length === 2 && hist[0].cls === 'NO_RELEVANT' && hist[1].cls === 'RESEARCH_FOUND');
  check('H2', 'new paper detected and class change logged', 'changed, 1 new paper, change NO_RELEVANT→RESEARCH_FOUND', `changed ${r2.changed}, ${r2.newPapers} new, ${ch.map(c => c.from + '→' + c.to).join('; ')}`,
    r2.changed && r2.newPapers === 1 && ch.some(c => c.from === 'NO_RELEVANT' && c.to === 'RESEARCH_FOUND'));
  await store.setOverride(coad.id, K, 'MENTION_ONLY', 'only in a hub-gene list');
  const g1 = await store.getGene(coad.id, K);
  check('H3', 'manual decision logged, automatic result kept', 'effective MENTION_ONLY, latest RESEARCH_FOUND', `${store.effective(g1)}, ${g1.latest.cls}`, store.effective(g1) === 'MENTION_ONLY' && g1.latest.cls === 'RESEARCH_FOUND');

  // ---- dashboards: overview, archive, delete (spec test 13) ----
  const ov = await store.overview();
  const oc = ov.find(o => o.id === coad.id);
  check('D1', 'overview counts per cancer', 'COAD 150 genes, 1 screened, incomplete', `${oc.cancer} ${oc.genes} genes, ${oc.screened} screened, ${oc.status}`, oc.genes === 150 && oc.screened === 1 && oc.status === 'incomplete');
  await store.archiveProject(lihc.id);
  check('D2', 'archived project hidden from the default list, kept in DB', 'not listed; still in overview', `${(await store.listProjects()).some(p => p.id === lihc.id)}; ${(await store.overview()).some(o => o.id === lihc.id)}`,
    !(await store.listProjects()).some(p => p.id === lihc.id) && (await store.overview()).some(o => o.id === lihc.id));
  await store.deleteProject(coad.id);
  check('D3', 'deleting a dashboard keeps its history unless purge is chosen', 'genes gone, 2 screenings + changes kept', `${(await store.listGenes(coad.id)).length} genes, ${(await store.screensOf(coad.id, K)).length} screenings, ${(await store.changesOf(coad.id)).length} changes`,
    (await store.listGenes(coad.id)).length === 0 && (await store.screensOf(coad.id, K)).length === 2 && (await store.changesOf(coad.id)).length >= 2);

  // ---- P2: tiered screening runner (spec tests 8, 9, 20) ----
  const tr = PR.tieredRules(RULES);
  check('S1', 'tiered rules: NCBI first, Scholar ≤3 queries, top 10', 'verify on, crossCheckFirst, ≤3, 10', `${tr.verify.enabled}, ${tr.verify.crossCheckFirst}, ${tr.maxQueriesPerCombo}, ${tr.topN}`,
    tr.verify.enabled && tr.verify.crossCheckFirst && tr.maxQueriesPerCombo <= 3 && tr.topN === 10 && RULES.verify.enabled === false);
  const { project: stad } = await store.createProject({ cancer: 'STAD' });
  await store.importGenes(stad.id, G.parseDETable(HEAD + '\n' + ['GA', 'GB', 'GC', 'GD'].map((g, i) => line(g, 'ENSGS' + i + '.1', '9', '1', '3', '1e-6')).join('\n')));
  let calls = [], blockAt = 'GC', stopNow = false;
  const fakeCombo = async (sym, code) => {
    calls.push(sym + '|' + code);
    if (sym === blockAt) return { blocked: true, q: '"' + sym + '"' };
    if (sym === 'GB') return { result: { cls: 'UNCLEAR', confidence: 'Low', reason: 'search incomplete: Scholar error', queries: [{ q: '"GB"', status: 'error', count: 0 }], papers: [] } };
    return { result: { cls: 'NO_RELEVANT', confidence: 'Medium', queries: [{ q: '"' + sym + '"', status: 'ok', count: 0 }], papers: [] } };
  };
  let out = await PR.runProject({ pid: stad.id }, { store, processCombo: fakeCombo, shouldStop: () => stopNow });
  check('S2', 'CAPTCHA at gene 3 -> stops, nothing saved for that gene', 'blocked at GC, 2 done', `${out.state} at ${out.at}, ${out.done} done`, out.state === 'blocked' && out.at === 'GC' && out.done === 2 && !(await store.getGene(stad.id, 'ENSGS2')).latest);
  const gb = await store.getGene(stad.id, 'ENSGS1');
  check('S3', 'failed search stored as UNCLEAR, never as no research', 'UNCLEAR', gb.latest.cls, gb.latest.cls === 'UNCLEAR');
  blockAt = null; calls = [];
  out = await PR.runProject({ pid: stad.id }, { store, processCombo: fakeCombo, shouldStop: () => false });
  check('S4', 'resume continues where it stopped (no repeat requests)', 'GC, GD only', calls.join(', '), out.state === 'done' && calls.join() === 'GC|STAD,GD|STAD');
  calls = []; let n = 0;
  out = await PR.runProject({ pid: stad.id, recheck: true, startedAt: new Date(tick + 1).toISOString() }, { store, processCombo: async (s, c) => { if (++n > 1) stopNow = true; return fakeCombo(s, c); }, shouldStop: () => stopNow });
  check('S5', 'pause during re-analysis keeps finished genes, resumes the rest', 'paused after 2', `${out.state}, done ${out.done}`, out.state === 'paused' && out.done === 2);
  check('S6', 'project screening never searches "PAN"', 'cancer code STAD only', [...new Set(calls.map(c => c.split('|')[1]))].join(), calls.every(c => c.endsWith('|STAD')));

  // tier-1 strong evidence skips Scholar, with the real engine (spec test 20) + retracted excluded (spec test 18)
  const pubmed = Object.fromEntries(NC.parsePubmedXml(F.xml).map(p => [p.pmid, p]));
  const sc = []; let nc = 0;
  const eng = EN.createEngine({ rules: tr, geneInfo: async () => null, hgncSet: () => null, cacheGet: async () => null, cacheSet: async () => {},
    scholar: async q => { sc.push(q); return { status: 'ok', count: 0, items: [] }; }, sleep: async () => {}, now: () => Date.now(), random: () => 0.5,
    shouldStop: () => false, log: () => {},
    ncbi: { esearch: async () => { nc++; return { status: 'ok', count: 2, ids: ['1001', '1007'] }; }, efetch: async ids => ({ status: 'ok', papers: ids.map(i => pubmed[i]) }),
            geneLinks: async () => ({ status: 'ok', pmids: [] }), resolve: async () => ({ status: 'ok', map: [] }) } });
  const r20 = await eng.processCombo('IGF2', 'ACC');
  check('S7', 'tier 1: verified DIRECT from PubMed -> FOUND High, 0 Scholar requests', 'FOUND High, scholar 0', `${r20.result.cls} ${r20.result.confidence}, scholar ${sc.length}, ncbi ${nc}`,
    r20.result.cls === 'RESEARCH_FOUND' && r20.result.confidence === 'High' && sc.length === 0 && nc === 1);
  const retr = r20.result.papers.find(p => p.excluded === 'retracted');
  check('S8', 'retracted paper shown but excluded', 'excluded=retracted', retr ? retr.excluded : 'none', !!retr);
  const { project: thca } = await store.createProject({ cancer: 'THCA' });
  await store.importGenes(thca.id, G.parseDETable(HEAD + '\n' + line('IGF2', 'ENSG00000167244.17', '9', '1', '3', '1e-6')));
  await PR.runProject({ pid: thca.id }, { store, processCombo: eng.processCombo, shouldStop: () => false });
  const hs = await store.screensOf(thca.id, 'ENSG00000167244');
  check('S9', 'screening stored with papers + queries (evidence kept)', '1 screening, papers + queries', `${hs.length} screening, ${hs[0] && hs[0].papers.length} papers, ${hs[0] && hs[0].queries.length} queries`, hs.length === 1 && hs[0].papers.length > 0 && hs[0].queries.length > 0);

  // ---- P4: Excel export (spec test 10) ----
  const { project: luad } = await store.createProject({ cancer: 'LUAD' });
  await store.importGenes(luad.id, G.parseDETable(HEAD + '\n' + [['L1', 'NO_RELEVANT'], ['L2', 'MENTION_ONLY'], ['L3', 'RESEARCH_FOUND'], ['L4', 'UNCLEAR'], ['RP11-1A1.1', 'NO_RELEVANT']]
    .map(([g], i) => line(g, 'ENSGL' + i + '.1', '9', '1', '2', '1e-6')).join('\n')));
  const lg = await store.listGenes(luad.id);
  const want = { L1: 'NO_RELEVANT', L2: 'MENTION_ONLY', L3: 'RESEARCH_FOUND', L4: 'UNCLEAR', 'RP11-1A1.1': 'NO_RELEVANT' };
  for (const g of lg) await store.recordScreen(luad.id, g.key, R(want[g.symbol], [{ title: g.symbol + ' paper, with "quotes" & <tags>', year: 2025, url: 'https://x.org/' + g.symbol }]));
  const pack = async pid => { const p = await store.getProject(pid), genes = await store.listGenes(pid), screens = {}; for (const g of genes) screens[g.key] = await store.screensOf(pid, g.key); return { project: p, genes, screens, changes: await store.changesOf(pid) }; };
  let saved = null;
  const ex = EX.exportWorkbook([await pack(luad.id)], {}, { exportedAt: '2026-11-21T00:00:00Z', rulesVersion: 5 }, b => { saved = b; });
  const back = XL.readXlsxRows(saved);
  const candSyms = back['Research Candidates'].slice(1).map(r => r[2]).sort().join();
  check('X1', 'workbook has 4 sheets; candidates = MENTION + NO RELEVANT, FOUND excluded, flagged excluded', 'L1,L2', `${Object.keys(back).length} sheets; ${candSyms}`, Object.keys(back).length === 4 && candSyms === 'L1,L2');
  check('X2', 'Needs Review = UNCLEAR', 'L4', back['Needs Review'].slice(1).map(r => r[2]).join(), back['Needs Review'].slice(1).map(r => r[2]).join() === 'L4');
  check('X3', 'audit history has every screening + change', '≥ 5 screenings', back['Complete Audit History'].length - 1, back['Complete Audit History'].length - 1 >= 10);
  check('X4', 'values survive (numbers, escaped text)', 'log2FC 2, title with quotes', `${back['Research Candidates'][1][6]}; ${back['Research Candidates'][1][12].slice(0, 30)}`, back['Research Candidates'][1][6] === 2 && /"quotes" & <tags>/.test(back['Research Candidates'][1][12]));
  const withFlag = EX.buildSheets([await pack(luad.id)], { includeFlagged: true });
  check('X5', 'option: include flagged genes (marked in a column)', '3 candidates incl. RP11 with flag text', `${withFlag.counts.candidates}`, withFlag.counts.candidates === 3 && withFlag.sheets[1].rows.some(r => r[2] === 'RP11-1A1.1' && /Clone-based/.test(r[16])));
  const dupData = await pack(luad.id); dupData.genes.push(dupData.genes[0]);
  saved = null; let xerr = null; try { EX.exportWorkbook([dupData], {}, {}, b => { saved = b; }); } catch (e) { xerr = e.message; }
  check('X6', 'duplicate rows -> export stopped, no file written (atomic)', 'error, nothing downloaded', `${xerr ? 'error' : 'no error'}, ${saved ? 'file' : 'nothing'}`, !!xerr && !saved);
  check('X7', 'FOUND record still in the database after export', 'L3 latest RESEARCH_FOUND', (lg.find(g => g.symbol === 'L3') && (await store.getGene(luad.id, lg.find(g => g.symbol === 'L3').key)).latest.cls), (await store.getGene(luad.id, lg.find(g => g.symbol === 'L3').key)).latest.cls === 'RESEARCH_FOUND');

  // ---- P6: prioritization (spec tests 11, 12, 16, 17) ----
  const mkG = (sym, fc, q, tm, nm, cls) => ({ key: sym, symbol: sym, fc, q, tm, nm, cls, include: true });
  const cA = { cancer: 'COAD', genes: [mkG('BIGEXPR', 0.4, 0.4, 800, 600, 'NO_RELEVANT'), mkG('A1', 1.2, 1e-3, 5, 2, 'NO_RELEVANT'), mkG('A2', 1.5, 1e-6, 5, 2, 'NO_RELEVANT'), mkG('A3', 2.0, 1e-12, 8, 2, 'NO_RELEVANT')] };
  const cB = { cancer: 'LIHC', genes: [mkG('B1', 5, 1e-3, 50, 2, 'NO_RELEVANT'), mkG('B2', 7, 1e-6, 50, 2, 'MENTION_ONLY'), mkG('B3', 10, 1e-12, 90, 2, 'NO_RELEVANT'), mkG('A3', 9, 1e-11, 40, 2, 'NO_RELEVANT')] };
  const rk = PRI.globalRanking([cA, cB]);
  const big2 = rk.find(r => r.symbol === 'BIGEXPR');
  check('R1', 'highly expressed but not significant -> Low evidence, bottom tier', 'Low, tier 4', `${big2.bio.level}, tier ${big2.tier}`, big2.bio.level === 'Low' && big2.tier === 4 && big2.rank === rk.length);
  const a3c = rk.find(r => r.symbol === 'A3' && r.cancer === 'COAD'), b3 = rk.find(r => r.symbol === 'B3');
  check('R2', 'cross-cancer: top gene of a small-scale cancer equals top of a large-scale cancer (percentiles, not raw values)', 'A3/COAD score = B3/LIHC score', `${a3c.bio.score} vs ${b3.bio.score}`, a3c.bio.score === b3.bio.score && a3c.tier === 1);
  check('R3', 'same gene in two cancers kept as two rows, flagged multi-cancer', 'A3 ×2, multiCancer', rk.filter(r => r.symbol === 'A3').map(r => r.cancer + (r.multiCancer ? '*' : '')).join(','), rk.filter(r => r.symbol === 'A3').length === 2 && rk.filter(r => r.symbol === 'A3').every(r => r.multiCancer));
  const rk2 = PRI.globalRanking([cA, cB, { cancer: 'COAD', genes: cA.genes }]);
  check('R4', 'no duplicate candidates', `${rk.length} rows`, rk2.length, rk2.length === rk.length);
  const b2 = rk.find(r => r.symbol === 'B2');
  check('R5', 'tier = matrix(novelty × evidence); one-sentence reason', 'B2: Under-studied × Medium -> tier 3, reason names it', `${b2.novelty} × ${b2.bio.level} -> tier ${b2.tier}: ${b2.why.slice(0, 50)}…`,
    b2.novelty === 'Under-studied' && b2.bio.level === 'Medium' && b2.tier === 3 && /only mentioned/.test(b2.why) && PRI.tierOf('Under-studied', 'High') === 2);
  const gtex = PRI.bioScores([mkG('X', 3, 1e-9, 5, 1)], 'ACC')[0], both = PRI.bioScores([mkG('X', 3, 1e-9, 5, 1)], 'COAD')[0];
  check('R6', 'GTEx-only normals (ACC) down-weighted vs TCGA+GTEx (COAD)', 'ACC < COAD', `${gtex.score} < ${both.score}`, gtex.score < both.score);
  const studied = PRI.globalRanking([{ cancer: 'BRCA', genes: [mkG('S1', 3, 1e-9, 5, 1, 'RESEARCH_FOUND')] }]);
  check('R7', 'RESEARCH FOUND not a candidate unless asked', '0 rows', studied.length, studied.length === 0 && PRI.globalRanking([{ cancer: 'BRCA', genes: [mkG('S1', 3, 1e-9, 5, 1, 'RESEARCH_FOUND')] }], {}, { includeStudied: true })[0].tier === 5);

  // spec test 5b: cancer abbreviation that is also an ordinary term ("ACC" = acetyl-CoA carboxylase)
  const acc = PA.classifyCell('NPTX2', 'ACC', null, [{ via: 'scholar', it: { t: 'NPTX2 knockdown reduces ACC phosphorylation in hepatocytes', s: 'NPTX2 regulates ACC and lipid synthesis in liver cells.', y: '2024', url: 'https://example.org/t' }, fetch: [] }],
    [{ q: 'q', kind: 'scholar', status: 'ok', count: 1 }], RULES);
  check('C1', 'cancer abbreviation used as another word ("ACC" enzyme) is not the cancer', 'not RESEARCH_FOUND', `${acc.cls} · ${acc.papers.map(p => p.label).join(',')}`, acc.cls !== 'RESEARCH_FOUND');

  const pass = rows.filter(r => r.ok).length;
  console.log(rows.map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(4)} ${r.name}\n        expected: ${r.expected}\n        got:      ${r.got}`).join('\n'));
  console.log(`\n${pass}/${rows.length} passed`);
  process.exit(pass === rows.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
