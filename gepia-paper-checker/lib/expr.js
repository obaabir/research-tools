// ============================================================================
//  Expression Impact — tumor vs normal expression per gene x cancer, from GEPIA2's OWN results.
//
//  Data route (tested 2026-11-20): GEPIA2's public page endpoints, read as data (never chart images):
//   * differential_genes.php  one request per cancer -> GEPIA2's ANOVA (or LIMMA) table for every gene with
//                             |log2FC| >= 1: tumor median, normal median, log2FC, adjusted p (q).
//                             The server never returns genes with |log2FC| < 1, even with fccutoff=0.
//   * barplot.php             one request per gene -> tumor / normal median TPM in the 31 cancers that have normals.
//   * call_gene_info.php      only for symbols not found in any table -> alias -> official symbol, or "unknown".
//  log2FC = log2(median tumor TPM + 1) - log2(median normal TPM + 1)   (checked: NPTX2/COAD gives GEPIA's -1.427).
//  Normals = TCGA adjacent normal + GTEx normal tissue (GEPIA2 "match TCGA normal and GTEx data").
//  Pure logic + an injectable fetcher, so everything runs in node tests with fixtures.
// ============================================================================
(function (root) {
  const DEFAULTS = {
    fc: 1,            // |log2FC| cutoff (GEPIA2 default 1; the GEPIA2 server cannot give q below 1)
    q: 0.01,          // q-value cutoff (GEPIA2 default 0.01)
    method: 'ANOVA',  // ANOVA (GEPIA2 default) or LIMMA
    panMin: 5,        // >= this many cancers, all one direction -> pan-up / pan-down
    specificMax: 2,   // 1..this many significant cancers -> cancer-specific
    gapFc: 2,         // research-gap view: |log2FC| at least this
    delayMinSec: 1.5, delayMaxSec: 3, retries: 2, timeoutSec: 45
  };

  // GEPIA2 "Dataset Sources -> Tissue Samples" (read 2026-11-20). tN = TCGA normal, gN = GTEx normal, gT = GTEx tissue.
  const SAMPLES = {
    ACC: [77, 0, 128, 'Adrenal Gland'], BLCA: [404, 19, 9, 'Bladder'], BRCA: [1085, 112, 179, 'Breast'],
    CESC: [306, 3, 10, 'Cervix Uteri'], CHOL: [36, 9, 0, ''], COAD: [275, 41, 308, 'Colon'], DLBC: [47, 0, 337, 'Blood'],
    ESCA: [182, 13, 273, 'Esophagus'], GBM: [163, 0, 207, 'Brain'], HNSC: [519, 44, 0, ''], KICH: [66, 25, 28, 'Kidney'],
    KIRC: [523, 72, 28, 'Kidney'], KIRP: [286, 32, 28, 'Kidney'], LAML: [173, 0, 70, 'Bone Marrow'], LGG: [518, 0, 207, 'Brain'],
    LIHC: [369, 50, 110, 'Liver'], LUAD: [483, 59, 288, 'Lung'], LUSC: [486, 50, 288, 'Lung'], MESO: [87, 0, 0, ''],
    OV: [426, 0, 88, 'Ovary'], PAAD: [179, 4, 167, 'Pancreas'], PCPG: [182, 3, 0, ''], PRAD: [492, 52, 100, 'Prostate'],
    READ: [92, 10, 308, 'Colon'], SARC: [262, 2, 0, ''], SKCM: [461, 1, 557, 'Skin'], STAD: [408, 36, 175, 'Stomach'],
    TGCT: [137, 0, 165, 'Testis'], THCA: [512, 59, 278, 'Thyroid'], THYM: [118, 2, 337, 'Blood'], UCEC: [174, 13, 78, 'Uterus'],
    UCS: [57, 0, 78, 'Uterus'], UVM: [79, 0, 0, '']
  };
  const CODES = Object.keys(SAMPLES);
  const MISMATCH = { DLBC: 'GTEx normal is whole blood', THYM: 'GTEx normal is whole blood, not thymus' };

  function cancerInfo(code) {
    const s = SAMPLES[code]; if (!s) return null;
    const [nT, tN, gN, gT] = s, nN = tN + gN;
    const source = !nN ? 'none' : tN && gN ? 'both' : tN ? 'TCGA' : 'GTEx';
    const warnings = [];
    if (!nN) warnings.push('No normal samples in GEPIA2 — cannot compare');
    else {
      if (nN < 10) warnings.push(`Only ${nN} normal samples`);
      if (source === 'GTEx') warnings.push('Normals are GTEx only (no TCGA matched normals) — batch differences possible');
      if (source === 'TCGA' && tN < 10) warnings.push('Few TCGA normals and no GTEx tissue');
      if (tN > 0 && tN < 5 && gN) warnings.push(`Only ${tN} TCGA matched normal(s); mostly GTEx`);
      if (MISMATCH[code]) warnings.push(MISMATCH[code]);
    }
    const conf = !nN ? '' : nN < 10 ? 'L' : (source === 'GTEx' || MISMATCH[code] || (tN < 5 && gN)) ? 'M' : 'H';   // < 5 TCGA normals = effectively GTEx-only
    return { code, nTumor: nT, nNormal: nN, nTcgaNormal: tN, nGtexNormal: gN, gtexTissue: gT, source, warnings, conf };
  }
  const hasNormal = code => !!(SAMPLES[code] && SAMPLES[code][1] + SAMPLES[code][2]);
  const COMPARABLE = CODES.filter(hasNormal);   // 31 (no MESO, UVM)

  // ---------------- parsers (GEPIA2 responses) ----------------
  const num = s => { const v = parseFloat(String(s).trim()); return isFinite(v) ? v : null; };
  // differential_genes.php -> {"output":"<table>...<tr><td><a ... jump('SYM')>SYM</a></td> <td>ENSG</td> <td>tm</td> <td>nm</td> <td>fc</td> <td>q</td></tr>"}
  function parseDE(text) {
    let html = text;
    try { const j = JSON.parse(text); html = j.output || ''; } catch (e) { /* raw html */ }
    const rows = {};
    const re = /jump\('([^']+)'\)[\s\S]*?<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g;
    let m, n = 0;
    while ((m = re.exec(html))) { rows[m[1]] = [num(m[3]), num(m[4]), num(m[5]), num(m[6])]; n++; }
    return { rows, count: n };
  }
  // also accepts GEPIA's Download TSV (Gene Symbol, Gene ID, Median(Tumor), Median(Normal), Log2FC, adjp)
  function parseDETsv(text) {
    const rows = {}; let n = 0;
    text.split(/\r?\n/).slice(1).forEach(l => { const c = l.split('\t'); if (c.length >= 6 && c[0]) { rows[c[0]] = [num(c[2]), num(c[3]), num(c[4]), num(c[5])]; n++; } });
    return { rows, count: n };
  }
  function parseBar(text) {
    const arr = name => { const m = text.match(new RegExp('var ' + name + '=(\\[[^\\]]*\\])')); try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; } };
    const t = arr('t'), n = arr('n'), types = arr('types');
    if (!t || !n || !types || t.length !== types.length || n.length !== types.length) return null;
    const out = {}; types.forEach((c, i) => { out[c] = [num(t[i]), num(n[i])]; });
    return { medians: out, allZero: t.every(v => +v === 0) && n.every(v => +v === 0) };
  }
  function parseInfo(text) {
    try { const j = JSON.parse(text); return { symbol: (j.symbol || '').trim(), ensembl: (j.ensembl || '').trim(), alias: j.alias && j.alias !== '-' ? j.alias : '', name: j.description && j.description !== '-' ? j.description : '' }; }
    catch (e) { return null; }
  }
  const log2fc = (tm, nm) => Math.log2(tm + 1) - Math.log2(nm + 1);
  const round = (v, d) => v == null ? null : Math.round(v * 10 ** d) / 10 ** d;

  // ---------------- per cell ----------------
  // raw cell stored in a run: [tumorMedian, normalMedian, log2FC, q | null, src]  src: 'de' (GEPIA table) | 'bar' (|FC|<1 / medians only)
  function rawCell(sym, code, deRows, bar) {
    if (!hasNormal(code)) return null;
    const d = deRows && deRows[sym];
    if (d) return [d[0], d[1], d[2], d[3], 'de'];
    const b = bar && bar.medians && bar.medians[code];
    // deRows === null: GEPIA2 table for this cancer could not be downloaded -> medians only, no significance call ('nt')
    if (b && b[0] != null && b[1] != null) return [b[0], b[1], round(log2fc(b[0], b[1]), 3), null, deRows === null ? 'nt' : 'bar'];
    return null;
  }
  // status: U = higher in tumor, D = lower in tumor, N = not significant, X = no normals, '?' = no data / no GEPIA2 table
  function status(raw, code, th) {
    if (!hasNormal(code)) return 'X';
    if (!raw || raw[4] === 'nt') return '?';
    const fc = raw[2], q = raw[3];
    if (q == null || fc == null) return 'N';                 // GEPIA2 lists every |FC|>=1 gene, so absent = |FC|<1
    if (q <= th.q && Math.abs(fc) >= th.fc) return fc > 0 ? 'U' : 'D';
    return 'N';
  }
  function cellNotes(raw, code) {
    const notes = [];
    if (raw && raw[4] === 'nt') notes.push('GEPIA2 returned no differential-expression table for this cancer (seen on 2026-11-20/21 for CHOL, PCPG, SARC; its own profile chart leaves them uncoloured too) — medians only, no significance call.');
    if (raw && raw[4] === 'bar') {
      notes.push('Not in GEPIA2 table (|log2FC| < 1) — no q-value from GEPIA2');
      if (Math.abs(raw[2]) >= 1) notes.push('Medians suggest |log2FC| ≥ 1 but GEPIA2 did not list it — check on GEPIA2');
    }
    return notes;
  }

  // ---------------- per gene ----------------
  function geneSummary(cells, th) {   // cells: {code: raw}
    th = { ...DEFAULTS, ...th };
    let up = 0, down = 0, tested = 0, sumAbs = 0; const sig = [];
    COMPARABLE.forEach(c => {
      const raw = cells[c]; if (!raw) return; tested++;
      const s = status(raw, c, th);
      if (s === 'U' || s === 'D') { s === 'U' ? up++ : down++; sumAbs += Math.abs(raw[2]); sig.push({ code: c, fc: raw[2], q: raw[3], s }); }
    });
    sig.sort((a, b) => Math.abs(b.fc) - Math.abs(a.fc));
    const n = up + down;
    let pattern = 'none';
    if (n) {
      if (up && down) pattern = 'mixed';
      else if (n <= th.specificMax) pattern = 'specific';
      else if (n >= th.panMin) pattern = up ? 'pan-up' : 'pan-down';
      else pattern = up ? 'recurrent-up' : 'recurrent-down';
    }
    return { up, down, total: n, tested, meanAbsFc: n ? round(sumAbs / n, 3) : 0, maxAbsFc: n ? round(Math.abs(sig[0].fc), 3) : 0,
             top: sig.slice(0, 3).map(x => x.code), pattern };
  }
  const PATTERN_LABEL = { 'pan-up': 'Pan-cancer up', 'pan-down': 'Pan-cancer down', mixed: 'Mixed (up in some, down in others)',
    specific: 'Cancer-specific', 'recurrent-up': 'Up in several cancers', 'recurrent-down': 'Down in several cancers', none: 'No significant change' };

  // ---------------- rankings ----------------
  function rankings(data, th) {   // data: {gene: {code: raw}}
    const genes = Object.keys(data).map(g => ({ gene: g, ...geneSummary(data[g], th) }));
    const byCount = [...genes].sort((a, b) => b.total - a.total || b.meanAbsFc - a.meanAbsFc || a.gene.localeCompare(b.gene));
    const byEffect = [...genes].sort((a, b) => b.meanAbsFc - a.meanAbsFc || b.total - a.total || a.gene.localeCompare(b.gene));
    const cancers = COMPARABLE.map(c => {
      let up = 0, down = 0;
      genes.forEach(g => { const s = status(data[g.gene][c], c, th); if (s === 'U') up++; else if (s === 'D') down++; });
      return { code: c, up, down, total: up + down };
    }).sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
    return { byCount, byEffect, cancers };
  }
  function cancerView(data, code, th) {
    return Object.keys(data).map(g => { const raw = data[g][code]; return { gene: g, raw, s: status(raw, code, th) }; })
      .sort((a, b) => (a.s === 'U' || a.s === 'D' ? 0 : 1) - (b.s === 'U' || b.s === 'D' ? 0 : 1) ||
                      Math.abs((b.raw || [])[2] || 0) - Math.abs((a.raw || [])[2] || 0));
  }

  // ---------------- research gap ----------------
  // research(gene, code) -> 'R' | 'M' | 'N' | 'U' | null  (letters of the research tool; PAN result applies to every cancer)
  function researchGap(data, research, th) {
    th = { ...DEFAULTS, ...th };
    const out = [];
    Object.keys(data).forEach(g => COMPARABLE.forEach(c => {
      const raw = data[g][c], s = status(raw, c, th);
      if (s !== 'U' && s !== 'D' || Math.abs(raw[2]) < th.gapFc) return;
      const r = research(g, c);
      if (r !== 'N' && r !== 'M') return;
      const info = cancerInfo(c);
      out.push({ gene: g, code: c, research: r, s, fc: raw[2], q: raw[3], conf: info.conf, warnings: info.warnings });
    }));
    const cw = { H: 3, M: 2, L: 1 };
    return out.sort((a, b) => cw[b.conf] - cw[a.conf] || Math.abs(b.fc) - Math.abs(a.fc) || a.q - b.q);
  }

  // ---------------- runs & gene sets (pure helpers; storage is done by the page) ----------------
  function parseGeneList(text) {
    const seen = new Set(), out = [];
    String(text || '').split(/[\s,;]+/).map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean).forEach(g => {
      const k = g.toUpperCase(); if (!seen.has(k)) { seen.add(k); out.push(g); }
    });
    return out;
  }
  function compareRuns(a, b, thA, thB) {
    const genes = [...new Set([...Object.keys(a.data || {}), ...Object.keys(b.data || {})])].sort();
    const rows = [];
    let changed = 0;
    genes.forEach(g => {
      const da = a.data[g], db = b.data[g];
      const sa = da ? geneSummary(da, thA) : null, sb = db ? geneSummary(db, thB) : null;
      const diffs = [];
      if (da && db) COMPARABLE.forEach(c => { const x = status(da[c], c, thA), y = status(db[c], c, thB); if (x !== y) diffs.push({ code: c, a: x, b: y }); });
      if (!da || !db || diffs.length) changed++;
      rows.push({ gene: g, inA: !!da, inB: !!db, a: sa, b: sb, diffs });
    });
    return { rows, changed, onlyA: rows.filter(r => r.inA && !r.inB).length, onlyB: rows.filter(r => !r.inA && r.inB).length };
  }
  function splitGenes(genes, size) { const out = []; for (let i = 0; i < genes.length; i += size) out.push(genes.slice(i, i + size)); return out; }
  function mergeGenes(lists) { return parseGeneList(lists.flat().join(' ')); }
  function removeGenes(genes, drop) { const d = new Set(drop.map(x => x.toUpperCase())); return genes.filter(g => !d.has(g.toUpperCase())); }
  // soft delete: mark, keep the data; undo clears the mark. purge only after the undo window.
  function softDelete(list, id, now) { return list.map(r => r.id === id ? { ...r, deletedAt: now } : r); }
  function undoDelete(list, id) { return list.map(r => { if (r.id !== id) return r; const c = { ...r }; delete c.deletedAt; return c; }); }

  // ---------------- fetcher (polite, cached; deps injected) ----------------
  // deps: { http(url) -> {status, text}, sleep(ms), rand(), now(), cacheGet(key), cacheSet(key, val), base, log }
  function createFetcher(deps, opts) {
    const o = { ...DEFAULTS, ...opts };
    const base = deps.base || 'http://gepia2.cancer-pku.cn/assets/PHP2/';
    let lastLive = null, requests = 0, cacheHits = 0;
    async function polite() {
      const wait = (o.delayMinSec + deps.rand() * (o.delayMaxSec - o.delayMinSec)) * 1000;
      const since = deps.now() - lastLive;
      if (lastLive !== null && since < wait) await deps.sleep(wait - since);
    }
    async function live(url) {
      let err;
      for (let a = 0; a <= o.retries; a++) {
        await polite();
        lastLive = deps.now(); requests++;
        let r;
        try { r = await deps.http(url); } catch (e) { err = e; if (deps.log) deps.log('network error, retrying: ' + e.message); await deps.sleep(4000 * (a + 1)); continue; }
        if (r.status === 403 || r.status === 429 || r.status === 401) { const e = new Error(`GEPIA2 refused the request (HTTP ${r.status}). Stopped — try again later.`); e.blocked = true; throw e; }
        if (r.status >= 500) { err = new Error('HTTP ' + r.status); await deps.sleep(4000 * (a + 1)); continue; }
        if (r.status !== 200) throw new Error('HTTP ' + r.status);
        return r.text;
      }
      throw err || new Error('request failed');
    }
    async function cached(key, url, parse, valid) {
      const hit = await deps.cacheGet(key);
      if (hit) { cacheHits++; return hit; }
      const text = await live(url);
      const val = parse(text);
      if (!valid(val)) throw new Error('Unexpected GEPIA2 response for ' + key);
      const rec = { at: new Date(deps.now()).toISOString(), ...val };
      await deps.cacheSet(key, rec);
      return rec;
    }
    return {
      de: code => cached(`ex:de:${o.method}:${code}`,
        `${base}differential_genes.php?methodoption=${o.method}&dataset=${code}&fccutoff=0&type=gene&qcutoff=1`,
        parseDE, v => v && v.count > 0),
      bar: sym => cached('ex:bp:' + sym, `${base}barplot.php?gene=${encodeURIComponent(sym)}&type=normal&iflog=no`, t => parseBar(t), v => !!v),
      info: g => cached('ex:gi:' + g.toUpperCase(), `${base}call_gene_info.php?gene_init=${encodeURIComponent(g)}`, t => parseInfo(t), v => !!v),
      stats: () => ({ requests, cacheHits })
    };
  }

  // Resolve a typed symbol to GEPIA2's symbol. index: UPPER -> symbol (union of all DE tables).
  // hgnc (optional, research tool's HGNC file): { map: {SYM:{a:[aliases]}}, prev: {OLD: SYM} }
  async function resolveGene(g, index, hgnc, fetcher) {
    const up = g.toUpperCase();
    if (index[up]) return { input: g, symbol: index[up], how: index[up] === g ? 'exact' : 'case' };
    if (hgnc) {
      const cur = hgnc.prev && (hgnc.prev[g] || hgnc.prev[up]);
      if (cur && index[cur.toUpperCase()]) return { input: g, symbol: index[cur.toUpperCase()], how: 'HGNC previous symbol' };
      for (const s in (hgnc.map || {})) {
        const a = hgnc.map[s].a || [];
        if (a.some(x => x.toUpperCase() === up) && index[s.toUpperCase()]) return { input: g, symbol: index[s.toUpperCase()], how: 'HGNC alias' };
      }
    }
    const info = await fetcher.info(g);
    if (!info || !info.symbol) return { input: g, symbol: null, how: 'unmatched' };
    return { input: g, symbol: info.symbol, how: info.symbol.toUpperCase() === up ? 'GEPIA2 lookup' : 'GEPIA2 alias' };
  }

  // Runs one batch. Resumable: state = { genes, pos, data, resolved, unmatched }. shouldStop() checked between genes.
  async function runBatch(state, fetcher, deps) {
    const tables = {};
    for (const c of COMPARABLE) {
      if (deps.shouldStop()) return { stopped: true };
      deps.progress && deps.progress({ phase: 'tables', code: c, done: COMPARABLE.indexOf(c), of: COMPARABLE.length });
      try { tables[c] = (await fetcher.de(c)).rows; }
      catch (e) {
        if (e.blocked) throw e;                       // refused by GEPIA2: stop, never push harder
        tables[c] = null;                             // server error after retries: keep going without this cancer
        state.missingTables = [...new Set([...(state.missingTables || []), c])];
        deps.log && deps.log(`GEPIA2 table ${c} unavailable (${e.message}) — continuing without it`);
      }
    }
    if (state.missingTables) state.missingTables = state.missingTables.filter(c => tables[c] === null);
    const index = {};
    COMPARABLE.forEach(c => Object.keys(tables[c] || {}).forEach(s => { index[s.toUpperCase()] = s; }));
    while (state.pos < state.genes.length) {
      if (deps.shouldStop()) return { stopped: true };
      const g = state.genes[state.pos];
      deps.progress && deps.progress({ phase: 'genes', gene: g, done: state.pos, of: state.genes.length });
      const res = await resolveGene(g, index, deps.hgnc || null, fetcher);
      if (!res.symbol) state.unmatched.push(g);
      else {
        if (res.how !== 'exact') state.resolved.push(res);
        const bar = await fetcher.bar(res.symbol);
        const cells = {};
        COMPARABLE.forEach(c => { const raw = rawCell(res.symbol, c, tables[c], bar); if (raw) cells[c] = raw; });
        state.data[res.symbol] = cells;
      }
      state.pos++;
      deps.saveState && await deps.saveState(state);
    }
    return { done: true };
  }

  const API = { DEFAULTS, SAMPLES, CODES, COMPARABLE, cancerInfo, hasNormal, parseDE, parseDETsv, parseBar, parseInfo, log2fc,
    rawCell, status, cellNotes, geneSummary, PATTERN_LABEL, rankings, cancerView, researchGap, parseGeneList, compareRuns,
    splitGenes, mergeGenes, removeGenes, softDelete, undoDelete, createFetcher, resolveGene, runBatch };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.GPC_EXPR = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
