// Offline tests for the Expression Impact module — fixtures only, no request to GEPIA2.   Run:  node tests/expr-tests.js
const X = require('../lib/expr.js');

const rows = [];
const check = (id, name, expected, got, ok) => rows.push({ id, name, expected: String(expected), got: String(got), ok: !!ok });

// ---------- fixtures shaped exactly like the GEPIA2 responses seen on 2026-11-20 ----------
const deRow = (s, tm, nm, fc, q) => `<tr><td><a href='#general' onclick=\\" jump('${s}')\\">${s}<\\/a><\\/td> <td>ENSG0000000.1<\\/td> <td>${tm}<\\/td> <td>${nm}<\\/td> <td>${fc}<\\/td> <td>${q}<\\/td> <\\/tr>`;
const deJson = list => JSON.parse(`{"output":"<table id=\\"table_id_example\\"><tbody>${list.map(r => deRow(...r)).join('')}<\\/tbody><\\/table>"}`);
const deText = list => JSON.stringify(deJson(list));
const BASE_DE = [['A1CF', '5.000', '0.610', '1.898', '2.94e-12'], ['NPTX2', '1.470', '5.640', '-1.427', '5.32e-4'],
                 ['GENEUP', '40.000', '2.000', '3.700', '1e-20'], ['WEAKQ', '9.000', '3.000', '1.322', '0.2']];
const barText = (t, n) => `var gene='X';var t=${JSON.stringify(t)}\nvar n=${JSON.stringify(n)}\nvar types=${JSON.stringify(X.COMPARABLE)};\n gene=gene.toUpperCase();`;
const zeros = X.COMPARABLE.map(() => 0);
const ones = X.COMPARABLE.map(() => 1.5);

// 1 parsers
const de = X.parseDE(deText(BASE_DE));
check('P1', 'parse GEPIA2 differential_genes JSON', '4 rows, NPTX2 = [1.47, 5.64, -1.427, 5.32e-4]', `${de.count} rows, NPTX2 = ${JSON.stringify(de.rows.NPTX2)}`,
  de.count === 4 && de.rows.NPTX2.join() === [1.47, 5.64, -1.427, 0.000532].join());
const tsv = X.parseDETsv('Gene Symbol\tGene ID\tMedian (Tumor)\tMedian (Normal)\tLog2(Fold Change)\tadjp\nA1CF\tENSG1\t5.000\t0.610\t1.898\t2.94e-12\n');
check('P2', 'parse GEPIA2 Download TSV', 'A1CF fc 1.898', tsv.rows.A1CF && tsv.rows.A1CF[2], tsv.rows.A1CF && tsv.rows.A1CF[2] === 1.898);
const bar = X.parseBar(barText(ones, zeros));
check('P3', 'parse barplot medians (31 cancers)', '31 cancers, COAD [1.5,0]', `${Object.keys(bar.medians).length}, COAD ${JSON.stringify(bar.medians.COAD)}`,
  Object.keys(bar.medians).length === 31 && bar.medians.COAD.join() === '1.5,0');
check('P4', 'barplot of an unknown gene = all zeros', 'allZero true', X.parseBar(barText(zeros, zeros)).allZero, X.parseBar(barText(zeros, zeros)).allZero === true);
check('P5', 'call_gene_info unknown symbol', 'symbol ""', JSON.stringify(X.parseInfo('{"description":"-","alias":"-","symbol":"","ensembl":""}').symbol),
  X.parseInfo('{"description":"-","alias":"-","symbol":"","ensembl":""}').symbol === '');
check('P6', 'log2FC formula matches GEPIA2 (NPTX2 COAD)', '-1.427', X.log2fc(1.47, 5.64).toFixed(3), X.log2fc(1.47, 5.64).toFixed(3) === '-1.427');

