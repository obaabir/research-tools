// ============================================================================
//  Batch engine: builds the Scholar queries for each Gene x Cancer combination,
//  uses the cache, waits a random delay between live requests, stops on CAPTCHA/block,
//  saves progress after every combination (so a browser restart can resume).
//  All browser work is injected through `deps`, so the offline tests can fake it.
//
//  deps = {
//    rules,
//    geneInfo(gene)            -> Promise<{name, aliases[]} | null>      (from the HGNC file, optional)
//    cacheGet(q) / cacheSet(q, rec)                                      (normalised query -> Scholar record)
//    scholar(q)                -> Promise<{status:'ok',count,items} | {status:'blocked'} | {status:'error',error}>
//    sleep(ms), now(), random()
//    loadJob() / saveJob(job), getResult(key) / saveResult(result)
//    takeInbox()               -> Promise<string[]>   new "GENE|CANCER" keys added from the GEPIA page
//    shouldStop()              -> boolean             (Pause button)
//    log(msg)
//  }
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS;
  const CL = isNode ? require('./classify.js') : root.GPC_CLASSIFY;
  const PA = isNode ? require('./paper.js') : root.GPC_PAPER;
  const NC = isNode ? require('./ncbi.js') : root.GPC_NCBI;

  const normQ = q => String(q).trim().replace(/\s+/g, ' ');
  const quote = s => '"' + String(s).replace(/"/g, '') + '"';
  const comboKey = (gene, code) => `${gene}|${code}`;

  function cancerOr(code, rules) {
    const syn = CANCERS[code].synonyms.slice(0, rules.cancerSynonymsInQuery);
    return '(' + syn.map(quote).join(' OR ') + ')';
  }
  function geneQuery(gene) { return normQ(quote(gene)); }

  // max 3 queries: symbol, full name, aliases (each combined with the cancer names)
  function planQueries(gene, code, info, rules) {
    const co = cancerOr(code, rules);
    const plan = [{ kind: 'symbol', q: normQ(`${quote(gene)} ${co}`) }];
    if (rules.useFullNameQuery && info && info.name && info.name.trim().split(/\s+/).length >= 2) {
      plan.push({ kind: 'name', q: normQ(`${quote(info.name)} ${co}`) });
    }
    const aliases = CL.usableAliases(gene, info, rules);
    if (rules.useAliasQuery && aliases.length) {
      plan.push({ kind: 'alias', q: normQ(`(${aliases.map(quote).join(' OR ')}) ${co}`) });
    }
    return plan.slice(0, rules.maxQueriesPerCombo);
  }

  function createEngine(deps) {
    const rules = deps.rules;
    let lastLiveAt = 0;
    const stats = { live: 0, cached: 0 };

    async function waitTurn() {
      if (!lastLiveAt) return;                       // first request of this run
      const min = rules.delayMinSec * 1000, max = rules.delayMaxSec * 1000;
      const gap = min + deps.random() * Math.max(0, max - min);
      const wait = lastLiveAt + gap - deps.now();
      if (wait > 0) await deps.sleep(wait);
    }

    // one Scholar query: cache first, then live (with delay + retries for ordinary errors)
    async function fetchQuery(q) {
      const cached = await deps.cacheGet(q);
      if (cached && cached.status === 'ok') { stats.cached++; return { ...cached, cached: true }; }
      let rec = null;
      for (let attempt = 0; attempt <= rules.retriesOnError; attempt++) {
        if (deps.shouldStop()) return { status: 'stopped' };
        await waitTurn();
        if (deps.shouldStop()) return { status: 'stopped' };
        rec = await deps.scholar(q);
        lastLiveAt = deps.now();
        stats.live++;
        if (rec.status === 'ok') { await deps.cacheSet(q, rec); return rec; }
        if (rec.status === 'blocked') return rec;     // never retry a CAPTCHA/block: stop and tell the user
        deps.log(`Scholar error for ${q}: ${rec.error || 'unknown'} (attempt ${attempt + 1})`);
      }
      return rec;                                       // still an error after retries
    }

    // returns { result } | { blocked:true, q } | { stopped:true }
    // Pipeline for one Gene x Cancer:
    //   [verify] NCBI Gene->PubMed links (cached per gene) and PubMed cross-check (first, if configured)
    //   Scholar queries (max 3) -> candidates -> [verify] resolve to PubMed / read journal page -> score papers -> cell
    //   stops early once the evidence is strong enough.
    // returns { result } | { blocked:true, q } | { stopped:true }
    async function processCombo(gene, code) {
      const info = await deps.geneInfo(gene);
      const V = rules.verify || {};
      const verify = !!(V.enabled && deps.ncbi);
      const queries = [], cands = [];
      let geneLinks = null, enriched = 0;
      const extra = () => ({ geneLinks, hgnc: deps.hgncSet ? deps.hgncSet() : null });
      const evalNow = () => PA.classifyCell(gene, code, info, cands, queries, rules, extra());
      // verified mode stops on High confidence; Scholar-only can never be better than Medium
      const strong = cell => cell.cls === 'RESEARCH_FOUND' && (cell.confidence === 'High' || !verify);

      if (verify && V.geneLinks) { const gl = await deps.ncbi.geneLinks(gene); if (gl.status === 'ok') geneLinks = gl.pmids; }

      async function crossCheck() {
        const term = NC.crossCheckTerm(gene, code, info);
        const s = await deps.ncbi.esearch(term, V.crossCheckMax);
        if (s.status !== 'ok') { queries.push({ q: term, kind: 'pubmed', status: 'skipped', count: 0, error: 'PubMed cross-check unavailable: ' + s.error }); return; }
        queries.push({ q: term, kind: 'pubmed', status: 'ok', count: s.count });
        const f = await deps.ncbi.efetch(s.ids);
        f.papers.forEach(p => cands.push({ via: 'ncbi', it: { t: p.title, s: '', y: p.year, url: p.url }, pmid: p.pmid, pm: p,
                                           fetch: [{ source: 'PubMed', url: p.url, status: 'ok', note: 'found via NCBI cross-check' }] }));
      }

      async function enrich(list) {
        const room = Math.max(0, (V.enrichMaxPerCombo || 12) - enriched);
        const todo = list.slice(0, room);
        enriched += todo.length;
        if (!todo.length) return;
        if (V.ncbi) {
          const r = await deps.ncbi.resolve(todo.map(c => c.it));
          r.map.forEach((p, i) => { todo[i].pm = p; todo[i].pmid = p.pmid; todo[i].fetch.push({ source: 'PubMed', url: p.url, status: 'ok' }); });
          if (r.status !== 'ok') todo.forEach(c => { if (!c.pm) c.fetch.push({ source: 'PubMed', url: '', status: 'error', error: r.error }); });
        }
        if (V.journalPages && deps.journal) {
          for (const c of todo) {
            if (c.pm || !c.it.url || deps.shouldStop()) continue;
            const jm = await deps.journal.meta(c.it.url);
            c.jp = jm; c.jpUrl = c.it.url;
            c.fetch.push({ source: 'Journal', url: c.it.url, status: jm.status, error: jm.error || null });
            if (jm.status === 'ok' && jm.pmid && V.ncbi) {                  // the journal page names the PMID -> get the PubMed record
              const ef = await deps.ncbi.efetch([jm.pmid]);
              if (ef.papers[0]) { c.pm = ef.papers[0]; c.pmid = c.pm.pmid; c.fetch.push({ source: 'PubMed', url: c.pm.url, status: 'ok' }); }
            }
          }
        }
      }

      const finish = () => {
        const result = evalNow();
        result.checkedAt = new Date(deps.now()).toISOString();
        // raw inputs kept for re-classification from cache (zero new requests)
        result.cands = cands.map(c => ({ via: c.via, it: { t: (c.it.t || '').slice(0, 300), s: (c.it.s || '').slice(0, 600), y: c.it.y || '', url: c.it.url || '', src: (c.it.src || '').slice(0, 160) },
                                         pmid: c.pmid || '', jpUrl: c.jpUrl || '', fetch: c.fetch }));
        return { result };
      };

      if (verify && V.crossCheck && V.crossCheckFirst) {
        await crossCheck();
        if (strong(evalNow())) return finish();           // verified DIRECT already -> no Scholar request needed
      }

      let geneZero = false;
      if (rules.geneLevelPrecheck && code !== 'PAN') {      // pan-cancer mode = one search per gene, a precheck only adds a request
        const g = geneQuery(gene);
        const r0 = await fetchQuery(g);
        if (r0.status === 'stopped') return { stopped: true };
        if (r0.status === 'blocked') return { blocked: true, q: g };
        if (r0.status === 'ok' && r0.count === 0) geneZero = true;
      }

      for (const p of planQueries(gene, code, info, rules)) {
        let rec;
        if (p.kind === 'symbol' && geneZero) {
          // logically certain: "SYMBOL" alone has 0 results, so "SYMBOL" + cancer has 0 too (no request needed)
          rec = { status: 'ok', count: 0, items: [], inferred: `"${gene}" has 0 Google Scholar results overall (gene-level check), so it has 0 with this cancer too` };
        } else {
          rec = await fetchQuery(p.q);
          if (rec.status === 'stopped') return { stopped: true };
          if (rec.status === 'blocked') return { blocked: true, q: p.q };
        }
        queries.push({ q: p.q, kind: 'scholar', qkind: p.kind, status: rec.status, count: rec.count || 0, inferred: rec.inferred || null, error: rec.error || null });
        const fresh = (rec.items || []).slice(0, rules.topN).map(it => ({ via: 'scholar', it, pm: null, jp: null, fetch: [{ source: 'Scholar', url: it.url || '', status: 'ok' }] }));
        if (verify && fresh.length) await enrich(fresh);
        cands.push(...fresh);
        if (strong(evalNow())) break;                     // stop early: strong evidence established
      }
      if (verify && V.crossCheck && !V.crossCheckFirst) await crossCheck();
      return finish();
    }

    // Re-classify a stored result from cache only (after editing rules) — makes NO network request.
    async function reclassify(rec) {
      const info = await deps.geneInfo(rec.gene);
      const cands = [];
      for (const c of rec.cands || []) {
        const pm = c.pmid ? await deps.cacheGet('pm:' + c.pmid) : null;
        const jp = c.jpUrl ? await deps.cacheGet('jp:' + c.jpUrl) : null;
        cands.push({ ...c, pm, jp });
      }
      const gl = rules.verify && rules.verify.geneLinks ? await deps.cacheGet('gl:' + rec.gene) : null;
      const r = PA.classifyCell(rec.gene, rec.cancer, info, cands, rec.queries || [], rules,
                                { geneLinks: gl && gl.pmids, hgnc: deps.hgncSet ? deps.hgncSet() : null });
      return { ...r, cands: rec.cands, checkedAt: rec.checkedAt, reclassifiedAt: new Date(deps.now()).toISOString(), override: rec.override };
    }

    let reportedLive = 0, reportedCached = 0;
    function flushStats(job) {
      job.liveRequests = (job.liveRequests || 0) + (stats.live - reportedLive);
      job.cacheHits = (job.cacheHits || 0) + (stats.cached - reportedCached);
      reportedLive = stats.live;
      reportedCached = stats.cached;
    }

    // Runs the persistent job until done, paused or blocked.
    async function run() {
      const job = await deps.loadJob();
      job.state = 'running';
      job.msg = '';
      await deps.saveJob(job);
      while (true) {
        const add = await deps.takeInbox();
        if (add.length) {
          const have = new Set(job.combos);
          add.forEach(k => { if (!have.has(k)) { job.combos.push(k); have.add(k); } });
          await deps.saveJob(job);
        }
        if (deps.shouldStop()) { job.state = 'paused'; job.msg = 'Paused by you. Press Resume to continue.'; break; }
        if (job.pos >= job.combos.length) { job.state = 'done'; job.msg = 'All combinations checked.'; break; }

        const key = job.combos[job.pos];
        const [gene, code] = key.split('|');
        const existing = await deps.getResult(key);
        if (existing && !job.recheck) { job.pos++; await deps.saveJob(job); continue; }

        const out = await processCombo(gene, code);
        if (out.stopped) { job.state = 'paused'; job.msg = 'Paused by you. Press Resume to continue.'; break; }
        if (out.blocked) {
          job.state = 'blocked';
          job.msg = `Google Scholar asked for a CAPTCHA / blocked the request at ${key}. Progress is saved. Solve it in the Scholar tab yourself, then press Resume.`;
          job.blockedAt = key;
          break;                                        // nothing is saved for this combination
        }
        await deps.saveResult(out.result);
        job.pos++;
        job.done = (job.done || 0) + 1;
        flushStats(job);
        await deps.saveJob(job);
      }
      flushStats(job);
      await deps.saveJob(job);
      return job;
    }

    return { run, processCombo, reclassify, fetchQuery, stats };
  }

  const API = { createEngine, planQueries, cancerOr, geneQuery, normQ, comboKey };
  if (isNode) module.exports = API;
  else root.GPC_ENGINE = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
