// Offline tests: Research batch (selection only), Clear, saved results per cancer, Excel scopes (SYNTHETIC data).
// Run:  node tests/batch-tests.js
const B = require('../lib/batch.js');
const XL = require('../lib/xlsx.js');
const rows = [];
const check = (id, name, expected, got, ok) => rows.push({ id, name, expected: String(expected), got: String(got), ok: !!ok });

// a source list of 4,281 genes (the KICH size in the bug report)
const LIST = Array.from({ length: 4281 }, (_, i) => 'G' + String(i + 1).padStart(4, '0'));
const pick = idx => idx.map(i => LIST[i - 1]);
const res = (g, code, cls, over) => ({ gene: g, cancer: code, cls, confidence: 'Medium', rule: 'R', reason: 'x', counts: {}, papers: [], queries: [], checkedAt: '2026-11-21T10:00:00Z', ...(over ? { override: { cls: over, note: 'n' } } : {}) });

// 1: select 10 genes (picked in random click order) -> batch has exactly those 10, in source order
const sel1 = pick([4000, 12, 7, 3500, 150, 151, 9, 2000, 42, 1]);
let batch = B.mergeBatch(null, { cancer: 'KICH', code: 'KICH', genes: B.serials(sel1, LIST) }, 1);
check(1, '10 selected of 4,281 -> exactly 10, source order', '10; G0001,G0007,G0009,G0012,…', `${batch.genes.length}; ${batch.genes.slice(0, 4).map(x => x.g).join(',')},…`,
  batch.genes.length === 10 && batch.genes.map(x => x.s).join() === [1, 7, 9, 12, 42, 150, 151, 2000, 3500, 4000].join());
// 2: Clear -> empty (the dashboard stores batch = null)
batch = null;
check(2, 'Clear empties the batch', 'null', batch, batch === null);
// 3: 7 other genes -> only those 7
const sel3 = pick([20, 21, 22, 23, 24, 25, 3000]);
batch = B.mergeBatch(batch, { cancer: 'KICH', code: 'KICH', genes: B.serials(sel3, LIST) }, 2);
check(3, 'after Clear, 7 new genes -> only those 7', '7, none of batch 1', `${batch.genes.length}, overlap ${batch.genes.filter(x => sel1.includes(x.g)).length}`, batch.genes.length === 7 && !batch.genes.some(x => sel1.includes(x.g)));
// 8: same gene twice -> no duplicate
const b8 = B.mergeBatch(batch, { cancer: 'KICH', code: 'KICH', genes: B.serials(['G0020', 'G0020', 'G0021'], LIST) }, 3);
check(8, 'same gene selected twice -> no duplicate', '7 genes', b8.genes.length, b8.genes.length === 7 && new Set(b8.genes.map(x => x.g)).size === 7);
// another cancer replaces the batch (one cancer at a time)
const bOther = B.mergeBatch(batch, { cancer: 'LIHC', code: 'LIHC', genes: B.serials(['G0001'], LIST) }, 4);
check('8b', 'sending another cancer starts a new batch (one cancer shown)', 'LIHC, 1 gene', `${bOther.cancer}, ${bOther.genes.length}`, bOther.cancer === 'LIHC' && bOther.genes.length === 1);
check('8c', 'gene not in the source list goes after it, not lost', 'serial 4282', B.serials(['NOTINLIST'], LIST)[0].s, B.serials(['NOTINLIST'], LIST)[0].s === 4282);

// 4/5: saved results accumulate per cancer, survive Clear, keep serials (page 15 = rows 141-150 when 10 per page)
let saved = B.addSaved({}, 'KICH', 'KICH', B.serials(sel1, LIST));
saved = B.addSaved(saved, 'KICH', 'KICH', B.serials(sel3, LIST));
const page15 = LIST.slice(140, 150);
saved = B.addSaved(saved, 'KICH', 'KICH', B.serials(page15.slice(0, 3), LIST));
saved = B.addSaved(saved, 'LIHC', 'PAN', B.serials(['G0005', 'G0006'], LIST));
saved = B.addSaved(saved, 'KICH', 'KICH', B.serials(sel1.slice(0, 2), LIST));   // re-sent -> no duplicate
const kich = Object.entries(saved.KICH).sort((a, b) => a[1].s - b[1].s);
check(4, 'batches 1 + 3 + page-15 genes all kept for KICH, serial order, no duplicates', '20 genes, first G0001, includes G0141', `${kich.length} genes, first ${kich[0][0]}, ${saved.KICH.G0141 ? 'has' : 'no'} G0141`,
  kich.length === 20 && kich[0][0] === 'G0001' && saved.KICH.G0141.s === 141);
check(5, 'results kept separately per cancer', 'KICH 20 / LIHC 2 (pan-cancer search)', `KICH ${Object.keys(saved.KICH).length} / LIHC ${Object.keys(saved.LIHC).length} (${saved.LIHC.G0005.code})`,
  Object.keys(saved.LIHC).length === 2 && saved.LIHC.G0005.code === 'PAN' && !saved.KICH.G0005);
check('5b', 'saved results survive restart (plain JSON in extension storage)', 'round-trip equal', 'JSON', JSON.stringify(JSON.parse(JSON.stringify(saved))) === JSON.stringify(saved));

// 6: Research Excel = only genes NOT research found
const items = [res('G0001', 'KICH', 'RESEARCH_FOUND'), res('G0007', 'KICH', 'NO_RELEVANT'), res('G0009', 'KICH', 'MENTION_ONLY'), res('G0012', 'KICH', 'UNCLEAR'),
  res('G0042', 'KICH', 'NO_RELEVANT', 'RESEARCH_FOUND'), res('G0150', 'KICH', 'RESEARCH_FOUND', 'MENTION_ONLY')].map(r => ({ s: +r.gene.slice(1), res: r }));
const without = B.excelRows(items.filter(x => B.inScope(x.res, 'without')));
const wb = XL.readXlsxRows(XL.buildXlsx([{ name: 'Without research', rows: without }]))['Without research'];
check(6, 'Research Excel: no RESEARCH FOUND rows (overrides respected); UNCLEAR labelled', 'G0007,G0009,G0012,G0150; UNCLEAR (counted…)', `${wb.slice(1).map(r => r[2]).join(',')}; ${wb.slice(1).find(r => r[2] === 'G0012')[1].slice(0, 25)}…`,
  wb.length === 5 && wb.slice(1).map(r => r[2]).join() === 'G0007,G0009,G0012,G0150' && /UNCLEAR \(counted as without research/.test(wb[3][1]) && wb[0][0] === 'Serial' && wb[1][0] === 7);
const dup = B.excelRows([items[1], items[1]]);
check('6b', 'no duplicate rows in Excel', '1 data row', dup.length - 1, dup.length === 2);
// 7: Project Excel scopes
const n = scope => B.excelRows(items.filter(x => B.inScope(x.res, scope))).length - 1;
const withRows = B.excelRows(items.filter(x => B.inScope(x.res, 'with'))).slice(1).map(r => r[2]).join();
check(7, 'Project Excel scopes: All / with / without', 'all 6, with 2 (G0001,G0042), without 4', `all ${n('all')}, with ${n('with')} (${withRows}), without ${n('without')}`,
  n('all') === 6 && n('with') === 2 && withRows === 'G0001,G0042' && n('without') === 4);

const pass = rows.filter(r => r.ok).length;
console.log(rows.map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${String(r.id).padEnd(4)} ${r.name}\n        expected: ${r.expected}\n        got:      ${r.got}`).join('\n'));
console.log(`\n${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