// 2 direction / thresholds
const th = X.DEFAULTS;
check('T1', 'up: fc 3.7, q 1e-20', 'U', X.status([40, 2, 3.7, 1e-20, 'de'], 'COAD', th), X.status([40, 2, 3.7, 1e-20, 'de'], 'COAD', th) === 'U');
check('T2', 'down: fc -1.427, q 5e-4', 'D', X.status([1.47, 5.64, -1.427, 5.32e-4, 'de'], 'COAD', th), X.status([1.47, 5.64, -1.427, 5.32e-4, 'de'], 'COAD', th) === 'D');
check('T3', 'q above cutoff -> not significant', 'N', X.status([9, 3, 1.32, 0.2, 'de'], 'COAD', th), X.status([9, 3, 1.32, 0.2, 'de'], 'COAD', th) === 'N');
check('T4', 'not in GEPIA2 table (|FC|<1, no q) -> not significant', 'N', X.status([1.5, 1.2, 0.2, null, 'bar'], 'COAD', th), X.status([1.5, 1.2, 0.2, null, 'bar'], 'COAD', th) === 'N');
check('T5', 'stricter |FC| 2 turns fc 1.427 into ns', 'N', X.status([1.47, 5.64, -1.427, 5.32e-4, 'de'], 'COAD', { ...th, fc: 2 }), X.status([1.47, 5.64, -1.427, 5.32e-4, 'de'], 'COAD', { ...th, fc: 2 }) === 'N');
check('T6', 'q exactly at cutoff counts', 'U', X.status([4, 1, 1.32, 0.01, 'de'], 'COAD', th), X.status([4, 1, 1.32, 0.01, 'de'], 'COAD', th) === 'U');
check('T7', 'cancer without normals (MESO, UVM)', 'X, X', X.status([1, 1, 0, null, 'bar'], 'MESO', th) + ', ' + X.status(null, 'UVM', th), X.status([1, 1, 0, null], 'MESO', th) === 'X' && X.status(null, 'UVM', th) === 'X');
check('T8', 'no data at all', '?', X.status(null, 'COAD', th), X.status(null, 'COAD', th) === '?');
check('T9', '31 comparable cancers (MESO, UVM excluded)', '31', X.COMPARABLE.length, X.COMPARABLE.length === 31 && !X.COMPARABLE.includes('MESO') && !X.COMPARABLE.includes('UVM'));
const notes = X.cellNotes([4, 1, 1.32, null, 'bar'], 'COAD');
check('T10', 'medians say |FC|≥1 but missing from GEPIA2 table -> warning', '2 notes', notes.length, notes.length === 2);

// 3 warnings
const w = c => X.cancerInfo(c);
check('W1', 'low n normal (SARC: 2)', 'conf L + "Only 2 normal samples"', `${w('SARC').conf} ${w('SARC').warnings[0]}`, w('SARC').conf === 'L' && /Only 2 normal/.test(w('SARC').warnings[0]));
check('W2', 'GTEx-only normals (ACC)', 'source GTEx, conf M', `${w('ACC').source} ${w('ACC').conf}`, w('ACC').source === 'GTEx' && w('ACC').conf === 'M' && w('ACC').warnings.some(x => /GTEx only/.test(x)));
check('W3', 'TCGA + GTEx (COAD 41+308)', 'both, H, no warnings', `${w('COAD').source} ${w('COAD').conf} ${w('COAD').warnings.length}`, w('COAD').source === 'both' && w('COAD').conf === 'H' && !w('COAD').warnings.length);
check('W4', 'THYM normals are blood', 'mismatch warning, conf M', `${w('THYM').conf} ${w('THYM').warnings.join('; ')}`, w('THYM').conf === 'M' && w('THYM').warnings.some(x => /blood/.test(x)));
check('W5', 'MESO has no normals', 'source none', w('MESO').source, w('MESO').source === 'none' && /No normal/.test(w('MESO').warnings[0]));
check('W6', 'CHOL 9 TCGA normals only', 'conf L', w('CHOL').conf, w('CHOL').conf === 'L');

// 4 gene summary / pattern
const mk = (codes, fc, q) => Object.fromEntries(codes.map(c => [c, [10, 1, fc, q, 'de']]));
const S = (cells) => X.geneSummary(cells, th);
check('G1', 'pan-up (6 cancers up)', 'pan-up', S(mk(['BLCA', 'BRCA', 'COAD', 'LIHC', 'LUAD', 'STAD'], 2, 1e-5)).pattern, S(mk(['BLCA', 'BRCA', 'COAD', 'LIHC', 'LUAD', 'STAD'], 2, 1e-5)).pattern === 'pan-up');
check('G2', 'cancer-specific (1 cancer)', 'specific', S(mk(['LIHC'], -3, 1e-5)).pattern, S(mk(['LIHC'], -3, 1e-5)).pattern === 'specific');
const mixed = { ...mk(['COAD', 'READ'], 2, 1e-4), ...mk(['KICH'], -2, 1e-4) };
check('G3', 'mixed directions', 'mixed, up 2 down 1', `${S(mixed).pattern}, up ${S(mixed).up} down ${S(mixed).down}`, S(mixed).pattern === 'mixed' && S(mixed).up === 2 && S(mixed).down === 1);
check('G4', 'nothing significant', 'none', S(mk(['COAD'], 0.3, null)).pattern, S(mk(['COAD'], 0.3, null)).pattern === 'none');
const g5 = S({ ...mk(['COAD'], 4, 1e-9), ...mk(['LIHC'], -2, 1e-9) });
check('G5', 'mean |FC| + top cancers', 'mean 3, top COAD,LIHC', `mean ${g5.meanAbsFc}, top ${g5.top}`, g5.meanAbsFc === 3 && g5.top.join() === 'COAD,LIHC');

