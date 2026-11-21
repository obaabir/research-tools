// ============================================================================
//  Gene import (GEPIA2 Differential Genes "Download" file) + gene pre-filters (flag, never delete).
//  Pure functions — tested in node (tests/project-tests.js).
// ============================================================================
(function (root) {
  const FILTER_DEFAULTS = {
    expressionFloorTpm: 1,          // flag when BOTH tumor and normal median are below this
    flagNonCoding: true,            // lncRNA / pseudogene / antisense / small RNA -> low priority
    flagCloneIds: true              // RP11-…, AC012345.1 … -> "literature search not meaningful"
  };

  // ---------------- import ----------------
  const H = {
    symbol: /^gene\s*symbol$|^symbol$|^gene$/i,
    geneId: /^gene\s*id$|^ensembl|^gene_id$/i,
    tm: /median.*tumou?r|tumou?r.*median/i,
    nm: /median.*normal|normal.*median/i,
    fc: /log2.*fold|log2fc|^logfc$|log2\(fc\)/i,
    p: /^p[\s._-]?val(ue)?$|^pvalue$|^p$/i,
    q: /^adj[\s._-]?p|^q[\s._-]?val(ue)?$|^fdr$|^padj$/i
  };
  function splitLine(line, delim) {
    if (delim === '\t') return line.split('\t').map(x => x.trim().replace(/^"|"$/g, ''));
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim()); return out;
  }
  const num = s => { if (s == null || String(s).trim() === '' || /^(na|nan|-)$/i.test(String(s).trim())) return null; const v = Number(String(s).trim()); return isFinite(v) ? v : NaN; };

  // returns { rows, errors[], warnings[], duplicates[], columns, total }
  function parseDETable(text, opts) {
    opts = opts || {};
    const errors = [], warnings = [], duplicates = [];
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() && !/^#/.test(l));
    if (!lines.length) return { rows: [], errors: ['The file is empty.'], warnings, duplicates, columns: {}, total: 0 };
    const delim = lines[0].includes('\t') ? '\t' : ',';
    const head = splitLine(lines[0], delim);
    const col = {}; Object.keys(H).forEach(k => { col[k] = head.findIndex(h => H[k].test(h)); });
    const missing = ['symbol', 'fc', 'q'].filter(k => col[k] < 0);
    if (missing.length) {
      errors.push(`Missing column(s): ${missing.map(k => ({ symbol: 'Gene Symbol', fc: 'Log2(Fold Change)', q: 'adjp' })[k]).join(', ')}. Found: ${head.join(' | ')}. Use GEPIA2 → Differential Genes → List → Download.`);
      return { rows: [], errors, warnings, duplicates, columns: col, total: lines.length - 1 };
    }
    if (col.p < 0) warnings.push('No raw p-value column — GEPIA2 only provides the adjusted p (q). Raw p is stored as empty.');
    const seen = new Map(), rows = [];
    lines.slice(1).forEach((l, i) => {
      const c = splitLine(l, delim), line = i + 2;
      const symbol = (c[col.symbol] || '').trim();
      if (!symbol) { errors.push(`Line ${line}: empty gene symbol.`); return; }
      const r = { symbol, geneId: col.geneId >= 0 ? (c[col.geneId] || '').trim() : '', tm: col.tm >= 0 ? num(c[col.tm]) : null,
                  nm: col.nm >= 0 ? num(c[col.nm]) : null, fc: num(c[col.fc]), p: col.p >= 0 ? num(c[col.p]) : null, q: num(c[col.q]), line };
      const bad = ['tm', 'nm', 'fc', 'p', 'q'].filter(k => Number.isNaN(r[k]));
      if (bad.length) { errors.push(`Line ${line} (${symbol}): not a number in ${bad.join(', ')}.`); return; }
      if (r.q != null && (r.q < 0 || r.q > 1)) { errors.push(`Line ${line} (${symbol}): adjusted p ${r.q} is outside 0–1.`); return; }
      const key = (r.geneId ? r.geneId.split('.')[0] : r.symbol).toUpperCase();
      if (seen.has(key)) { duplicates.push({ symbol, line, firstLine: seen.get(key) }); return; }
      seen.set(key, line); rows.push(r);
    });
    const total = lines.length - 1;
    if (opts.declaredTotal != null && opts.declaredTotal !== '' && +opts.declaredTotal !== total)
      errors.push(`Row count mismatch: GEPIA2 shows ${opts.declaredTotal} genes but the file has ${total} data rows. Download the complete list again (not only the first page).`);
    return { rows, errors, warnings, duplicates, columns: col, total };
  }
  // params hash: same cancer + same analysis settings = same project dataset
  function paramsHash(p) {
    const s = [p.dataset || 'GEPIA2', p.method || 'ANOVA', p.fcCutoff, p.qCutoff, p.type || 'gene'].join('|');
    let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  const geneKey = r => (r.geneId ? r.geneId.split('.')[0] : r.symbol).toUpperCase();

  // ---------------- pre-filters ----------------
  const CLONE = /^(RP\d{1,2}-|CT[A-D]-|KB-|XXbac-|XX-|LL\d{2}NC|AC\d{6}\.\d+|AL\d{6}\.\d+|AP\d{6}\.\d+|AF\d{6}\.\d+|BX\d{6}\.\d+|Z\d{5}\.\d+|U\d{5}\.\d+|CH\d{2}-|hsa-mir)/i;
  function biotypeOf(symbol, hgncRec) {
    if (hgncRec && (hgncRec.lg || hgncRec.lt)) {
      const g = (hgncRec.lg || '').toLowerCase(), t = (hgncRec.lt || '').toLowerCase();
      if (/protein-coding/.test(g)) return { biotype: 'protein-coding', source: 'HGNC' };
      if (/pseudogene/.test(g)) return { biotype: 'pseudogene', source: 'HGNC' };
      if (/non-coding/.test(g)) return { biotype: /long non-coding/.test(t) ? 'lncRNA' : /antisense/.test(t) ? 'antisense' : t || 'non-coding RNA', source: 'HGNC' };
      return { biotype: t || g, source: 'HGNC' };
    }
    const s = symbol;
    if (CLONE.test(s)) return { biotype: 'clone-based ID', source: 'name pattern' };
    if (/^LINC\d+|^LINC-|-AS\d*$|-IT\d*$|-DT$|-OT\d*$|^MIR\d+HG$|^SNHG\d+/.test(s)) return { biotype: /-AS\d*$/.test(s) ? 'antisense' : 'lncRNA', source: 'name pattern' };
    if (/^MIR\d|^SNOR[AD]\d|^SCARNA|^RNU\d|^RNA5S|^Y_RNA|^U\d$/.test(s)) return { biotype: 'small RNA', source: 'name pattern' };
    // pseudogenes are NOT guessed from the name (AKAP12, CASP8, TP53 … would be false hits): load the HGNC file
    return { biotype: 'unknown (load HGNC file)', source: 'none' };
  }
  // returns { flags:[{code, reason}], biotype, biotypeSource, lowPriority }
  function flagGene(row, hgncRec, cfg) {
    cfg = { ...FILTER_DEFAULTS, ...cfg };
    const b = biotypeOf(row.symbol, hgncRec), flags = [];
    if (cfg.flagCloneIds && (CLONE.test(row.symbol) || b.biotype === 'clone-based ID'))
      flags.push({ code: 'clone', reason: 'Clone-based / unnamed ID (e.g. RP11-…, AC…): a literature search is not meaningful — papers use other names or none.' });
    if (cfg.flagNonCoding && /pseudogene|lncRNA|antisense|small RNA|non-coding/i.test(b.biotype))
      flags.push({ code: 'biotype', reason: `Biotype ${b.biotype} (${b.source}) — protein-coding genes are prioritised.` });
    const tm = row.tm, nm = row.nm;
    if (cfg.expressionFloorTpm > 0 && tm != null && nm != null && Math.max(tm, nm) < cfg.expressionFloorTpm)
      flags.push({ code: 'lowexpr', reason: `Low expression: median tumor ${tm} and normal ${nm} TPM are both below ${cfg.expressionFloorTpm} TPM.` });
    return { flags, biotype: b.biotype, biotypeSource: b.source, lowPriority: flags.length > 0 };
  }

  const API = { FILTER_DEFAULTS, parseDETable, paramsHash, geneKey, biotypeOf, flagGene, CLONE };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.GPC_GENES = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
