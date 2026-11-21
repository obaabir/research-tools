// ============================================================================
//  Project store — one independent dashboard ("project") per cancer, append-only evidence history.
//  Backends: IndexedDB (extension) or in-memory (node tests). Same API.
//   tables: projects  {id}                       — cancer, name, params, paramsHash, imports[], archived
//           genes     {pid|GENEKEY}              — expression values (+ previous versions), flags, latest screening
//           screens   {pid|GENEKEY|ts|seq}       — every screening event, never overwritten
//           changes   {pid|ts|seq}               — classification change log (auto + manual)
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS;
  const G = isNode ? require('./genes.js') : root.GPC_GENES;
  const CODES = Object.keys(CANCERS).filter(c => !CANCERS[c].pseudo);   // 33 TCGA codes; PAN is NOT a cancer
  const TABLES = ['projects', 'genes', 'screens', 'changes'];

  function memoryBackend() {
    const t = {}; TABLES.forEach(n => { t[n] = new Map(); });
    const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    return {
      get: async (tb, k) => clone(t[tb].get(k)),
      put: async (tb, k, v) => { t[tb].set(k, clone(v)); },
      del: async (tb, k) => { t[tb].delete(k); },
      list: async (tb, prefix) => [...t[tb].entries()].filter(([k]) => !prefix || k.startsWith(prefix)).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([, v]) => clone(v)),
      putMany: async (tb, items) => { items.forEach(([k, v]) => t[tb].set(k, clone(v))); }
    };
  }
  function idbBackend(name) {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open(name || 'gpc-projects', 1);
      r.onupgradeneeded = () => TABLES.forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (tb, mode, fn) => { const db = await open(); return new Promise((res, rej) => {
      const t = db.transaction(tb, mode), s = t.objectStore(tb); let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('transaction aborted'));
    }); };
    return {
      get: (tb, k) => tx(tb, 'readonly', s => s.get(k)),
      put: (tb, k, v) => tx(tb, 'readwrite', s => s.put(v, k)),
      del: (tb, k) => tx(tb, 'readwrite', s => s.delete(k)),
      list: (tb, prefix) => tx(tb, 'readonly', s => s.getAll(prefix ? IDBKeyRange.bound(prefix, prefix + '￿') : undefined)),
      putMany: (tb, items) => tx(tb, 'readwrite', s => { items.forEach(([k, v]) => s.put(v, k)); return null; })   // one transaction = atomic
    };
  }

  function createStore(backend, deps) {
    deps = deps || {};
    const now = deps.now || (() => Date.now());
    let seq = 0;
    const iso = () => new Date(now()).toISOString();
    const stamp = () => String(now()).padStart(15, '0') + '|' + String(seq++).padStart(6, '0');
    const uid = () => now().toString(36) + Math.random().toString(36).slice(2, 7);

    async function listProjects(opts) {
      const all = await backend.list('projects');
      return all.filter(p => !p.deleted && (opts && opts.includeArchived ? true : !p.archived));
    }
    async function createProject({ cancer, name, params, searchType }) {
      const code = String(cancer || '').trim().toUpperCase();
      if (code === 'PAN') throw new Error('"PAN" is a search type (pan-cancer), not one of the 33 cancers. Pick a TCGA cancer code.');
      if (!CODES.includes(code)) throw new Error(`Unknown cancer code "${cancer}". Use one of the 33 TCGA codes (ACC … UVM).`);
      const p = { dataset: 'GEPIA2', method: 'ANOVA', fcCutoff: 1, qCutoff: 0.01, type: 'gene', ...params };
      const hash = G.paramsHash(p);
      const existing = (await listProjects({ includeArchived: true })).find(x => x.cancer === code && x.paramsHash === hash);
      if (existing) return { project: existing, existed: true };
      const proj = { id: uid(), cancer: code, cancerName: CANCERS[code].name, name: name || `${code} — ${CANCERS[code].name}`, params: p, paramsHash: hash,
                     searchType: searchType || 'cancer', created: iso(), updated: iso(), imports: [], archived: false };
      await backend.put('projects', proj.id, proj);
      return { project: proj, existed: false };
    }
    const getProject = id => backend.get('projects', id);
    async function updateProject(id, patch) { const p = await getProject(id); Object.assign(p, patch, { updated: iso() }); await backend.put('projects', id, p); return p; }

    // import: new version; rows de-duplicated by gene key; values that changed keep their previous version
    async function importGenes(pid, parsed, opts) {
      opts = opts || {};
      const p = await getProject(pid); if (!p) throw new Error('Project not found');
      if (parsed.errors && parsed.errors.length && !opts.allowErrors) throw new Error('Import refused: ' + parsed.errors.slice(0, 3).join(' '));
      const version = (p.imports.length ? p.imports[p.imports.length - 1].version : 0) + 1;
      const at = iso(), existing = new Map((await backend.list('genes', pid + '|')).map(g => [g.key, g]));
      let added = 0, updated = 0, unchanged = 0; const items = [];
      parsed.rows.forEach((r, i) => {
        const key = G.geneKey(r), k = pid + '|' + key;
        const hg = opts.hgnc && opts.hgnc.map ? opts.hgnc.map[r.symbol] : null;
        const fl = G.flagGene(r, hg, opts.filters);
        const values = { tm: r.tm, nm: r.nm, fc: r.fc, p: r.p, q: r.q };
        const old = existing.get(key);
        if (!old) { added++; items.push([k, { key, pid, cancer: p.cancer, symbol: r.symbol, geneId: r.geneId, order: i, ...values, version, importedAt: at,
                                             source: opts.source || 'GEPIA2 download', flags: fl.flags, biotype: fl.biotype, biotypeSource: fl.biotypeSource,
                                             lowPriority: fl.lowPriority, include: !fl.lowPriority, latest: null, prev: [] }]); return; }
        const same = ['tm', 'nm', 'fc', 'p', 'q'].every(f => old[f] === values[f]);
        if (same) { unchanged++; items.push([k, { ...old, order: i, flags: fl.flags, biotype: fl.biotype, biotypeSource: fl.biotypeSource, lowPriority: fl.lowPriority }]); return; }
        updated++;
        items.push([k, { ...old, ...values, order: i, version, importedAt: at, prev: [...(old.prev || []), { version: old.version, at: old.importedAt, tm: old.tm, nm: old.nm, fc: old.fc, p: old.p, q: old.q }],
                         flags: fl.flags, biotype: fl.biotype, biotypeSource: fl.biotypeSource, lowPriority: fl.lowPriority }]);
      });
      await backend.putMany('genes', items);                                   // atomic on IndexedDB
      const declared = opts.declaredTotal != null && opts.declaredTotal !== '' ? +opts.declaredTotal : null;
      const imp = { version, at, source: opts.source || 'GEPIA2 download', rows: parsed.rows.length, fileRows: parsed.total, duplicates: (parsed.duplicates || []).length,
                    declaredTotal: declared, complete: declared == null ? null : declared === parsed.total, added, updated, unchanged };
      p.imports.push(imp); p.updated = at; await backend.put('projects', pid, p);
      return imp;
    }
    const listGenes = pid => backend.list('genes', pid + '|').then(a => a.sort((x, y) => x.order - y.order));
    const getGene = (pid, key) => backend.get('genes', pid + '|' + key);
    async function setInclude(pid, key, include) { const g = await getGene(pid, key); g.include = !!include; await backend.put('genes', pid + '|' + key, g); return g; }

    // screening: append-only; gene.latest points at the newest; class changes are logged
    async function recordScreen(pid, key, result, meta) {
      const g = await getGene(pid, key); if (!g) throw new Error('Gene not in project: ' + key);
      const at = result.checkedAt || iso();
      const cut = (v, n) => v ? String(v).slice(0, n) : '';
      const papers = (result.papers || []).map(x => ({ title: cut(x.title, 300), year: x.year || '', label: x.label, url: x.url || '', scholarUrl: x.scholarUrl || '', pmid: x.pmid || '', doi: x.doi || '',
        journal: cut(x.journal, 80), level: x.level || '', why: cut(x.why, 300), excerpt: cut(x.excerpt || x.snippet, 500), excluded: x.excluded || null, signals: (x.signals || []).slice(0, 12) }));
      const paperIds = new Set(papers.map(x => x.pmid || (x.title || '').toLowerCase().slice(0, 80)));
      const prevPapers = new Set(g.latest ? g.latest.paperIds : []);
      const newPapers = g.latest ? [...paperIds].filter(x => !prevPapers.has(x)) : [];
      const sk = pid + '|' + key + '|' + stamp();
      const screen = { id: sk, pid, key, symbol: g.symbol, cancer: g.cancer, at, cls: result.cls, confidence: result.confidence || null, rule: result.rule || null,
                       reason: result.reason || '', queries: result.queries || [], papers, counts: result.counts || null, trace: (result.trace || []).slice(0, 30), mode: result.mode || '', rulesVersion: (meta && meta.rulesVersion) || null, searchType: (meta && meta.searchType) || 'cancer', newPapers };
      await backend.put('screens', sk, screen);
      const from = g.override ? g.override.cls : g.latest ? g.latest.cls : null;
      g.latest = { cls: result.cls, confidence: screen.confidence, at, screenId: sk, paperIds: [...paperIds], newPapers: newPapers.length };
      await backend.put('genes', pid + '|' + key, g);
      const to = g.override ? g.override.cls : result.cls;
      if (from !== to || (!g.override && from === null)) await logChange(pid, key, g.symbol, from, to, from === null ? 'first screening' : `re-analysis${newPapers.length ? ` (${newPapers.length} new paper(s))` : ''}`);
      return { screen, changed: from !== null && from !== to, newPapers: newPapers.length };
    }
    async function logChange(pid, key, symbol, from, to, reason) {
      const id = pid + '|' + stamp();
      await backend.put('changes', id, { id, pid, key, symbol, at: iso(), from, to, reason });
    }
    async function setOverride(pid, key, cls, note) {
      const g = await getGene(pid, key);
      const from = g.override ? g.override.cls : g.latest ? g.latest.cls : null;
      g.override = cls ? { cls, note: note || '', at: iso() } : null;
      await backend.put('genes', pid + '|' + key, g);
      await logChange(pid, key, g.symbol, from, cls || (g.latest && g.latest.cls) || null, cls ? 'manual decision: ' + (note || '') : 'manual decision removed');
      return g;
    }
    const effective = g => g.override ? g.override.cls : g.latest ? g.latest.cls : null;
    const screensOf = (pid, key) => backend.list('screens', pid + '|' + key + '|');
    const changesOf = pid => backend.list('changes', pid + '|');

    async function archiveProject(id, archived) { return updateProject(id, { archived: archived !== false }); }
    // manual delete (the UI confirms first). History (screens/changes) is kept unless purgeHistory is chosen.
    async function deleteProject(id, opts) {
      const genes = await backend.list('genes', id + '|');
      for (const g of genes) await backend.del('genes', id + '|' + g.key);
      if (opts && opts.purgeHistory) {
        for (const s of await backend.list('screens', id + '|')) await backend.del('screens', s.id);
        for (const c of await backend.list('changes', id + '|')) await backend.del('changes', c.id);
        await backend.del('projects', id);
      } else await updateProject(id, { deleted: iso() });
    }
    // augment(project, genes) -> genes: lets the page merge results checked elsewhere (the Research section)
    async function overview(augment) {
      const out = [];
      for (const p of await listProjects({ includeArchived: true })) {
        let genes = await listGenes(p.id);
        if (augment) genes = await augment(p, genes);
        const c = { RESEARCH_FOUND: 0, MENTION_ONLY: 0, NO_RELEVANT: 0, UNCLEAR: 0 };
        let screened = 0, flagged = 0, included = 0, inclScreened = 0, last = null;
        genes.forEach(g => { const e = effective(g); if (e) { c[e]++; screened++; } if (g.lowPriority) flagged++; if (g.include) { included++; if (e) inclScreened++; }
                             if (g.latest && (!last || g.latest.at > last)) last = g.latest.at; });
        // progress counts only genes selected for screening (flagged genes skipped by default are not "missing")
        const status = !genes.length ? 'empty' : inclScreened >= included ? 'completed' : screened ? 'incomplete' : 'not started';
        const progress = included ? Math.round(inclScreened / included * 1000) / 10 : 0;   // one decimal: 12 of 3789 = 0.3 %
        out.push({ id: p.id, cancer: p.cancer, cancerName: p.cancerName, name: p.name, archived: p.archived, genes: genes.length, included, inclScreened, screened, flagged, counts: c, lastAnalysis: last, status, progress });
      }
      return out;
    }
    return { listProjects, createProject, getProject, updateProject, importGenes, listGenes, getGene, setInclude, recordScreen, setOverride, effective,
             screensOf, changesOf, archiveProject, deleteProject, overview, logChange };
  }

  const API = { createStore, memoryBackend, idbBackend, CODES };
  if (isNode) module.exports = API;
  root.GPC_STORE = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