// 5 rankings, cancer view, research gap
const data = { AAA: mk(['COAD', 'LIHC', 'LUAD'], 2, 1e-5), BBB: mk(['COAD'], -5, 1e-9), CCC: mk(['COAD'], 0.2, null) };
const rk = X.rankings(data, th);
check('R1', 'rank by number of cancers', 'AAA first', rk.byCount[0].gene, rk.byCount[0].gene === 'AAA');
check('R2', 'rank by effect size', 'BBB first', rk.byEffect[0].gene, rk.byEffect[0].gene === 'BBB');
check('R3', 'cancers by affected genes', 'COAD 2', `${rk.cancers[0].code} ${rk.cancers[0].total}`, rk.cancers[0].code === 'COAD' && rk.cancers[0].total === 2);
const cv = X.cancerView(data, 'COAD', th);
check('R4', 'cancer view ranks significant genes by |FC|', 'BBB, AAA, CCC', cv.map(x => x.gene).join(', '), cv.map(x => x.gene).join() === 'BBB,AAA,CCC');
const research = (g, c) => ({ AAA: 'R', BBB: 'N', CCC: 'N' })[g];
const gap = X.researchGap(data, research, th);
check('R5', 'research gap: ❌ + significant + |FC|≥2 only', 'BBB/COAD', gap.map(x => x.gene + '/' + x.code).join(', '), gap.length === 1 && gap[0].gene === 'BBB');
const gap2 = X.researchGap({ DDD: mk(['ACC', 'COAD'], 3, 1e-9) }, () => 'M', th);
check('R6', 'gap ranking prefers TCGA+GTEx over GTEx-only', 'COAD before ACC', gap2.map(x => x.code).join(', '), gap2[0].code === 'COAD' && gap2[1].code === 'ACC');

// 6 gene lists & sets
check('L1', 'parse pasted list (dedupe, separators)', 'IGF2, NPTX2, RP11-40C6.2', X.parseGeneList('IGF2, NPTX2\nigf2; RP11-40C6.2').join(', '), X.parseGeneList('IGF2, NPTX2\nigf2; RP11-40C6.2').join() === 'IGF2,NPTX2,RP11-40C6.2');
check('L2', 'split set into chunks of 2', '[[A,B],[C]]', JSON.stringify(X.splitGenes(['A', 'B', 'C'], 2)), JSON.stringify(X.splitGenes(['A', 'B', 'C'], 2)) === '[["A","B"],["C"]]');
check('L3', 'merge sets without duplicates', 'A,B,C', X.mergeGenes([['A', 'B'], ['b', 'C']]).join(), X.mergeGenes([['A', 'B'], ['b', 'C']]).join() === 'A,B,C');
check('L4', 'remove genes', 'A,C', X.removeGenes(['A', 'B', 'C'], ['b']).join(), X.removeGenes(['A', 'B', 'C'], ['b']).join() === 'A,C');

// 7 run history
let runs = [{ id: 'r1', name: 'COAD batch' }, { id: 'r2', name: 'LIHC batch' }];
runs = X.softDelete(runs, 'r1', 1000);
check('H1', 'soft-delete keeps the run (marked)', 'r1 deletedAt 1000, 2 runs', `${runs[0].deletedAt}, ${runs.length}`, runs[0].deletedAt === 1000 && runs.length === 2);
runs = X.undoDelete(runs, 'r1');
check('H2', 'undo restores it', 'no deletedAt', String(runs[0].deletedAt), runs[0].deletedAt === undefined);
const cmp = X.compareRuns({ data: { AAA: mk(['COAD'], 2, 1e-5), BBB: mk(['COAD'], 2, 1e-5) } }, { data: { AAA: mk(['COAD'], 2, 1e-5), CCC: {} } }, th, { ...th, fc: 3 });
check('H3', 'compare two runs (stricter FC in B)', 'AAA COAD U->N, onlyA 1, onlyB 1', `${cmp.rows[0].diffs.map(d => d.code + ' ' + d.a + '->' + d.b)}, onlyA ${cmp.onlyA}, onlyB ${cmp.onlyB}`,
  cmp.rows[0].diffs[0].a === 'U' && cmp.rows[0].diffs[0].b === 'N' && cmp.onlyA === 1 && cmp.onlyB === 1);

