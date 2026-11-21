// ============================================================================
//  Current Research batch + saved results + Excel rows — pure helpers shared by the GEPIA panel,
//  the Research dashboard and the Projects page (tested in node: tests/batch-tests.js).
//   batch        { cancer, code, genes:[{g, s}], at }   cancer = GEPIA list it came from, code = search column (e.g. KICH or PAN)
//   savedResults { CANCER: { GENE: { s, code, at } } }  every gene sent to Research, kept per cancer (not cleared by Clear)
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS || {};

  // add genes to the batch: same cancer + same search column -> append without duplicates; otherwise a new batch
  function mergeBatch(batch, add, now) {
    const same = batch && batch.cancer === add.cancer && batch.code === add.code;
    const base = same ? batch.genes.slice() : [];
    const have = new Set(base.map(x => x.g));
    add.genes.forEach(x => { if (!have.has(x.g)) { have.add(x.g); base.push({ g: x.g, s: x.s }); } });
    base.sort((a, b) => a.s - b.s);                         // source (GEPIA list) order, never alphabetical
    return { cancer: add.cancer, code: add.code, genes: base, at: now || Date.now() };
  }
  // serial = 1-based row number in the full source list; genes not in the list go after it, in the order given
  function serials(genes, order) {
    const pos = new Map(order.map((g, i) => [g, i + 1]));
    let extra = order.length;
    return [...new Set(genes)].map(g => ({ g, s: pos.has(g) ? pos.get(g) : ++extra }));
  }
  function addSaved(saved, cancer, code, genes, now) {
    const out = { ...(saved || {}) };
    const m = { ...(out[cancer] || {}) };
    genes.forEach(x => { if (!m[x.g]) m[x.g] = { s: x.s, code, at: now || Date.now() }; else if (m[x.g].code !== code) m[x.g] = { ...m[x.g], code }; });
    out[cancer] = m;
    return out;
  }
  const effective = r => r.override ? r.override.cls : r.cls;
  const LABEL = { RESEARCH_FOUND: 'RESEARCH FOUND', MENTION_ONLY: 'MENTION ONLY', NO_RELEVANT: 'NO RELEVANT RESEARCH FOUND', UNCLEAR: 'UNCLEAR (counted as without research — check it)' };
  // scope: 'all' | 'with' | 'without'   (UNCLEAR counts as without research)
  function inScope(r, scope) {
    const found = effective(r) === 'RESEARCH_FOUND';
    return scope === 'all' ? true : scope === 'with' ? found : !found;
  }
  // items: [{ s, res }] -> rows (header first). Same columns as the dashboard CSV, plus Serial and Status.
  function excelRows(items) {
    const head = ['Serial', 'Status', 'Gene', 'Cancer', 'Cancer name', 'Label', 'Confidence', 'Automatic label', 'Overridden', 'Override note', 'Rule', 'Reason',
      'Direct', 'Supporting', 'Mention', 'Undetermined', 'Not relevant', 'Retracted', 'Papers examined', 'Mode', 'Searches (query → results)',
      'Direct/supporting papers (title | year | PMID | DOI | signals | link)', 'Mention-only papers (title | year | why | link)', 'Checked at'];
    const rows = [head], seen = new Set();
    items.slice().sort((a, b) => a.s - b.s).forEach(({ s, res: r }) => {
      const key = r.gene + '|' + r.cancer;
      if (seen.has(key)) return; seen.add(key);                       // never a duplicate row
      const c = r.counts || {}, ps = r.papers || [];
      const fmt = p => [p.title, p.year, p.pmid, p.doi, (p.signals || []).join('; '), p.scholarUrl || p.url].filter(Boolean).join(' | ');
      rows.push([s, LABEL[effective(r)] || effective(r), r.gene, r.cancer, (CANCERS[r.cancer] || {}).name || '', effective(r), r.confidence || '', r.cls, r.override ? 'yes' : '', r.override ? r.override.note || '' : '',
        r.rule || '', r.reason || '', c.direct ?? '', c.supporting ?? '', c.mention ?? '', c.undetermined ?? '', c.notRelevant ?? '', c.retracted ?? '', c.examined ?? '',
        r.mode || '', (r.queries || []).map(q => `${q.kind === 'pubmed' ? 'PubMed' : 'Scholar'}: ${q.q} → ${q.status === 'ok' ? q.count : q.status}`).join(' || '),
        ps.filter(p => !p.excluded && (p.label === 'DIRECT' || p.label === 'SUPPORTING')).slice(0, 5).map(fmt).join(' || '),
        ps.filter(p => !p.excluded && p.label === 'MENTION').slice(0, 5).map(p => [p.title, p.year, p.why, p.scholarUrl || p.url].filter(Boolean).join(' | ')).join(' || '),
        r.checkedAt || '']);
    });
    return rows;
  }
  const W = [7, 30, 14, 8, 26, 16, 11, 16, 10, 20, 14, 50, 7, 10, 8, 12, 12, 9, 9, 9, 60, 70, 60, 20];
  const API = { mergeBatch, serials, addSaved, effective, inScope, excelRows, LABEL, W };
  if (isNode) module.exports = API;
  root.GPC_BATCH = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
