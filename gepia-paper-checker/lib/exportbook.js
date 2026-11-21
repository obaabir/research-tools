// ============================================================================
//  Excel export: README/Parameters, Research Candidates (MENTION ONLY + NO RELEVANT), Needs Review (UNCLEAR),
//  Complete Audit History. FOUND rows are never exported as candidates and never deleted from the DB.
//  Atomic: workbook is built and read back for validation in memory; download() is called once, only on success.
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const XL = isNode ? require('./xlsx.js') : root.GPC_XLSX;
  const LABEL = { RESEARCH_FOUND: 'RESEARCH FOUND', MENTION_ONLY: 'MENTION ONLY', NO_RELEVANT: 'NO RELEVANT RESEARCH FOUND', UNCLEAR: 'UNCLEAR' };
  const HEAD = ['Cancer code', 'Cancer name', 'Gene symbol', 'Gene ID', 'Median tumor (TPM)', 'Median normal (TPM)', 'log2FC', 'p-value', 'Adjusted p',
                'Classification', 'Confidence', 'Manual decision', 'Top evidence (title, year, link)', 'Queries run', 'First screened', 'Last screened',
                'Low-priority flags', 'Priority tier', 'Biological evidence', 'Why'];
  const eff = g => g.override ? g.override.cls : g.latest ? g.latest.cls : null;

  // data: [{ project, genes:[gene], screens:{key:[screen…]}, changes:[change] }], prio: Map 'CODE|KEY' -> ranking row (optional)
  function buildSheets(data, opts, meta) {
    opts = opts || {}; meta = meta || {};
    const cand = [HEAD], review = [HEAD], seen = new Set(), dups = [];
    let expectCand = 0, expectReview = 0;
    const audit = [['Cancer code', 'Gene symbol', 'Gene ID', 'Event', 'Date', 'Classification / change', 'Confidence', 'Reason', 'Papers', 'Queries', 'Rules version']];
    data.forEach(({ project: p, genes, screens, changes }) => {
      genes.forEach(g => {
        const k = p.cancer + '|' + g.key;
        if (seen.has(k)) { dups.push(k); return; } seen.add(k);
        const cls = eff(g), hist = (screens && screens[g.key]) || [];
        const last = hist[hist.length - 1], first = hist[0];
        const papers = last ? last.papers.filter(x => !x.excluded).slice(0, 3).map(x => `${x.title} (${x.year || 'n.d.'}) ${x.url || ''}`.trim()).join(' | ') : '';
        const pr = opts.prio && opts.prio.get(k);
        const row = [p.cancer, p.cancerName, g.symbol, g.geneId || '', g.tm, g.nm, g.fc, g.p == null ? 'not provided by GEPIA2' : g.p, g.q,
          LABEL[cls] || 'NOT SCREENED', g.latest ? g.latest.confidence || '' : '', g.override ? `${LABEL[g.override.cls]} — ${g.override.note || ''}` : '',
          papers, last ? last.queries.map(q => `${q.q} [${q.status}${q.count != null ? ', ' + q.count : ''}]`).join(' ; ') : '',
          first ? first.at.slice(0, 10) : '', last ? last.at.slice(0, 10) : '',
          (g.flags || []).map(f => f.reason).join(' | ') || '', pr ? pr.tier : '', pr ? `${pr.bio.level} (${pr.bio.score})` : '', pr ? pr.why : ''];
        const flaggedOut = g.lowPriority && !g.include && !opts.includeFlagged;
        if ((cls === 'MENTION_ONLY' || cls === 'NO_RELEVANT') && !flaggedOut) { cand.push(row); expectCand++; }
        if (cls === 'UNCLEAR' && !flaggedOut) { review.push(row); expectReview++; }
        hist.forEach(s => audit.push([p.cancer, g.symbol, g.geneId || '', 'screening', s.at, LABEL[s.cls] || s.cls, s.confidence || '', s.reason || '',
          s.papers.slice(0, 5).map(x => `${x.label || ''} ${x.title} (${x.year || ''})${x.excluded ? ' [' + x.excluded + ']' : ''}`).join(' | '),
          s.queries.map(q => `${q.q} [${q.status}]`).join(' ; '), s.rulesVersion || '']));
      });
      (changes || []).forEach(c => audit.push([p.cancer, c.symbol, '', 'classification change', c.at, `${LABEL[c.from] || c.from || '—'} → ${LABEL[c.to] || c.to}`, '', c.reason, '', '', '']));
    });
    if (dups.length) throw new Error(`Export stopped: duplicate gene rows found (${dups.slice(0, 5).join(', ')}).`);
    const readme = [['Item', 'Value'],
      ['Export date', meta.exportedAt || new Date().toISOString()],
      ['Sheets', 'Research Candidates = MENTION ONLY + NO RELEVANT RESEARCH FOUND' + (opts.includeFlagged ? ' (low-priority flagged genes INCLUDED, see column "Low-priority flags")' : ' (low-priority flagged genes excluded unless you included them)') + '; Needs Review = UNCLEAR; Complete Audit History = every screening and classification change.'],
      ['RESEARCH FOUND', 'Not exported as candidates. Never deleted from the database (see the audit sheet).'],
      ['Expression data source', 'GEPIA2 Differential Genes download (TCGA tumor vs TCGA normal + GTEx). Raw p-values are not provided by GEPIA2 (adjusted p only).'],
      ['Literature sources', 'Tier 1: NCBI E-utilities (PubMed abstracts, MeSH, author keywords, publication types, retraction flags, Gene↔PubMed links). Tier 2: Google Scholar (titles, snippets). Failed searches are UNCLEAR, never "no research".'],
      ['Literature rules version', meta.rulesVersion || ''], ['Priority rules version', meta.priorityVersion || ''],
      ...data.map(({ project: p }) => [`Project ${p.cancer}`, `${p.name}; dataset ${p.params.dataset}; method ${p.params.method}; |log2FC| ≥ ${p.params.fcCutoff}; q ≤ ${p.params.qCutoff}; type ${p.params.type}; imports: ${p.imports.map(i => `v${i.version} ${i.at.slice(0, 10)} ${i.rows} rows${i.declaredTotal != null ? ` (GEPIA2 total ${i.declaredTotal}${i.complete ? ', complete' : ', INCOMPLETE'})` : ''}`).join('; ')}`]),
      ['Row counts', `Research Candidates ${expectCand}; Needs Review ${expectReview}; Audit ${audit.length - 1}`],
      ['Limitations', 'Classification is automatic and not 100% accurate; check evidence before relying on it. Lack of literature ≠ biological importance.']];
    const W = [10, 26, 14, 20, 11, 11, 9, 12, 11, 24, 11, 22, 60, 50, 12, 12, 40, 10, 16, 60];
    return { sheets: [{ name: 'README - Parameters', rows: readme, widths: [26, 120] }, { name: 'Research Candidates', rows: cand, widths: W }, { name: 'Needs Review', rows: review, widths: W },
                      { name: 'Complete Audit History', rows: audit, widths: [10, 14, 20, 20, 24, 40, 11, 50, 80, 60, 10] }],
             counts: { candidates: expectCand, review: expectReview, audit: audit.length - 1 } };
  }
  // returns { bytes, counts } after validating the read-back; throws on any problem (nothing is downloaded)
  function exportWorkbook(data, opts, meta, download) {
    const { sheets, counts } = buildSheets(data, opts, meta);
    const bytes = XL.buildXlsx(sheets);
    const back = XL.readXlsxRows(bytes);
    const n = s => (back[s] || []).length - 1;
    if (n('Research Candidates') !== counts.candidates || n('Needs Review') !== counts.review || n('Complete Audit History') !== counts.audit)
      throw new Error(`Export validation failed (rows written ${n('Research Candidates')}/${counts.candidates}). Nothing was saved.`);
    if (download) download(bytes);
    return { bytes, counts };
  }
  const API = { buildSheets, exportWorkbook, HEAD, LABEL };
  if (isNode) module.exports = API;
  root.GPC_EXPORT = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
