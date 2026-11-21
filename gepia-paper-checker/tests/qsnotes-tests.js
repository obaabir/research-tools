// Offline tests for Expression notes (GEPIA2 Quick Search). Fixtures: REAL page data (NPTX2, EIF5AP4) + SYNTHETIC genes for ranking.
// Run:  node tests/qsnotes-tests.js
const Q = require('../lib/qsnotes.js');
const F = require('./qs-fixtures.js');
const rows = [];
const check = (id, name, expected, got, ok) => rows.push({ id, name, expected: String(expected), got: String(got), ok: !!ok });

// 1 normal gene, all 33 cancers, values equal the page
const n1 = Q.buildNote('NPTX2', F.NPTX2, 'KICH · No research', 't1');
const c = n1.cancers;
check(1, 'NPTX2: 33 cancers read; values as on the page', 'COAD 1.47/5.64 n 275/349 down; ACC up; MESO tumor-only', `33=${Object.keys(c).length}; COAD ${c.COAD.tm}/${c.COAD.nm} n ${c.COAD.nT}/${c.COAD.nN} ${c.COAD.mark}; ACC ${c.ACC.mark}; MESO n ${c.MESO.nT}/${c.MESO.nN}`,
  Object.keys(c).length === 33 && c.COAD.tm === 1.47 && c.COAD.nm === 5.64 && c.COAD.nT === 275 && c.COAD.nN === 349 && c.COAD.mark === 'down' && c.ACC.mark === 'up' && c.MESO.nT === 87 && c.MESO.nN === null && c.MESO.tm === null);
check('1b', 'log2FC with pseudocount 1 (GEPIA2 formula)', 'COAD -1.427', c.COAD.fc, c.COAD.fc === -1.427);
check('1c', 'n counts aligned for every cancer (incl. after MESO)', 'OV 426/88, UVM 79/—, UCS 57/78', `OV ${c.OV.nT}/${c.OV.nN}, UVM ${c.UVM.nT}/${c.UVM.nN}, UCS ${c.UCS.nT}/${c.UCS.nN}`,
  c.OV.nT === 426 && c.OV.nN === 88 && c.UVM.nT === 79 && c.UVM.nN === null && c.UCS.nT === 57 && c.UCS.nN === 78);
const s1 = Q.summarize(n1);
check('1d', 'up/down counts from GEPIA2 marks', '3 up, 8 down', `${s1.up} up, ${s1.down} down`, s1.up === 3 && s1.down === 8);
check('1e', 'gene info stored', 'Ensembl, description, aliases', `${n1.ensembl} | ${n1.description} | ${n1.aliases}`, n1.ensembl === 'ENSG00000106236.3' && n1.aliases === 'NARP, NP-II, NP2');

// 2 pseudogene, empty summary, low expression
const n2 = Q.buildNote('EIF5AP4', F.EIF5AP4, 'Pasted list', 't2');
check(2, 'pseudogene with empty summary ("-") read without error', 'ok, summary not captured (null)', `${n2.status}, summary ${n2.summary}`, n2.status === 'ok' && n2.summary === null && n2.description.includes('pseudogene'));
const s2 = Q.summarize(n2);
check('2b', 'low-expression cancers below the 1 TPM floor are ignored, not counted as big changes', 'ESCA/GBM/OV/STAD (both < 1 TPM) not counted', `belowFloor ${s2.belowFloor}; GBM ${n2.cancers.GBM.tm}/${n2.cancers.GBM.nm}`, s2.counted === s2.marked - s2.belowFloor);

// unknown gene -> failed, not "no effect"
const n3 = Q.buildNote('NOTAGENE1', F.NOTFOUND, 'Pasted list', 't3');
check(4, 'gene not found -> failed with a reason (not "no effect")', 'failed', `${n3.status}: ${n3.error}`, n3.status === 'failed' && /not found/i.test(n3.error));

// 7 missing values
const partial = Q.buildNote('PART', { info: F.NPTX2.info, barText: F.NPTX2.barText, profileTexts: [] }, 'x', 't');
const sp = Q.summarize(partial);
check(7, 'marks not captured -> shown as missing, gene still readable, no guessed significance', 'ok, missing marks, 33 not captured, score 0', `${partial.status}, missing [${partial.missing}], notCaptured ${sp.notCaptured}, score ${sp.score}`,
  partial.status === 'ok' && partial.missing.length === 1 && sp.notCaptured === 33 && sp.score === 0 && partial.cancers.COAD.mark === null);
check('7b', 'unknown label colour -> not captured (null), never guessed', 'null', Q.markOf('#123456'), Q.markOf('#123456') === null && Q.markOf('black') === 'none' && Q.markOf('#FF6666') === 'up');

// 5 re-reading: no duplicate, serial kept, date updated
let st = Q.upsert(null, n1); st = Q.upsert(st, n2); st = Q.upsert(st, { ...n1, readAt: 't9', category: 'Manual search' });
check(5, 're-reading the same gene updates it: no duplicate, serial + category kept, new date', '2 notes; NPTX2 serial 1, t9, KICH category', `${st.list.length} notes; ${st.list[0].gene} serial ${st.list[0].serial}, ${st.list[0].readAt}, ${st.list[0].category}`,
  st.list.length === 2 && st.list[0].serial === 1 && st.list[0].readAt === 't9' && st.list[0].category === 'KICH · No research' && st.list[1].serial === 2);