// 8 fetcher: caching, retries, block, resolve, pause/resume
function fakeDeps(opts = {}) {
  const store = new Map(), calls = [];
  let t = 0, failNext = opts.failNext || 0;
  const http = async url => {
    calls.push(url);
    if (failNext > 0) { failNext--; throw new Error('ECONNRESET'); }
    if (opts.block && url.includes(opts.block)) return { status: 429, text: '' };
    if (url.includes('differential_genes')) return { status: 200, text: deText(BASE_DE) };
    if (url.includes('barplot')) return { status: 200, text: barText(ones, ones) };
    if (url.includes('call_gene_info')) {
      const g = decodeURIComponent(url.split('gene_init=')[1]);
      const sym = { HER2: 'ERBB2', GENEUP: 'GENEUP' }[g.toUpperCase()] || '';
      return { status: 200, text: JSON.stringify({ symbol: sym, ensembl: sym ? 'ENSG1' : '', alias: '-', description: '-' }) };
    }
    return { status: 404, text: '' };
  };
  return { calls, store, deps: { http, sleep: async ms => { t += ms; }, rand: () => 0.5, now: () => t, cacheGet: async k => store.get(k), cacheSet: async (k, v) => store.set(k, v) } };
}
(async () => {
  let f = fakeDeps();
  let fe = X.createFetcher(f.deps);
  await fe.de('COAD'); await fe.de('COAD');
  check('F1', 'cache: second request for a table is free', '1 live request', f.calls.length, f.calls.length === 1);
  f = fakeDeps({ failNext: 1 }); fe = X.createFetcher(f.deps);
  const tbl = await fe.de('LIHC');
  check('F2', 'ordinary network error is retried', '2 attempts, table ok', `${f.calls.length} attempts, ${tbl.count} rows`, f.calls.length === 2 && tbl.count === 4);
  f = fakeDeps({ block: 'barplot' }); fe = X.createFetcher(f.deps);
  let blocked = null; try { await fe.bar('NPTX2'); } catch (e) { blocked = e; }
  check('F3', 'HTTP 429 is NOT retried; stops with a clear message', '1 request, blocked', `${f.calls.length} request, ${blocked && blocked.blocked}`, f.calls.length === 1 && blocked && blocked.blocked);
  f = fakeDeps(); fe = X.createFetcher(f.deps);
  await fe.de('COAD'); await fe.de('BRCA');
  const gap = f.deps.now();
  check('F4', 'polite delay between live requests', '≥ 1.5 s waited', (gap / 1000).toFixed(2) + ' s', gap >= 1500);

  // resolve
  f = fakeDeps(); fe = X.createFetcher(f.deps);
  const index = { NPTX2: 'NPTX2', C1ORF43: 'C1orf43', ERBB2: 'ERBB2' };
  const r1 = await X.resolveGene('nptx2', index, null, fe), r2 = await X.resolveGene('HER2', index, null, fe), r3 = await X.resolveGene('NOTAGENE', index, null, fe);
  const r4 = await X.resolveGene('OLDNAME', index, { map: { ERBB2: { a: [] } }, prev: { OLDNAME: 'ERBB2' } }, fe);
  check('A1', 'symbol case-insensitive', 'NPTX2 (case)', `${r1.symbol} (${r1.how})`, r1.symbol === 'NPTX2' && r1.how === 'case');
  check('A2', 'alias resolved by GEPIA2 lookup', 'HER2 -> ERBB2', `${r2.input} -> ${r2.symbol} (${r2.how})`, r2.symbol === 'ERBB2' && r2.how === 'GEPIA2 alias');
  check('A3', 'unknown symbol reported as unmatched', 'unmatched', r3.how, r3.symbol === null && r3.how === 'unmatched');
  check('A4', 'HGNC previous symbol (local file)', 'OLDNAME -> ERBB2', `${r4.symbol} (${r4.how})`, r4.symbol === 'ERBB2' && r4.how === 'HGNC previous symbol');

  // full batch with pause / resume
  f = fakeDeps(); fe = X.createFetcher(f.deps);
  const st = { genes: ['NPTX2', 'GENEUP', 'HER2', 'NOTAGENE', 'a1cf'], pos: 0, data: {}, resolved: [], unmatched: [] };
  let stopAfter = 2, seen = 0;
  const run1 = await X.runBatch(st, fe, { shouldStop: () => st.pos >= stopAfter && ++seen > 0 });
  const mid = st.pos, reqMid = f.calls.length;
  const run2 = await X.runBatch(st, fe, { shouldStop: () => false });
  check('B1', 'pause after 2 genes, resume finishes the rest', 'stopped at 2, then done at 5', `stopped=${!!run1.stopped} at ${mid}; done=${!!run2.done} at ${st.pos}`, run1.stopped && mid === 2 && run2.done && st.pos === 5);
  const fresh = fakeDeps(), fe2 = X.createFetcher(fresh.deps);
  await X.runBatch({ genes: st.genes, pos: 0, data: {}, resolved: [], unmatched: [] }, fe2, { shouldStop: () => false });
  check('B2', 'resume costs no extra requests (tables cached)', `${fresh.calls.length} (same as one-shot)`, f.calls.length, f.calls.length === fresh.calls.length);
  check('B3', 'unmatched + resolved recorded', 'unmatched NOTAGENE; HER2->ERBB2, a1cf->A1CF', `unmatched ${st.unmatched}; ${st.resolved.map(r => r.input + '->' + r.symbol).join(', ')}`,
    st.unmatched.join() === 'NOTAGENE' && st.resolved.some(r => r.symbol === 'ERBB2') && st.resolved.some(r => r.symbol === 'A1CF'));
  check('B4', 'gene in GEPIA2 table uses the table values', 'NPTX2 COAD q 5.32e-4 (de)', JSON.stringify(st.data.NPTX2.COAD), st.data.NPTX2.COAD[3] === 0.000532 && st.data.NPTX2.COAD[4] === 'de');
  check('B5', 'gene missing from table uses barplot medians (no q)', 'ERBB2 COAD fc 0, q null', JSON.stringify(st.data.ERBB2.COAD), st.data.ERBB2.COAD[2] === 0 && st.data.ERBB2.COAD[3] === null);
  check('B6', 'no cell stored for MESO/UVM', 'absent', String(st.data.NPTX2.MESO), st.data.NPTX2.MESO === undefined);
  // a cancer table that keeps failing (HTTP 500) is skipped, not fatal
  const f5 = fakeDeps(); const http0 = f5.deps.http;
  f5.deps.http = async url => url.includes('dataset=CHOL') ? { status: 500, text: '' } : http0(url);
  const fe5 = X.createFetcher(f5.deps, { retries: 1 });
  const st5 = { genes: ['NPTX2'], pos: 0, data: {}, resolved: [], unmatched: [] };
  const r5 = await X.runBatch(st5, fe5, { shouldStop: () => false });
  check('B8', 'one cancer table fails (HTTP 500): run continues, cancer marked no-call', 'done, missing CHOL, CHOL status ?',
    `done=${!!r5.done}, missing ${st5.missingTables}, CHOL ${X.status(st5.data.NPTX2.CHOL, 'CHOL', th)}, COAD ${X.status(st5.data.NPTX2.COAD, 'COAD', th)}`,
    r5.done && st5.missingTables.join() === 'CHOL' && X.status(st5.data.NPTX2.CHOL, 'CHOL', th) === '?' && X.status(st5.data.NPTX2.COAD, 'COAD', th) === 'D');
  const before = f.calls.length;
  const s1 = X.geneSummary(st.data.GENEUP, th).total, s2 = X.geneSummary(st.data.GENEUP, { ...th, fc: 4 }).total;
  check('B7', 're-threshold uses cached data (0 requests)', `31 sig -> 0 sig, 0 requests`, `${s1} -> ${s2}, ${f.calls.length - before} requests`, s1 === 31 && s2 === 0 && f.calls.length === before);

  // report
  const pass = rows.filter(r => r.ok).length;
  console.log(rows.map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(4)} ${r.name}\n        expected: ${r.expected}\n        got:      ${r.got}`).join('\n'));
  console.log(`\n${pass}/${rows.length} passed`);
  process.exit(pass === rows.length ? 0 : 1);
})();
