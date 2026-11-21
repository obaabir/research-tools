// ============================================================================
//  Prioritization — two independent axes, never merged silently.
//   A. Literature novelty  (from the screening class only)
//   B. Biological evidence (from expression summary statistics only, standardised WITHIN each cancer)
//  Priority tier = a transparent 2-D matrix of A × B. All weights/thresholds live in PRIORITY_DEFAULTS.
//  Not available from GEPIA2 summary tables (stated in every report): sample-level consistency, survival.
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const X = isNode ? require('./expr.js') : root.GPC_EXPR;

  const PRIORITY_DEFAULTS = {
    version: 1,
    weights: { effect: 0.5, significance: 0.5 },   // within-cancer percentiles of |log2FC| and -log10(adj p)
    floorTpm: 1,                                   // max(median tumor, normal) below this -> x floorPenalty
    floorPenalty: 0.4,
    normalQuality: { H: 1, M: 0.85, L: 0.6 },      // TCGA+GTEx / GTEx-only or tissue mismatch / < 10 normals
    significantQ: 0.05,                            // adj p above this -> evidence capped at Low
    bioHigh: 66, bioMedium: 33,                    // score cut-offs (0–100)
    matrix: {                                      // novelty -> bio level -> tier (1 = top)
      Novel:          { High: 1, Medium: 2, Low: 4 },
      'Under-studied': { High: 2, Medium: 3, Low: 4 },
      Uncertain:      { High: 3, Medium: 3, Low: 4 },
      Studied:        { High: 5, Medium: 5, Low: 5 }
    }
  };
  const NOVELTY = { NO_RELEVANT: 'Novel', MENTION_ONLY: 'Under-studied', UNCLEAR: 'Uncertain', RESEARCH_FOUND: 'Studied' };
  const TIER_LABEL = { 1: 'Tier 1 — top candidate', 2: 'Tier 2 — strong', 3: 'Tier 3 — review', 4: 'Tier 4 — low', 5: 'Not a candidate (already studied)' };

  // percentile rank (0..1) of each value inside its own list; ties share the average rank
  function percentiles(values) {
    const idx = values.map((v, i) => [v, i]).filter(x => x[0] != null && isFinite(x[0])).sort((a, b) => a[0] - b[0]);
    const out = values.map(() => null), n = idx.length;
    for (let i = 0; i < n;) {
      let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
      const p = n === 1 ? 1 : ((i + j) / 2) / (n - 1);
      for (let k = i; k <= j; k++) out[idx[k][1]] = p;
      i = j + 1;
    }
    return out;
  }
  const mlog = q => q == null ? null : -Math.log10(Math.max(q, 1e-300));

  // genes: rows of ONE cancer project ({symbol, tm, nm, fc, q, ...}); returns a parallel array of bio evidence
  function bioScores(genes, cancer, cfg) {
    cfg = { ...PRIORITY_DEFAULTS, ...cfg };
    const eff = percentiles(genes.map(g => g.fc == null ? null : Math.abs(g.fc)));
    const sig = percentiles(genes.map(g => mlog(g.q)));
    const info = X.cancerInfo(cancer);
    const nq = info ? cfg.normalQuality[info.conf] || cfg.normalQuality.L : cfg.normalQuality.L;
    return genes.map((g, i) => {
      const parts = [], missing = [];
      if (eff[i] == null) missing.push('log2FC'); if (sig[i] == null) missing.push('adjusted p');
      const e = eff[i] || 0, s = sig[i] || 0;
      let score = (cfg.weights.effect * e + cfg.weights.significance * s) / (cfg.weights.effect + cfg.weights.significance) * 100;
      const floorOk = g.tm == null || g.nm == null ? null : Math.max(g.tm, g.nm) >= cfg.floorTpm;
      if (floorOk === false) { score *= cfg.floorPenalty; parts.push(`expression below ${cfg.floorTpm} TPM`); }
      score *= nq;
      if (nq < 1) parts.push(info.conf === 'L' ? 'few normal samples' : 'GTEx-only / mismatched normals');
      let level = score >= cfg.bioHigh ? 'High' : score >= cfg.bioMedium ? 'Medium' : 'Low';
      if (g.q == null || g.q > cfg.significantQ) { level = 'Low'; parts.push(g.q == null ? 'no adjusted p' : `not significant (adj p ${g.q})`); }
      return { score: Math.round(score * 10) / 10, level, effectPct: eff[i], sigPct: sig[i], direction: g.fc == null ? null : g.fc > 0 ? 'up' : 'down',
               normalConf: info ? info.conf : 'L', notes: parts, missing };
    });
  }
  function noveltyOf(cls) { return NOVELTY[cls] || 'Not screened'; }
  function tierOf(novelty, level, cfg) {
    cfg = { ...PRIORITY_DEFAULTS, ...cfg };
    const row = cfg.matrix[novelty]; return row ? row[level] : null;
  }
  function explain(r) {
    const dir = r.bio.direction === 'up' ? 'higher' : 'lower';
    const nov = { Novel: 'no relevant research found', 'Under-studied': 'only mentioned in lists/tables', Uncertain: 'literature evidence unclear (needs review)', Studied: 'already researched' }[r.novelty] || 'not screened yet';
    return `${r.symbol} in ${r.cancer}: ${nov}; ${dir} in tumor (log2FC ${r.fc == null ? '—' : r.fc.toFixed(2)}, adj p ${r.q == null ? '—' : r.q.toExponential(1)}), ` +
           `effect-size percentile ${Math.round((r.bio.effectPct || 0) * 100)} and significance percentile ${Math.round((r.bio.sigPct || 0) * 100)} within ${r.cancer} (100 = strongest)` +
           (r.bio.notes.length ? ` — caution: ${r.bio.notes.join(', ')}` : '') + (r.multiCancer ? `; also a candidate in ${r.otherCancers.join(', ')}` : '') + '.';
  }
  // projects: [{ cancer, genes:[{key, symbol, geneId, tm, nm, fc, q, include, lowPriority, flags, cls}] }]
  function globalRanking(projects, cfg, opts) {
    cfg = { ...PRIORITY_DEFAULTS, ...cfg }; opts = opts || {};
    const rows = [], seen = new Set();
    projects.forEach(p => {
      const bio = bioScores(p.genes, p.cancer, cfg);
      p.genes.forEach((g, i) => {
        const k = p.cancer + '|' + g.key; if (seen.has(k)) return; seen.add(k);          // no duplicates
        const novelty = noveltyOf(g.cls);
        if (!opts.includeStudied && novelty === 'Studied') return;
        if (!opts.includeUnscreened && novelty === 'Not screened') return;
        if (!opts.includeFlagged && g.lowPriority && !g.include) return;
        rows.push({ cancer: p.cancer, key: g.key, symbol: g.symbol, geneId: g.geneId, tm: g.tm, nm: g.nm, fc: g.fc, q: g.q, cls: g.cls || null,
                    novelty, bio: bio[i], tier: tierOf(novelty, bio[i].level, cfg), flags: g.flags || [], lowPriority: !!g.lowPriority });
      });
    });
    const strongBy = {};
    rows.forEach(r => { if (r.bio.level !== 'Low' && r.tier && r.tier <= 3) (strongBy[r.symbol.toUpperCase()] = strongBy[r.symbol.toUpperCase()] || []).push(r.cancer); });
    rows.forEach(r => { const cs = strongBy[r.symbol.toUpperCase()] || []; r.otherCancers = cs.filter(c => c !== r.cancer); r.multiCancer = r.otherCancers.length > 0; r.why = explain(r); });
    rows.sort((a, b) => (a.tier || 9) - (b.tier || 9) || b.bio.score - a.bio.score || (a.q || 1) - (b.q || 1) || a.symbol.localeCompare(b.symbol));
    rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  }
  const LIMITATIONS = [
    'Prioritization is not proof of causation or clinical significance.',
    'Lack of literature is not evidence of biological importance; high expression is not novelty.',
    'Biological evidence uses GEPIA2 summary statistics only (median TPM, log2FC, adjusted p). Sample-level consistency and survival association were not available and are not scored.',
    'Effect size and significance are ranked within each cancer (percentiles), so cancers with different scales are comparable; raw TPM is never compared across cancers.',
    'Normal samples differ by cancer (TCGA matched, GTEx, or few); cancers with GTEx-only or < 10 normals are down-weighted.'
  ];
  const API = { PRIORITY_DEFAULTS, NOVELTY, TIER_LABEL, percentiles, bioScores, noveltyOf, tierOf, globalRanking, explain, LIMITATIONS };
  if (isNode) module.exports = API;
  root.GPC_PRIORITY = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
