// ============================================================================
//  Expression notes from GEPIA2's General page (Quick Search) — pure helpers (tested: tests/qsnotes-tests.js).
//  What is read (all from the page itself, never from chart pixels):
//   * gene info paragraphs      "Ensembl ID:", "Description:", "Alias:", "Summary:"
//   * bar-plot iframe script    var t=[tumor medians] var n=[normal medians] var types=[31 cancers]
//   * profile iframe (SVG text) cancer labels coloured by GEPIA2 (#FF6666 = higher in tumor, #00B140 = lower, black = no mark)
//                               and "T (n=…)" / "N (n=…)" sample counts under each cancer
// ============================================================================
(function (root) {
  const CODES = ['ACC', 'BLCA', 'BRCA', 'CESC', 'CHOL', 'COAD', 'DLBC', 'ESCA', 'GBM', 'HNSC', 'KICH', 'KIRC', 'KIRP', 'LAML', 'LGG', 'LIHC', 'LUAD',
    'LUSC', 'MESO', 'OV', 'PAAD', 'PCPG', 'PRAD', 'READ', 'SARC', 'SKCM', 'STAD', 'TGCT', 'THCA', 'THYM', 'UCEC', 'UCS', 'UVM'];
  const FLOOR = 1;          // TPM: a cancer counts only if tumor or normal median is at least this (no fake large changes from tiny values)
  const num = s => { const v = parseFloat(String(s).trim()); return isFinite(v) ? v : null; };

  function markOf(fill) {
    const f = String(fill || '').trim().toLowerCase();
    if (/^#?ff6666$/.test(f)) return 'up';
    if (/^#?00b140$/.test(f)) return 'down';
    if (f === 'black' || /^#?0{6}$/.test(f)) return 'none';
    return null;                                            // unknown colour -> not captured
  }
  // texts: [{ text, fill, x, size }] from the profile SVG -> { CODE: { mark, nT, nN } }
  function parseProfile(texts) {
    const labels = texts.filter(t => String(t.size) === '13' && CODES.includes(String(t.text).trim())).map(t => ({ code: t.text.trim(), x: +t.x, mark: markOf(t.fill) }));
    const out = {};
    labels.forEach(l => { out[l.code] = { mark: l.mark, nT: null, nN: null }; });
    texts.forEach(t => {
      const m = String(t.text).match(/^([TN]) \(n=(\d+)\)$/); if (!m || !labels.length) return;
      let best = null; labels.forEach(l => { const d = Math.abs(+t.x - l.x); if (!best || d < best.d) best = { d, l }; });
      if (best && best.d < 14) out[best.l.code][m[1] === 'T' ? 'nT' : 'nN'] = +m[2];
    });
    return out;
  }
  // bar-plot iframe text -> { CODE: [tumor, normal] }
  function parseBar(text) {
    const arr = name => { const m = String(text || '').match(new RegExp('var ' + name + '\\s*=\\s*(\\[[^\\]]*\\])')); try { return m ? JSON.parse(m[1]) : null; } catch (e) { return null; } };
    const t = arr('t'), n = arr('n'), types = arr('types');
    if (!t || !n || !types || t.length !== types.length || n.length !== types.length) return null;
    const out = {}; types.forEach((c, i) => { out[c] = [num(t[i]), num(n[i])]; });
    return out;
  }
  // info paragraphs (raw strings without their "Label:" prefix); "-" or "" -> not captured
  const clean = s => { const v = String(s == null ? '' : s).trim(); return v && v !== '-' ? v : null; };

  // raw = { info:{ensembl, description, alias, summary}, barText, profileTexts }
  function buildNote(gene, raw, category, at) {
    const info = raw.info || {};
    if (!clean(info.ensembl)) return { gene, status: 'failed', error: 'Gene not found in GEPIA2 (no Ensembl ID on the page)', category, readAt: at };
    const bar = parseBar(raw.barText), prof = raw.profileTexts && raw.profileTexts.length ? parseProfile(raw.profileTexts) : null;
    const cancers = {};
    CODES.forEach(c => {
      const b = bar && bar[c], p = prof && prof[c];
      const tm = b ? b[0] : null, nm = b ? b[1] : null;
      cancers[c] = { tm, nm, nT: p ? p.nT : null, nN: p ? p.nN : null, mark: p ? p.mark : null,
                     fc: tm != null && nm != null ? Math.round((Math.log2(tm + 1) - Math.log2(nm + 1)) * 1000) / 1000 : null };
    });
    const missing = [];
    if (!bar) missing.push('bar-plot medians');
    if (!prof) missing.push('significance marks / sample counts');
    return { gene, symbol: gene, ensembl: clean(info.ensembl), description: clean(info.description), aliases: clean(info.alias), summary: clean(info.summary),
             category, readAt: at, status: missing.length === 2 ? 'failed' : 'ok', error: missing.length === 2 ? 'Expression data could not be read' : null,
             missing, cancers };
  }

  // per gene: counts + score.  score = sum of |log2FC| over cancers GEPIA2 marks red/green whose larger median is >= FLOOR TPM
  function summarize(note, floor) {
    floor = floor == null ? FLOOR : floor;
    const up = [], down = [], used = [], ncCodes = []; let belowFloor = 0;
    CODES.forEach(c => {
      const x = note.cancers[c];
      if (!x || x.mark == null || x.fc == null) { ncCodes.push(c); return; }       // a missing mark or median -> not captured, not used
      if (x.mark === 'up') up.push(c); if (x.mark === 'down') down.push(c);
      if (x.mark === 'none') return;
      if (Math.max(x.tm, x.nm) < floor) { belowFloor++; return; }
      used.push({ code: c, fc: x.fc, mark: x.mark });
    });
    used.sort((a, b) => Math.abs(b.fc) - Math.abs(a.fc));
    const score = Math.round(used.reduce((s, x) => s + Math.abs(x.fc), 0) * 100) / 100;
    const direction = !used.length ? '—' : used.every(x => x.fc > 0) ? 'higher in tumor' : used.every(x => x.fc < 0) ? 'lower in tumor' : 'mixed';
    return { up: up.length, down: down.length, marked: up.length + down.length, counted: used.length, score, direction, strongest: used.slice(0, 3),
             maxAbsFc: used.length ? Math.abs(used[0].fc) : 0, notCaptured: ncCodes.length, notCapturedCodes: ncCodes, belowFloor };
  }
  function reason(n, s) {
    if (!s.counted) return `${n.gene}: no cancer with a GEPIA2 significance mark above the ${FLOOR} TPM floor${s.notCaptured ? ` (${s.notCaptured} cancers not captured)` : ''} — no clear expression difference.`;
    const top = s.strongest.map(x => `${x.code} ${x.fc > 0 ? '+' : ''}${x.fc.toFixed(2)}`).join(', ');
    return `${n.gene}: ${s.counted} marked cancer${s.counted > 1 ? 's' : ''} (${s.up} up, ${s.down} down), strongest ${top} (log2FC); ${s.direction}` +
           (s.belowFloor ? `; ${s.belowFloor} marked cancer(s) ignored, both medians < ${FLOOR} TPM` : '') + (s.notCaptured ? `; ${s.notCaptured} not captured` : '') + '.';
  }
  // notes: selected readable notes -> ranked rows; final = top gene(s) (ties share the top)
  // genes whose medians or significance marks could not be read are EXCLUDED from the ranking (listed in `excluded`)
  function compare(notes) {
    const excluded = notes.filter(n => n.status !== 'ok' || (n.missing || []).length)
      .map(n => ({ gene: n.gene, why: n.status !== 'ok' ? (n.error || 'not read') : (n.missing || []).join(' and ') + ' not captured' }));
    const rows = notes.filter(n => n.status === 'ok' && !(n.missing || []).length).map(n => { const s = summarize(n); return { gene: n.gene, category: n.category, ...s, why: reason(n, s) }; });
    rows.sort((a, b) => b.score - a.score || b.counted - a.counted || b.maxAbsFc - a.maxAbsFc || a.gene.localeCompare(b.gene));
    rows.forEach((r, i) => { r.rank = i + 1; });
    const final = rows.length && rows[0].score > 0 ? rows.filter(r => r.score === rows[0].score) : [];
    return { rows, final, excluded };
  }

  // notes store: { list: [note…] } serial = first-read order; re-reading replaces in place (no duplicates)
  function upsert(store, note) {
    const list = (store && store.list ? store.list : []).slice();
    const i = list.findIndex(x => x.gene.toUpperCase() === note.gene.toUpperCase());
    if (i >= 0) { const keepCat = list[i].category && (!note.category || note.category === 'Manual search') ? list[i].category : note.category; list[i] = { ...note, category: keepCat, serial: list[i].serial }; }
    else list.push({ ...note, serial: list.length ? Math.max(...list.map(x => x.serial || 0)) + 1 : 1 });
    return { list };
  }
  // queue: { items:[{g, cat}], pos, state:'idle'|'running'|'paused'|'error'|'done', msg }
  function addToQueue(q, items) {
    const base = q && q.items ? q : { items: [], pos: 0, state: 'idle', msg: '' };
    const have = new Set(base.items.slice(base.pos).map(x => x.g.toUpperCase()));
    const add = []; items.forEach(x => { const k = x.g.toUpperCase(); if (!have.has(k)) { have.add(k); add.push(x); } });
    return { ...base, items: base.items.concat(add), state: base.state === 'done' ? 'idle' : base.state };
  }
  const API = { CODES, FLOOR, markOf, parseProfile, parseBar, buildNote, summarize, reason, compare, upsert, addToQueue };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.GPC_QS = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
