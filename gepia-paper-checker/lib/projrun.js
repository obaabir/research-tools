// ============================================================================
//  Project screening runner: screens the included genes of one cancer project through the literature engine
//  and appends every result to the project store. Resumable by construction (a gene with a stored screening
//  is skipped unless re-analysis is asked for). Stops on CAPTCHA / pause without saving a result for that gene.
// ============================================================================
(function (root) {
  // Tier 1 = NCBI E-utilities (PubMed cross-check first, Gene<->PubMed links, abstracts/MeSH/keywords/retractions);
  // Tier 2 = Google Scholar, only when Tier 1 did not already give verified strong evidence (engine stops early).
  function tieredRules(base, opts) {
    const r = JSON.parse(JSON.stringify(base));
    opts = opts || {};
    r.mode = 'cancer';
    r.maxQueriesPerCombo = Math.min(3, r.maxQueriesPerCombo || 3);
    r.topN = Math.min(10, r.topN || 10);
    r.verify = { ...r.verify, enabled: opts.tier1 !== false, ncbi: true, crossCheck: true, crossCheckFirst: true, geneLinks: true,
                 journalPages: !!opts.journalPages };
    return r;
  }
  // job = { pid, recheck:bool, startedAt, done, skipped }
  // deps: { store, processCombo(symbol, code), shouldStop(), progress(info), rulesVersion }
  async function runProject(job, deps) {
    const p = await deps.store.getProject(job.pid);
    if (!p) throw new Error('Project not found');
    const genes = (await deps.store.listGenes(job.pid)).filter(g => g.include);
    const todo = genes.filter(g => job.recheck ? !(g.latest && job.startedAt && g.latest.at >= job.startedAt) : !g.latest);
    let done = 0;
    for (const g of todo) {
      if (deps.shouldStop()) return { state: 'paused', done, left: todo.length - done };
      deps.progress && deps.progress({ gene: g.symbol, done, of: todo.length, total: genes.length });
      const out = await deps.processCombo(g.symbol, p.cancer);
      if (out.stopped) return { state: 'paused', done, left: todo.length - done };
      if (out.blocked) return { state: 'blocked', done, left: todo.length - done, at: g.symbol, q: out.q };
      await deps.store.recordScreen(job.pid, g.key, out.result, { rulesVersion: deps.rulesVersion, searchType: 'cancer' });
      done++;
    }
    return { state: 'done', done, left: 0 };
  }
  const API = { tieredRules, runProject };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.GPC_PROJRUN = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