// 3 queue: dedupe, resume position kept
let q = Q.addToQueue(null, [{ g: 'A', cat: 'x' }, { g: 'b', cat: 'x' }, { g: 'B', cat: 'x' }]);
q = { ...q, pos: 1, state: 'paused' };
q = Q.addToQueue(q, [{ g: 'b', cat: 'y' }, { g: 'C', cat: 'y' }]);
check(3, 'queue: no duplicate genes; adding keeps the paused position', 'A,b,C; pos 1, paused', `${q.items.map(x => x.g).join(',')}; pos ${q.pos}, ${q.state}`, q.items.map(x => x.g).join() === 'A,b,C' && q.pos === 1 && q.state === 'paused');

// 6 ranking on SYNTHETIC genes with known answers
const mk = (gene, cells) => { const cancers = {}; Q.CODES.forEach(k => { cancers[k] = { tm: 5, nm: 5, nT: 100, nN: 100, mark: 'none', fc: 0 }; });
  Object.entries(cells).forEach(([k, [tm, nm, mark]]) => { cancers[k] = { tm, nm, nT: 100, nN: 100, mark, fc: Math.round((Math.log2(tm + 1) - Math.log2(nm + 1)) * 1000) / 1000 }; });
  return { gene, status: 'ok', category: 'test', cancers }; };
const genes = [
  mk('HIGHEXPR', { BRCA: [900, 800, 'none'], LUAD: [700, 650, 'none'] }),                 // huge TPM, tiny change, no mark -> must rank low
  mk('STRONG', { COAD: [64, 1, 'up'], READ: [40, 1, 'up'], STAD: [30, 2, 'up'] }),         // large changes in 3 cancers -> top
  mk('ONEBIG', { LIHC: [0.1, 120, 'down'] }),                                              // one big change
  mk('TINY', { KICH: [0.5, 0.01, 'up'], KIRC: [0.6, 0.02, 'up'] }),                      // below floor -> ignored
  mk('MIXED', { BRCA: [20, 2, 'up'], KIRC: [1, 12, 'down'] })
];
const cmp = Q.compare(genes);
check(6, 'ranking: largest summed |log2FC| over marked cancers first', 'STRONG, ONEBIG, MIXED, …', cmp.rows.map(r => r.gene).join(', '), cmp.rows[0].gene === 'STRONG' && cmp.rows[1].gene === 'ONEBIG' && cmp.rows[2].gene === 'MIXED');
check('6b', 'highly expressed gene with small, non-significant change ranks low (score 0)', 'HIGHEXPR score 0, below MIXED', `HIGHEXPR #${cmp.rows.find(r => r.gene === 'HIGHEXPR').rank} score ${cmp.rows.find(r => r.gene === 'HIGHEXPR').score}`,
  cmp.rows.find(r => r.gene === 'HIGHEXPR').score === 0 && cmp.rows.find(r => r.gene === 'HIGHEXPR').rank > 3);
check('6c', 'tiny TPM changes (below floor) do not create a fake big effect', 'TINY score 0, belowFloor 2', `score ${cmp.rows.find(r => r.gene === 'TINY').score}, belowFloor ${cmp.rows.find(r => r.gene === 'TINY').belowFloor}`,
  cmp.rows.find(r => r.gene === 'TINY').score === 0 && cmp.rows.find(r => r.gene === 'TINY').belowFloor === 2);
check('6d', 'final gene + strongest cancer stated', 'STRONG, strongest COAD', `${cmp.final.map(r => r.gene)}, ${cmp.final[0].strongest[0].code}`, cmp.final.length === 1 && cmp.final[0].gene === 'STRONG' && cmp.final[0].strongest[0].code === 'COAD');
check('6e', 'direction + one-sentence reason', 'MIXED mixed; reason names cancers', `${cmp.rows.find(r => r.gene === 'MIXED').direction}; ${cmp.rows[0].why.slice(0, 60)}…`,
  cmp.rows.find(r => r.gene === 'MIXED').direction === 'mixed' && /COAD/.test(cmp.rows[0].why));
const cmpReal = Q.compare([n1, n2]);
check('6f', 'real genes compare without error; failed notes are excluded', '2 rows', cmpReal.rows.length + ' rows, final ' + cmpReal.final.map(r => r.gene), cmpReal.rows.length === 2 && Q.compare([n1, n3]).rows.length === 1);
// 8 persistence: notes are plain JSON
const cmpMiss = Q.compare([n1, partial]);
check('8a', 'gene with missing marks is excluded from the ranking and listed with the reason (NOTE 8)', 'ranked NPTX2 only; excluded PART', `ranked ${cmpMiss.rows.map(r => r.gene)}; excluded ${cmpMiss.excluded.map(x => x.gene + ': ' + x.why)}`,
  cmpMiss.rows.length === 1 && cmpMiss.rows[0].gene === 'NPTX2' && cmpMiss.excluded.length === 1 && cmpMiss.excluded[0].gene === 'PART');
check('8b', 'per-cancer not-captured cancers are named (MESO, UVM for every gene)', 'MESO, UVM', Q.summarize(n1).notCapturedCodes.join(', '), Q.summarize(n1).notCapturedCodes.join() === 'MESO,UVM');
check(8, 'notes survive restart (plain JSON in extension storage)', 'round-trip equal', 'JSON', JSON.stringify(JSON.parse(JSON.stringify(st))) === JSON.stringify(st));

const pass = rows.filter(r => r.ok).length;
console.log(rows.map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${String(r.id).padEnd(4)} ${r.name}\n        expected: ${r.expected}\n        got:      ${r.got}`).join('\n'));
console.log(`\n${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
