// Expression Impact page: batch runner (GEPIA2 endpoints, cached), run history, gene sets, and the views
// (heatmap, bubble, single gene, rankings, compare, by cancer, research gap). Research-tool data is only READ.
(() => {
  const X = GPC_EXPR, I = GX_ICON, CN = GPC_CANCERS;
  const S = chrome.storage.local;
  const get = k => new Promise(r => S.get(k, r));
  const set = o => new Promise(r => S.set(o, r));
  const del = k => new Promise(r => S.remove(k, r));
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fmtQ = q => q == null ? '—' : q === 0 ? '0' : q < 1e-3 ? q.toExponential(1) : String(+q.toPrecision(2));
  const fmtFc = v => v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(2);
  const fmtD = iso => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const CODES = X.CODES;

  document.querySelectorAll('[data-i]').forEach(el => {
    const svg = I(el.dataset.i, el.classList.contains('logo') ? 18 : 15);
    if (el.tagName === 'BUTTON') el.insertAdjacentHTML('afterbegin', svg); else el.innerHTML = svg;
  });

  // ---------------- theme + palette (validated diverging pair: blue <-> red, neutral gray midpoint) ----------------
  const PAL = {
    light: { up: '#e34948', down: '#2a78d6', mid: '#f0efec', na: '#e2e3e8', text: '#141826', muted: '#6B7389', grid: 'rgba(20,24,38,.10)', bg: '#F5F6FA', normal: '#8B95A7', ring: '#F5F6FA' },
    dark:  { up: '#e66767', down: '#3987e5', mid: '#383835', na: '#1d2238', text: '#E8EBF4', muted: '#7D859B', grid: 'rgba(255,255,255,.08)', bg: '#0B1020', normal: '#7D859B', ring: '#0B1020' }
  };
  let P = PAL.dark;
  function applyTheme(t) {
    document.body.dataset.theme = t; document.documentElement.dataset.theme = t; P = PAL[t];
    $('b-theme').innerHTML = I(t === 'dark' ? 'sun' : 'moon', 16);
    try { localStorage.setItem('gx-theme', t); } catch (e) {}
    set({ uiTheme: t }); if (cur.run) render();
  }
  $('b-theme').onclick = () => applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');

  // ---------------- state ----------------
  let runs = [], sets = [], idx = {}, hgnc = null;
  const cur = { run: null, data: null, view: 'heat', gene: null, cancer: 'COAD', cmpGenes: [], cmpA: '', cmpB: '', showTrash: false, selSets: new Set() };
  let vth = { ...X.DEFAULTS };
  let running = false, stopFlag = false;

  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  function cellColor(raw, s) {
    if (s === 'X') return P.na;
    if (!raw) return P.na;
    const t = Math.min(Math.abs(raw[2]) / 4, 1);
    const pole = raw[2] >= 0 ? P.up : P.down;
    return mix(P.mid, pole, s === 'U' || s === 'D' ? 0.35 + 0.65 * t : 0.28 * t);
  }
  const ST = { U: { l: 'Higher in tumor', g: '▲' }, D: { l: 'Lower in tumor', g: '▼' }, N: { l: 'Not significant', g: '' }, X: { l: 'No normal samples', g: '×' }, '?': { l: 'No data / no GEPIA2 call', g: '?' } };
  const RL = { R: '✅ Research found', M: '◐ Mention only', N: '❌ No research', U: '⚠️ Unclear' };

  // research letter for gene x cancer (gene x cancer result first, then pan-cancer result)
  function research(g, c) {
    const v = (idx[c] && idx[c][g]) || (idx.PAN && idx.PAN[g]);
    return v ? v[0] : null;
  }

  // ---------------- banner / toast / dialog ----------------
  function banner(text, kind) {
    const b = $('banner'); if (!text) { b.hidden = true; return; }
    b.className = 'banner' + (kind === 'err' ? ' err' : ''); b.innerHTML = I('alert', 16) + '<div>' + text + '</div>'; b.hidden = false;
  }
  let toastT;
  function toast(html, action) {
    const t = $('toast'); t.innerHTML = '<span>' + html + '</span>'; t.hidden = false;
    if (action) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = action.label; b.onclick = () => { t.hidden = true; action.fn(); }; t.appendChild(b); }
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, action ? 10000 : 3500);
  }
  function dialog(title, bodyHTML, buttons) {
    return new Promise(res => {
      $('dlg-h').textContent = title; $('dlg-body').innerHTML = bodyHTML; $('dlg-btns').innerHTML = '';
      const close = v => { $('dlg').hidden = true; document.removeEventListener('keydown', onKey); res(v); };
      const onKey = e => { if (e.key === 'Escape') close(null); };
      document.addEventListener('keydown', onKey);
      buttons.forEach(b => { const el = document.createElement('button'); el.className = 'btn' + (b.primary ? ' primary' : ''); el.textContent = b.label; el.onclick = () => close(b.value === undefined ? b.label : b.value(($('dlg-body')))); $('dlg-btns').appendChild(el); });
      $('dlg-x').onclick = () => close(null);
      $('dlg').hidden = false;
      const f = $('dlg-body').querySelector('input,textarea,select'); if (f) f.focus();
    });
  }

  // ---------------- storage ----------------
  const loadRuns = async () => { runs = (await get('ex:runs'))['ex:runs'] || []; };
  const saveRuns = () => set({ 'ex:runs': runs });
  const loadSets = async () => { sets = (await get('ex:sets'))['ex:sets'] || []; };
  const saveSets = () => set({ 'ex:sets': sets });
  async function loadIdx() {
    const keys = ['PAN', ...CODES].map(c => 'idx:' + c);
    const d = await get(keys); idx = {};
    ['PAN', ...CODES].forEach(c => { if (d['idx:' + c]) idx[c] = d['idx:' + c]; });
  }
  async function openRun(id) {
    const meta = runs.find(r => r.id === id); if (!meta) return;
    const d = (await get('ex:run:' + id))['ex:run:' + id];
    cur.run = meta; cur.data = d || { data: {}, resolved: [], unmatched: [] };
    vth = { ...X.DEFAULTS, ...meta.th };
    $('v-fc').value = vth.fc; $('v-q').value = vth.q;
    const genes = orderedGenes();
    if (!cur.gene || !cur.data.data[cur.gene]) cur.gene = genes[0] || null;
    cur.cmpGenes = cur.cmpGenes.filter(g => cur.data.data[g]);
    if (!cur.cmpGenes.length) cur.cmpGenes = genes.slice(0, 4);
    try { localStorage.setItem('ex-run', id); } catch (e) {}
    renderRuns(); render();
  }

  // ---------------- input panes ----------------
  let src = 'paste';
  document.querySelectorAll('.src-tabs .tab').forEach(b => b.onclick = () => {
    src = b.dataset.src;
    document.querySelectorAll('.src-tabs .tab').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== src; });
    if (src === 'research') renderResearchPicker();
  });
  const RST = [['N', '❌ No research'], ['M', '◐ Mention only'], ['U', '⚠️ Unclear'], ['R', '✅ Research found']];
  const rstSel = new Set(['N', 'M']);
  function renderResearchPicker() {
    const ds = Object.keys(idx).filter(k => Object.keys(idx[k]).length);
    const sel = $('in-rds'), prev = sel.value;
    sel.innerHTML = ds.length ? ds.map(k => `<option value="${k}">${k === 'PAN' ? 'Pan-cancer checks' : k + ' — ' + esc(CN[k] ? CN[k].name : '')} (${Object.keys(idx[k]).length})</option>`).join('')
      : '<option value="">No research results yet</option>';
    if (prev && ds.includes(prev)) sel.value = prev;
    $('in-rst').innerHTML = RST.map(([l, t]) => `<label class="fchip" aria-checked="${rstSel.has(l)}"><input type="checkbox" ${rstSel.has(l) ? 'checked' : ''} data-l="${l}">${t}</label>`).join('');
    $('in-rst').querySelectorAll('input').forEach(i => i.onchange = () => { i.checked ? rstSel.add(i.dataset.l) : rstSel.delete(i.dataset.l); renderResearchPicker(); });
    $('in-rcount').textContent = `${researchGenes().length} genes match.`;
  }
  $('in-rds').onchange = renderResearchPicker;
  function researchGenes() {
    const m = idx[$('in-rds').value] || {};
    return Object.keys(m).filter(g => rstSel.has(m[g][0]));
  }
  function renderSetPicker() {
    $('in-set').innerHTML = sets.filter(s => !s.deletedAt).map(s => `<option value="${s.id}">${esc(s.name)} (${s.genes.length})</option>`).join('') || '<option value="">No gene sets yet</option>';
  }
  function inputGenes() {
    if (src === 'paste') return { genes: X.parseGeneList($('in-genes').value), origin: 'pasted list' };
    if (src === 'set') { const s = sets.find(x => x.id === $('in-set').value); return { genes: s ? s.genes.slice() : [], origin: s ? 'gene set "' + s.name + '"' : '' }; }
    const ds = $('in-rds').value;
    return { genes: researchGenes(), origin: `research results ${ds} (${[...rstSel].map(l => RL[l]).join(', ')})` };
  }

  // ---------------- runner ----------------
  async function http(url) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), X.DEFAULTS.timeoutSec * 1000);
    try { const r = await fetch(url, { signal: ac.signal, credentials: 'omit' }); return { status: r.status, text: await r.text() }; }
    finally { clearTimeout(t); }
  }
  function fetcherFor(method) {
    return X.createFetcher({ http, sleep, rand: Math.random, now: Date.now,
      cacheGet: async k => (await get(k))[k], cacheSet: (k, v) => set({ [k]: v }), log: m => { $('st-msg').textContent = m; } }, { method });
  }
  function pill(state, text) { $('pill').dataset.s = state; $('pill-txt').textContent = text; }
  function progress(p, t0) {
    const total = 31 + p.of * (p.phase === 'genes' ? 1 : 0);
    let done, txt;
    if (p.phase === 'tables') { done = p.done; txt = `GEPIA2 table <b>${p.code}</b> (${p.done + 1}/31)`; }
    else { done = p.done; txt = `Gene <b>${esc(p.gene)}</b> (${p.done + 1}/${p.of})`; }
    const pct = p.phase === 'tables' ? Math.round(p.done / 31 * 15) : 15 + Math.round(p.done / p.of * 85);
    $('st-bar').style.width = pct + '%'; $('st-pct').textContent = pct + '%';
    $('st-now').innerHTML = txt;
    pill('running', p.phase === 'tables' ? 'Downloading GEPIA2 tables' : `Running ${p.done}/${p.of}`);
  }
  async function start(resumeJob) {
    if (running) return;
    let job = resumeJob;
    if (!job) {
      const { genes, origin } = inputGenes();
      if (!genes.length) { banner('Add some genes first (paste, pick a gene set, or pick research results).', 'err'); return; }
      const fc = Math.max(1, +$('in-fc').value || 1), q = Math.min(1, Math.max(0, +$('in-q').value || 0.01));
      if (+$('in-fc').value < 1) toast('|log2FC| cutoff raised to 1 — GEPIA2 gives no q-value below 1.');
      const id = uid();
      const meta = { id, name: $('in-name').value.trim() || `Run ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${genes.length} genes`,
        created: new Date().toISOString(), genes, count: genes.length, origin, th: { fc, q, method: $('in-method').value },
        source: { route: 'GEPIA2 web endpoints (differential_genes.php, barplot.php, call_gene_info.php)', dataset: 'GEPIA2: TCGA tumors vs TCGA normal + GTEx (UCSC Xena recompute, log2(TPM+1))', method: $('in-method').value + ' (computed by GEPIA2)' },
        state: 'running' };
      runs.unshift(meta); await saveRuns();
      job = { runId: id, genes, pos: 0, data: {}, resolved: [], unmatched: [], method: meta.th.method };
      await set({ 'ex:job': job });
    }
    running = true; stopFlag = false; banner('');
    $('b-start').disabled = true; $('b-pause').disabled = false;
    const meta = runs.find(r => r.id === job.runId);
    const fe = fetcherFor(job.method);
    try {
      const res = await X.runBatch(job, fe, {
        shouldStop: () => stopFlag, hgnc, progress, log: m => { $('st-msg').textContent = m; },
        saveState: async st => { await set({ 'ex:job': st, ['ex:run:' + st.runId]: { data: st.data, resolved: st.resolved, unmatched: st.unmatched, missingTables: st.missingTables || [] } });
          if (cur.run && cur.run.id === st.runId) { cur.data = { data: st.data, resolved: st.resolved, unmatched: st.unmatched, missingTables: st.missingTables || [] }; scheduleRender(); } }
      });
      if (res.stopped) { meta.state = 'paused'; pill('paused', `Paused ${job.pos}/${job.genes.length}`); $('st-msg').textContent = 'Paused. Press Resume to continue — nothing is lost.'; }
      else {
        meta.state = 'done'; meta.finished = new Date().toISOString();
        meta.tablesAt = await tablesDate(job.method);
        await del('ex:job');
        pill('', 'Done'); $('st-bar').style.width = '100%'; $('st-pct').textContent = '100%';
        $('st-msg').textContent = `Done: ${Object.keys(job.data).length} genes${job.unmatched.length ? `, ${job.unmatched.length} not found in GEPIA2 (${job.unmatched.join(', ')})` : ''}.`;
      }
      await set({ ['ex:run:' + job.runId]: { data: job.data, resolved: job.resolved, unmatched: job.unmatched, missingTables: job.missingTables || [] } });
    } catch (e) {
      meta.state = 'paused';
      banner(esc(e.message) + (e.blocked ? '' : ' — press Resume to try again (completed genes are kept).'), 'err');
      pill('blocked', 'Stopped');
    }
    const st = fe.stats(); $('st-cache').textContent = `This session: ${st.requests} requests to GEPIA2, ${st.cacheHits} answered from cache.`;
    await saveRuns(); running = false;
    $('b-start').disabled = false; $('b-pause').disabled = true;
    updateStartBtn();
    await openRun(job.runId); renderDataInfo();
  }
  async function tablesDate(method) {
    const d = await get(X.COMPARABLE.map(c => `ex:de:${method}:${c}`));
    const ds = Object.values(d).map(v => v.at).filter(Boolean).sort();
    return ds[0] || null;
  }
  async function updateStartBtn() {
    const job = (await get('ex:job'))['ex:job'];
    const b = $('b-start');
    b.innerHTML = I('play', 15) + (job && !running ? 'Resume' : 'Start');
    b.onclick = () => job && !running ? start(job) : start();
    if (job && !running) { const m = runs.find(r => r.id === job.runId); $('st-now').innerHTML = m ? `Paused run <b>${esc(m.name)}</b>: ${job.pos}/${job.genes.length} genes done.` : ''; }
  }
  $('b-pause').onclick = () => { stopFlag = true; $('st-msg').textContent = 'Pausing after the current request…'; };
  $('b-refresh').onclick = async () => {
    if (running) return;
    const keys = []; ['ANOVA', 'LIMMA'].forEach(m => X.COMPARABLE.forEach(c => keys.push(`ex:de:${m}:${c}`)));
    await del(keys); toast('GEPIA2 tables cleared — they are downloaded again on the next run. Saved runs are unchanged.'); renderDataInfo();
  };
  async function renderDataInfo() {
    const a = await tablesDate('ANOVA'), l = await tablesDate('LIMMA');
    $('data-src').innerHTML = `Source: <b>GEPIA2</b> (TCGA tumor vs TCGA normal + GTEx; GEPIA2's own ${'ANOVA/LIMMA'} statistics).<br>` +
      (a ? `ANOVA tables cached ${fmtD(a)}. ` : 'ANOVA tables not downloaded yet. ') + (l ? `LIMMA tables cached ${fmtD(l)}.` : '');
  }

  // ---------------- runs list ----------------
  function renderRuns() {
    const list = runs.filter(r => cur.showTrash ? r.deletedAt : !r.deletedAt);
    $('b-trash').textContent = cur.showTrash ? 'Back to runs' : `Trash (${runs.filter(r => r.deletedAt).length})`;
    $('runs').innerHTML = list.length ? list.map(r => `
      <div class="li ${cur.run && cur.run.id === r.id ? 'on' : ''}" data-id="${r.id}">
        <button class="li-main" data-act="open"><b>${esc(r.name)}</b><small>${fmtD(r.created)} · ${r.count} genes · |FC|≥${r.th.fc}, q≤${r.th.q} · ${r.th.method}${r.state !== 'done' ? ' · <em>' + r.state + '</em>' : ''}</small></button>
        <div class="li-acts">${cur.showTrash ? '<button class="btn link" data-act="restore">Restore</button><button class="btn link danger" data-act="purge">Delete forever</button>'
          : '<button class="btn link" data-act="rename">Rename</button><button class="btn link" data-act="dup">Duplicate</button><button class="btn link" data-act="asset">Save as set</button><button class="btn link" data-act="del">Delete</button>'}</div>
      </div>`).join('') : `<div class="hint">${cur.showTrash ? 'Trash is empty.' : 'No runs yet. Each analysis is saved here and never overwritten.'}</div>`;
  }
  $('b-trash').onclick = () => { cur.showTrash = !cur.showTrash; renderRuns(); };
  $('runs').onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.closest('.li').dataset.id, r = runs.find(x => x.id === id), act = b.dataset.act;
    if (act === 'open') return openRun(id);
    if (act === 'rename') {
      const v = await dialog('Rename run', `<label class="field"><span>Name</span><input type="text" id="d-name" value="${esc(r.name)}"></label>`, [{ label: 'Cancel', value: () => null }, { label: 'Save', primary: true, value: b => b.querySelector('#d-name').value.trim() }]);
      if (v) { r.name = v; await saveRuns(); renderRuns(); render(); }
    }
    if (act === 'dup') duplicateRun(r, r.th, r.name + ' (copy)');
    if (act === 'asset') { sets.unshift({ id: uid(), name: r.name, tags: ['from run'], genes: Object.keys(((await get('ex:run:' + id))['ex:run:' + id] || {}).data || {}), created: new Date().toISOString() }); await saveSets(); renderSets(); toast('Saved as gene set.'); }
    if (act === 'del') {
      runs = X.softDelete(runs, id, Date.now()); await saveRuns();
      if (cur.run && cur.run.id === id) { cur.run = null; cur.data = null; render(); }
      renderRuns();
      toast(`Run “${esc(r.name)}” moved to Trash.`, { label: 'Undo', fn: async () => { runs = X.undoDelete(runs, id); await saveRuns(); renderRuns(); } });
    }
    if (act === 'restore') { runs = X.undoDelete(runs, id); await saveRuns(); renderRuns(); }
    if (act === 'purge') {
      const ok = await dialog('Delete run forever?', `<p>“${esc(r.name)}” and its saved results will be removed permanently. This cannot be undone. (Cached GEPIA2 data and research results are not affected.)</p>`, [{ label: 'Cancel', value: () => false }, { label: 'Delete forever', primary: true, value: () => true }]);
      if (ok) { runs = runs.filter(x => x.id !== id); await saveRuns(); await del('ex:run:' + id); renderRuns(); }
    }
  };
  async function duplicateRun(r, th, name) {
    const d = (await get('ex:run:' + r.id))['ex:run:' + r.id];
    const id = uid();
    const meta = { ...JSON.parse(JSON.stringify(r)), id, name, created: new Date().toISOString(), th: { ...r.th, ...th }, derivedFrom: r.id };
    delete meta.deletedAt;
    runs.unshift(meta); await set({ ['ex:run:' + id]: d }); await saveRuns();
    toast(`Created “${esc(name)}” from saved data — 0 new requests.`); openRun(id);
  }
  $('b-asnew').onclick = () => cur.run && duplicateRun(cur.run, { fc: vth.fc, q: vth.q }, `${cur.run.name} · |FC|≥${vth.fc}, q≤${vth.q}`);

  // ---------------- gene sets ----------------
  function renderSets() {
    const list = sets.filter(s => !s.deletedAt);
    $('sets').innerHTML = list.length ? list.map(s => `
      <div class="li" data-id="${s.id}">
        <label class="li-chk"><input type="checkbox" ${cur.selSets.has(s.id) ? 'checked' : ''} aria-label="Select ${esc(s.name)}"></label>
        <button class="li-main" data-act="use"><b>${esc(s.name)}</b><small>${s.genes.length} genes ${s.tags.map(t => `<span class="gx-chip">${esc(t)}</span>`).join(' ')}</small></button>
        <div class="li-acts"><button class="btn link" data-act="edit">Edit</button><button class="btn link" data-act="split">Split</button><button class="btn link" data-act="del">Delete</button></div>
      </div>`).join('') : '<div class="hint">No gene sets. Save a pasted list or a run as a set.</div>';
    $('b-merge').disabled = cur.selSets.size < 2;
    renderSetPicker();
  }
  async function editSet(s) {
    const isNew = !s;
    s = s || { id: uid(), name: '', tags: [], genes: X.parseGeneList($('in-genes').value), created: new Date().toISOString() };
    const v = await dialog(isNew ? 'New gene set' : 'Edit gene set', `
      <label class="field"><span>Name</span><input type="text" id="d-n" value="${esc(s.name)}"></label>
      <label class="field"><span>Tags (comma separated)</span><input type="text" id="d-t" value="${esc(s.tags.join(', '))}"></label>
      <label class="field"><span>Genes (add or remove freely)</span><textarea id="d-g" rows="8">${esc(s.genes.join('\n'))}</textarea></label>`,
      [{ label: 'Cancel', value: () => null }, { label: 'Save', primary: true, value: b => ({ name: b.querySelector('#d-n').value.trim(), tags: b.querySelector('#d-t').value.split(',').map(x => x.trim()).filter(Boolean), genes: X.parseGeneList(b.querySelector('#d-g').value) }) }]);
    if (!v) return;
    Object.assign(s, { name: v.name || 'Gene set', tags: v.tags, genes: v.genes });
    if (isNew) sets.unshift(s);
    await saveSets(); renderSets();
  }
  $('b-saveset').onclick = () => editSet(null);
  $('sets').onclick = async e => {
    const li = e.target.closest('.li'); if (!li) return;
    const s = sets.find(x => x.id === li.dataset.id);
    if (e.target.matches('input[type=checkbox]')) { e.target.checked ? cur.selSets.add(s.id) : cur.selSets.delete(s.id); $('b-merge').disabled = cur.selSets.size < 2; return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'use') { document.querySelector('.src-tabs [data-src="set"]').click(); $('in-set').value = s.id; if (!$('in-name').value) $('in-name').value = s.name; }
    if (act === 'edit') editSet(s);
    if (act === 'split') {
      const n = await dialog('Split gene set', `<label class="field"><span>Genes per part (${s.genes.length} total)</span><input type="number" id="d-s" min="1" value="${Math.ceil(s.genes.length / 2) || 1}"></label>`, [{ label: 'Cancel', value: () => null }, { label: 'Split', primary: true, value: b => +b.querySelector('#d-s').value }]);
      if (n > 0) { const parts = X.splitGenes(s.genes, n); parts.forEach((g, i) => sets.unshift({ id: uid(), name: `${s.name} · part ${i + 1}/${parts.length}`, tags: [...s.tags], genes: g, created: new Date().toISOString() })); await saveSets(); renderSets(); toast(`Created ${parts.length} sets; the original is kept.`); }
    }
    if (act === 'del') {
      sets = X.softDelete(sets, s.id, Date.now()); cur.selSets.delete(s.id); await saveSets(); renderSets();
      toast(`Gene set “${esc(s.name)}” deleted.`, { label: 'Undo', fn: async () => { sets = X.undoDelete(sets, s.id); await saveSets(); renderSets(); } });
    }
  };
  $('b-merge').onclick = async () => {
    const chosen = sets.filter(s => cur.selSets.has(s.id));
    const genes = X.mergeGenes(chosen.map(s => s.genes));
    sets.unshift({ id: uid(), name: chosen.map(s => s.name).join(' + '), tags: [...new Set(chosen.flatMap(s => s.tags))], genes, created: new Date().toISOString() });
    cur.selSets.clear(); await saveSets(); renderSets(); toast(`Merged into one set of ${genes.length} genes; originals kept.`);
  };

  // ---------------- view plumbing ----------------
  document.querySelectorAll('#views .tab').forEach(b => b.onclick = () => { cur.view = b.dataset.v; document.querySelectorAll('#views .tab').forEach(x => x.classList.toggle('on', x === b)); try { localStorage.setItem('ex-view', cur.view); } catch (e) {} render(); });
  ['f-gene', 'f-pat', 'f-sort'].forEach(id => $(id).addEventListener('input', () => render()));
  ['v-fc', 'v-q'].forEach(id => $(id).addEventListener('change', () => {
    vth.fc = Math.max(1, +$('v-fc').value || 1); vth.q = Math.min(1, Math.max(0, +$('v-q').value || 0.01));
    $('v-fc').value = vth.fc; $('v-q').value = vth.q; render();
  }));
  $('f-pat').innerHTML = '<option value="">Any pattern</option>' + Object.entries(X.PATTERN_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  let rT = 0; function scheduleRender() { clearTimeout(rT); rT = setTimeout(render, 400); }

  const summaries = () => { const m = {}; const d = cur.data.data; Object.keys(d).forEach(g => { m[g] = X.geneSummary(d[g], vth); }); return m; };
  function orderedGenes() {
    if (!cur.data) return [];
    const d = cur.data.data;
    const input = cur.run.genes.map(g => { const r = (cur.data.resolved || []).find(x => x.input === g); return r ? r.symbol : g; });
    let genes = [...new Set([...input.filter(g => d[g]), ...Object.keys(d)])];
    const f = ($('f-gene').value || '').trim().toUpperCase(), pat = $('f-pat').value, sort = $('f-sort').value;
    const sm = summaries();
    if (f) genes = genes.filter(g => g.toUpperCase().includes(f));
    if (pat) genes = genes.filter(g => sm[g].pattern === pat);
    if (sort === 'count') genes.sort((a, b) => sm[b].total - sm[a].total || sm[b].meanAbsFc - sm[a].meanAbsFc);
    if (sort === 'effect') genes.sort((a, b) => sm[b].meanAbsFc - sm[a].meanAbsFc || sm[b].total - sm[a].total);
    if (sort === 'name') genes.sort((a, b) => a.localeCompare(b));
    return genes;
  }
  function legend() {
    const sw = (c, g, t) => `<span class="lg-i"><i style="background:${c}">${g}</i>${t}</span>`;
    const base = sw(mix(P.mid, P.up, 0.9), '▲', 'Higher in tumor (significant)') + sw(mix(P.mid, P.down, 0.9), '▼', 'Lower in tumor (significant)') +
      sw(mix(P.mid, P.up, 0.2), '', 'Not significant (faint = direction only)') + sw(P.na, '×', 'No normal samples / no data');
    const scale = `<span class="lg-i lg-scale"><span>log2FC</span><b style="background:linear-gradient(90deg,${P.down},${P.mid},${P.up})"></b><span class="num">−4 … 0 … +4</span></span>`;
    const th = `<span class="lg-i muted">Significant = |log2FC| ≥ ${vth.fc} and q ≤ ${vth.q} (GEPIA2 ${cur.run ? cur.run.th.method : 'ANOVA'})</span>`;
    if (cur.view === 'bubble') return sw(P.up, '●', 'Higher in tumor') + sw(P.down, '●', 'Lower in tumor') + sw(P.normal, '·', 'Not significant') + '<span class="lg-i muted">Bubble size = −log10(q), capped at 50; dot = not in GEPIA2 table (|log2FC| < 1)</span>' + th;
    if (cur.view === 'gene') return sw(P.up, '', 'Tumor median TPM') + sw(P.normal, '', 'Normal median TPM') + '<span class="lg-i">Cancer label ▲ / ▼ = significant</span>' + th;
    if (cur.view === 'heat' || cur.view === 'compare') return base + scale + th;
    return th;
  }
  function tipHTML(g, c) {
    const raw = cur.data.data[g] && cur.data.data[g][c], s = X.status(raw, c, vth), info = X.cancerInfo(c), r = research(g, c);
    const notes = [...info.warnings, ...X.cellNotes(raw, c)];
    return `<div class="tp-h"><b class="gx-mono">${esc(g)}</b> · <b>${c}</b> <span class="muted">${esc(CN[c] ? CN[c].name : '')}</span></div>
      <div class="tp-s st-${s}">${ST[s].g} ${ST[s].l}</div>
      ${raw ? `<table class="tp-t"><tr><td>Median TPM tumor / normal</td><td class="num">${raw[0]} / ${raw[1]}</td></tr>
        <tr><td>log2FC</td><td class="num">${fmtFc(raw[2])}</td></tr><tr><td>q (adj. p)</td><td class="num">${fmtQ(raw[3])}</td></tr>` : '<table class="tp-t">'}
        <tr><td>n tumor / normal</td><td class="num">${info.nTumor} / ${info.nNormal} <span class="muted">(${info.nTcgaNormal} TCGA + ${info.nGtexNormal} GTEx)</span></td></tr>
        ${r ? `<tr><td>Research tool</td><td>${RL[r]}</td></tr>` : ''}</table>
      ${notes.length ? '<ul class="tp-w">' + notes.map(n => `<li>${esc(n)}</li>`).join('') + '</ul>' : ''}`;
  }
  // hover popup (follows the pointer; flips at the edges)
  function tipAt(e, html) {
    const t = $('tip'); t.innerHTML = html; t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight;
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14;
    if (y + h > innerHeight - 8) y = e.clientY - h - 14;
    t.style.left = Math.max(8, x) + 'px'; t.style.top = Math.max(8, y) + 'px';
  }
  const tipOff = () => { $('tip').hidden = true; };
  $('view').addEventListener('mousemove', e => {
    const el = e.target.closest('[data-g][data-c]');
    if (el) tipAt(e, tipHTML(el.dataset.g, el.dataset.c));
    else if (e.target.closest('[data-tip]')) tipAt(e, e.target.closest('[data-tip]').dataset.tip);
    else tipOff();
  });
  $('view').addEventListener('mouseleave', tipOff);
  $('view').addEventListener('click', e => {
    const el = e.target.closest('[data-g]');
    if (el && (cur.view === 'heat' || cur.view === 'bubble' || cur.view === 'rank' || cur.view === 'cancer' || cur.view === 'gap')) {
      cur.gene = el.dataset.g; document.querySelector('#views [data-v="gene"]').click();
    }
  });

  // ---------------- render ----------------
  function empty(title, text) { return `<div class="mx-empty"><div><div class="ic">${I('grid', 22)}</div><b>${title}</b>${text}</div></div>`; }
  function render() {
    tipOff();
    const v = $('view');
    const showTools = ['heat', 'bubble', 'rank'].includes(cur.view);
    $('f-gene').parentElement.hidden = $('f-pat').parentElement.hidden = $('f-sort').parentElement.hidden = !showTools;
    $('x-svg').hidden = $('x-png').hidden = !['heat', 'bubble', 'gene'].includes(cur.view);
    if (!cur.run || !cur.data) {
      $('v-title').textContent = 'Expression'; $('v-sub').textContent = '';
      $('legend').innerHTML = '';
      v.innerHTML = empty('No run open', 'Paste genes on the left and press <b>Start</b>, or open a saved run.'); return;
    }
    const changed = vth.fc !== cur.run.th.fc || vth.q !== cur.run.th.q;
    $('b-asnew').hidden = !changed;
    $('v-title').textContent = cur.run.name;
    const n = Object.keys(cur.data.data).length;
    $('v-sub').innerHTML = `${n} genes · ${fmtD(cur.run.created)}${cur.run.state !== 'done' ? ' · <em>' + cur.run.state + '</em>' : ''}` +
      ((cur.data.unmatched || []).length ? ` · <span class="warn-t" data-tipx>${cur.data.unmatched.length} not found: ${esc(cur.data.unmatched.join(', '))}</span>` : '') +
      ((cur.data.missingTables || []).length ? ` · <span class="warn-t">GEPIA2 table unavailable for ${cur.data.missingTables.join(', ')} (shown as ?) — run again later</span>` : '') +
      ((cur.data.resolved || []).filter(r => r.how !== 'case').length ? ` · renamed: ${esc(cur.data.resolved.filter(r => r.how !== 'case').map(r => r.input + '→' + r.symbol).join(', '))}` : '');
    $('legend').innerHTML = legend();
    if (!n) { v.innerHTML = empty('No results yet', cur.run.state === 'running' ? 'Results appear here as each gene finishes.' : 'This run has no genes with data.'); return; }
    ({ heat: renderHeat, bubble: renderBubble, gene: renderGene, rank: renderRank, compare: renderCompare, cancer: renderCancer, gap: renderGap })[cur.view](v);
  }

  // ---- heatmap (SVG; colours written as attributes so SVG/PNG export is exact) ----
  const CW = 26, RH = 20, LW = 130, TH = 70;
  function svgOpen(w, h, label) { return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, Inter, system-ui, sans-serif" role="img" aria-label="${esc(label)}">`; }
  function colHeads(x0) {
    return CODES.map((c, i) => { const x = x0 + i * CW + CW / 2; return `<text x="${x}" y="${TH - 8}" transform="rotate(-55 ${x} ${TH - 8})" font-size="10.5" fill="${X.hasNormal(c) ? P.muted : P.muted}" font-family="Consolas, monospace" opacity="${X.hasNormal(c) ? 1 : .55}">${c}</text>`; }).join('');
  }
  function renderHeat(v) {
    const genes = orderedGenes(), sm = summaries();
    const w = LW + CODES.length * CW + 120, h = TH + genes.length * RH + 10;
    let s = svgOpen(w, h, 'Heatmap of log2 fold change, genes by cancers') + colHeads(LW);
    s += `<text x="${LW + CODES.length * CW + 10}" y="${TH - 8}" font-size="10.5" fill="${P.muted}">▲ / ▼ · pattern</text>`;
    genes.forEach((g, r) => {
      const y = TH + r * RH, cells = cur.data.data[g];
      s += `<text x="${LW - 8}" y="${y + RH / 2 + 4}" text-anchor="end" font-size="11.5" fill="${P.text}" font-family="Consolas, monospace" data-g="${esc(g)}" class="lnk">${esc(g)}</text>`;
      CODES.forEach((c, i) => {
        const raw = cells[c], st = X.status(raw, c, vth), x = LW + i * CW;
        const fill = cellColor(raw, st);
        s += `<rect x="${x + 1}" y="${y + 1}" width="${CW - 2}" height="${RH - 2}" rx="3" fill="${fill}" data-g="${esc(g)}" data-c="${c}"/>`;
        if (st === 'U' || st === 'D' || st === 'X') {
          const t = raw ? Math.min(Math.abs(raw[2]) / 4, 1) : 0;
          const gc = st === 'X' ? P.muted : (0.35 + 0.65 * t > 0.6 ? '#ffffff' : P.text);
          s += `<text x="${x + CW / 2}" y="${y + RH / 2 + 3.5}" text-anchor="middle" font-size="9.5" fill="${gc}" pointer-events="none">${ST[st].g}</text>`;
        }
      });
      const m = sm[g];
      s += `<text x="${LW + CODES.length * CW + 10}" y="${y + RH / 2 + 4}" font-size="11" fill="${P.text}"><tspan fill="${P.up}">▲</tspan>${m.up} <tspan fill="${P.down}">▼</tspan>${m.down} <tspan fill="${P.muted}">· ${esc(X.PATTERN_LABEL[m.pattern].replace(' (up in some, down in others)', ''))}</tspan></text>`;
    });
    v.innerHTML = '<div class="chart-wrap" id="chart">' + s.replace(/<svg /, '<svg style="min-width:' + w + 'px" ') + '</svg></div>';
  }

  // ---- bubble ----
  function renderBubble(v) {
    const genes = orderedGenes();
    const w = LW + CODES.length * CW + 20, h = TH + genes.length * RH + 10;
    let s = svgOpen(w, h, 'Bubble plot: size = significance, colour = direction') + colHeads(LW);
    CODES.forEach((c, i) => { s += `<line x1="${LW + i * CW + CW / 2}" x2="${LW + i * CW + CW / 2}" y1="${TH}" y2="${h - 10}" stroke="${P.grid}"/>`; });
    genes.forEach((g, r) => {
      const y = TH + r * RH, cells = cur.data.data[g];
      s += `<line x1="${LW}" x2="${LW + CODES.length * CW}" y1="${y + RH / 2}" y2="${y + RH / 2}" stroke="${P.grid}"/>`;
      s += `<text x="${LW - 8}" y="${y + RH / 2 + 4}" text-anchor="end" font-size="11.5" fill="${P.text}" font-family="Consolas, monospace" data-g="${esc(g)}" class="lnk">${esc(g)}</text>`;
      CODES.forEach((c, i) => {
        const raw = cells[c], st = X.status(raw, c, vth), cx = LW + i * CW + CW / 2, cy = y + RH / 2;
        if (st === 'X') { s += `<text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-size="9" fill="${P.muted}" opacity=".6" data-g="${esc(g)}" data-c="${c}">×</text>`; return; }
        if (!raw) return;
        const lq = raw[3] == null ? 0 : Math.min(50, -Math.log10(Math.max(raw[3], 1e-300)));
        const rr = raw[3] == null ? 2 : 2.5 + Math.sqrt(lq / 50) * 6.5;
        const col = st === 'U' ? P.up : st === 'D' ? P.down : P.normal;
        s += `<circle cx="${cx}" cy="${cy}" r="${rr.toFixed(1)}" fill="${col}" fill-opacity="${st === 'N' ? .55 : .9}" stroke="${P.ring}" stroke-width="1.5" data-g="${esc(g)}" data-c="${c}"/>`;
      });
    });
    v.innerHTML = '<div class="chart-wrap" id="chart">' + s.replace(/<svg /, '<svg style="min-width:' + w + 'px" ') + '</svg></div>';
  }

  // ---- single gene (GEPIA2-style grouped bars + table) ----
  let geneLog = false;
  try { geneLog = localStorage.getItem('ex-glog') === '1'; } catch (e) {}
  function renderGene(v) {
    const genes = Object.keys(cur.data.data);
    if (!cur.gene || !cur.data.data[cur.gene]) cur.gene = genes[0];
    const g = cur.gene, cells = cur.data.data[g], sm = X.geneSummary(cells, vth);
    const codes = X.COMPARABLE;
    const val = x => geneLog ? Math.log2(x + 1) : x;
    const max = Math.max(1, ...codes.map(c => cells[c] ? Math.max(val(cells[c][0]), val(cells[c][1])) : 0));
    const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return Math.ceil(max / p) * p; })();
    const BW = 30, L = 56, T = 16, PH = 260, w = L + codes.length * BW + 16, h = T + PH + 70;
    let s = svgOpen(w, h, `Median expression of ${g} in tumor and normal per cancer`);
    for (let k = 0; k <= 4; k++) {
      const yv = nice * k / 4, y = T + PH - PH * k / 4;
      s += `<line x1="${L}" x2="${w - 10}" y1="${y}" y2="${y}" stroke="${P.grid}"/><text x="${L - 6}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="${P.muted}">${+yv.toFixed(2)}</text>`;
    }
    s += `<text x="12" y="${T + PH / 2}" transform="rotate(-90 12 ${T + PH / 2})" text-anchor="middle" font-size="10.5" fill="${P.muted}">${geneLog ? 'log2(TPM + 1)' : 'Median TPM'}</text>`;
    codes.forEach((c, i) => {
      const raw = cells[c], st = X.status(raw, c, vth), x = L + i * BW;
      if (raw) {
        [[raw[0], P.up, 3], [raw[1], P.normal, 15]].forEach(([vv, col, dx]) => {
          const bh = Math.max(vv > 0 ? 1 : 0, PH * val(vv) / nice);
          s += `<rect x="${x + dx}" y="${T + PH - bh}" width="11" height="${bh}" rx="${Math.min(3, bh / 2)}" fill="${col}" data-g="${esc(g)}" data-c="${c}"/>`;
        });
      }
      const lx = x + BW / 2, ly = T + PH + 12;
      const lc = st === 'U' ? P.up : st === 'D' ? P.down : P.muted;
      s += `<text x="${lx}" y="${ly}" transform="rotate(-55 ${lx} ${ly})" text-anchor="end" font-size="10.5" font-family="Consolas, monospace" fill="${lc}" font-weight="${st === 'U' || st === 'D' ? 700 : 400}">${ST[st].g}${c}</text>`;
    });
    const opts = Object.keys(cur.data.data).map(x => `<option ${x === g ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const rows = CODES.map(c => {
      const raw = cells[c], st = X.status(raw, c, vth), info = X.cancerInfo(c), r = research(g, c);
      return `<tr><td class="g">${c}</td><td>${esc(CN[c] ? CN[c].name : '')}</td><td class="num">${raw ? raw[0] : '—'}</td><td class="num">${raw ? raw[1] : '—'}</td><td class="num">${raw ? fmtFc(raw[2]) : '—'}</td><td class="num">${raw ? fmtQ(raw[3]) : '—'}</td>
        <td><span class="stb st-${st}">${ST[st].g} ${ST[st].l}</span></td><td class="num">${info.nTumor} / ${info.nNormal}</td><td>${info.source}</td><td>${r ? RL[r] : '<span class="muted">—</span>'}</td>
        <td class="why">${esc([...info.warnings, ...X.cellNotes(raw, c)].join(' · '))}</td></tr>`;
    }).join('');
    v.innerHTML = `<div class="gene-head"><label class="field inl"><span>Gene</span><select id="g-pick">${opts}</select></label>
        <label class="chk"><input type="checkbox" id="g-log" ${geneLog ? 'checked' : ''}> log2(TPM+1) scale</label>
        <span class="muted"><b class="${'st-U'}">▲ ${sm.up}</b> up · <b class="st-D">▼ ${sm.down}</b> down of ${sm.tested} cancers · mean |log2FC| ${sm.meanAbsFc} · ${X.PATTERN_LABEL[sm.pattern]}</span>
        <a class="btn ghost" target="_blank" rel="noopener" href="http://gepia2.cancer-pku.cn/#general">Open GEPIA2 ${I('external', 13)}</a></div>
      <div class="chart-wrap" id="chart">${s}</svg></div>
      <div class="r-table-wrap"><table class="r-table"><thead><tr><th>Cancer</th><th>Name</th><th>Tumor TPM</th><th>Normal TPM</th><th>log2FC</th><th>q</th><th>Direction</th><th>n T / N</th><th>Normals</th><th>Research</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    $('g-pick').onchange = e => { cur.gene = e.target.value; render(); };
    $('g-log').onchange = e => { geneLog = e.target.checked; try { localStorage.setItem('ex-glog', geneLog ? '1' : '0'); } catch (er) {} render(); };
  }

  // ---- rankings ----
  function bar(vv, max, col) { return `<span class="mbar"><i style="width:${max ? Math.round(vv / max * 100) : 0}%;background:${col}"></i></span>`; }
  function renderRank(v) {
    const sub = {}; orderedGenes().forEach(g => { sub[g] = cur.data.data[g]; });
    const rk = X.rankings(sub, vth);
    const maxN = Math.max(1, ...rk.byCount.map(x => x.total)), maxE = Math.max(1, ...rk.byEffect.map(x => x.meanAbsFc)), maxC = Math.max(1, ...rk.cancers.map(x => x.total));
    const gRow = (x, i, key) => `<tr data-g="${esc(x.gene)}" class="lnk"><td class="num">${i + 1}</td><td class="g">${esc(x.gene)}</td>
      <td class="num">${key === 'n' ? `<b>${x.total}</b> ${bar(x.total, maxN, P.up)}` : `<b>${x.meanAbsFc}</b> ${bar(x.meanAbsFc, maxE, P.up)}`}</td>
      <td class="num"><span class="st-U">▲${x.up}</span> <span class="st-D">▼${x.down}</span></td><td>${esc(X.PATTERN_LABEL[x.pattern])}</td><td class="g">${x.top.join(', ')}</td></tr>`;
    const head = k => `<thead><tr><th>#</th><th>Gene</th><th>${k}</th><th>Up / down</th><th>Pattern</th><th>Top cancers</th></tr></thead>`;
    v.innerHTML = `<div class="rank-grid">
      <section><h3>Genes by number of affected cancers</h3><div class="r-table-wrap"><table class="r-table" data-csv="by-count">${head('Cancers')}<tbody>${rk.byCount.map((x, i) => gRow(x, i, 'n')).join('')}</tbody></table></div></section>
      <section><h3>Genes by effect size (mean |log2FC|, significant cancers)</h3><div class="r-table-wrap"><table class="r-table" data-csv="by-effect">${head('Mean |log2FC|')}<tbody>${rk.byEffect.map((x, i) => gRow(x, i, 'e')).join('')}</tbody></table></div></section>
      <section><h3>Cancers by number of affected genes</h3><div class="r-table-wrap"><table class="r-table" data-csv="cancers"><thead><tr><th>#</th><th>Cancer</th><th>Genes</th><th>Up / down</th><th>Normals</th></tr></thead><tbody>
        ${rk.cancers.map((x, i) => { const info = X.cancerInfo(x.code); return `<tr class="lnk" data-cancer="${x.code}"><td class="num">${i + 1}</td><td class="g">${x.code}</td><td class="num"><b>${x.total}</b> ${bar(x.total, maxC, P.down)}</td><td class="num"><span class="st-U">▲${x.up}</span> <span class="st-D">▼${x.down}</span></td><td>${info.source}${info.conf !== 'H' ? ' <span class="gx-chip warn">' + (info.conf === 'L' ? 'low n' : 'caution') + '</span>' : ''}</td></tr>`; }).join('')}
      </tbody></table></div></section></div>`;
    v.querySelectorAll('[data-cancer]').forEach(tr => tr.onclick = () => { cur.cancer = tr.dataset.cancer; document.querySelector('#views [data-v="cancer"]').click(); });
  }

  // ---- compare: selected genes side by side + two runs ----
  function renderCompare(v) {
    const all = Object.keys(cur.data.data);
    cur.cmpGenes = cur.cmpGenes.filter(g => cur.data.data[g]);
    const sel = cur.cmpGenes;
    const live = runs.filter(r => !r.deletedAt);
    const runOpts = s => live.map(r => `<option value="${r.id}" ${r.id === s ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    const cell = (g, c) => {
      const raw = cur.data.data[g][c], st = X.status(raw, c, vth), fill = cellColor(raw, st);
      const t = raw ? Math.min(Math.abs(raw[2]) / 4, 1) : 0, strong = (st === 'U' || st === 'D') && 0.35 + 0.65 * t > 0.6;
      return `<td class="cmp-c" style="background:${fill};color:${strong ? '#fff' : P.text}" data-g="${esc(g)}" data-c="${c}">${raw ? ST[st].g + ' ' + raw[2].toFixed(1) : ST[st].g || '—'}</td>`;
    };
    v.innerHTML = `<div class="cmp-pick"><span class="muted">Genes to compare:</span> ${sel.map(g => `<span class="gx-chip">${esc(g)} <button class="chip-x" data-rm="${esc(g)}" aria-label="Remove ${esc(g)}">×</button></span>`).join(' ')}
        <select id="cmp-add"><option value="">+ add gene</option>${all.filter(g => !sel.includes(g)).map(g => `<option>${esc(g)}</option>`).join('')}</select></div>
      ${sel.length ? `<div class="r-table-wrap"><table class="r-table cmp-t" data-csv="compare"><thead><tr><th>Cancer</th>${sel.map(g => `<th class="g">${esc(g)}</th>`).join('')}</tr></thead><tbody>
        ${CODES.map(c => `<tr><td class="g">${c}</td>${sel.map(g => cell(g, c)).join('')}</tr>`).join('')}
        <tr class="sumrow"><td>Summary</td>${sel.map(g => { const m = X.geneSummary(cur.data.data[g], vth); return `<td><span class="st-U">▲${m.up}</span> <span class="st-D">▼${m.down}</span><br><small>${esc(X.PATTERN_LABEL[m.pattern])}</small></td>`; }).join('')}</tr>
      </tbody></table></div>` : '<p class="muted">Add genes to compare them side by side.</p>'}
      <h3 class="cmp-runs-h">Compare two runs</h3>
      <div class="cmp-pick"><label class="field inl"><span>Run A</span><select id="cmp-a">${runOpts(cur.cmpA || cur.run.id)}</select></label>
        <label class="field inl"><span>Run B</span><select id="cmp-b"><option value="">— pick —</option>${runOpts(cur.cmpB)}</select></label></div>
      <div id="cmp-runs"></div>`;
    v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { cur.cmpGenes = sel.filter(g => g !== b.dataset.rm); render(); });
    $('cmp-add').onchange = e => { if (e.target.value) { cur.cmpGenes.push(e.target.value); render(); } };
    $('cmp-a').onchange = e => { cur.cmpA = e.target.value; render(); };
    $('cmp-b').onchange = e => { cur.cmpB = e.target.value; render(); };
    compareRuns();
  }
  async function compareRuns() {
    const a = cur.cmpA || cur.run.id, b = cur.cmpB; const box = $('cmp-runs'); if (!box) return;
    if (!b) { box.innerHTML = '<p class="muted">Pick run B to see which genes and cells differ (different genes or thresholds).</p>'; return; }
    const ra = runs.find(r => r.id === a), rb = runs.find(r => r.id === b);
    const d = await get(['ex:run:' + a, 'ex:run:' + b]);
    const res = X.compareRuns(d['ex:run:' + a] || { data: {} }, d['ex:run:' + b] || { data: {} }, { ...X.DEFAULTS, ...ra.th }, { ...X.DEFAULTS, ...rb.th });
    const rows = res.rows.filter(r => !r.inA || !r.inB || r.diffs.length);
    box.innerHTML = `<p>A: <b>${esc(ra.name)}</b> (|FC|≥${ra.th.fc}, q≤${ra.th.q}, ${ra.th.method}) · B: <b>${esc(rb.name)}</b> (|FC|≥${rb.th.fc}, q≤${rb.th.q}, ${rb.th.method})<br>
      ${res.rows.length} genes in total · ${res.onlyA} only in A · ${res.onlyB} only in B · ${rows.length} with any difference.</p>
      ${rows.length ? `<div class="r-table-wrap"><table class="r-table" data-csv="run-compare"><thead><tr><th>Gene</th><th>A (▲/▼)</th><th>B (▲/▼)</th><th>Cells that changed</th></tr></thead><tbody>
      ${rows.slice(0, 500).map(r => `<tr><td class="g">${esc(r.gene)}</td><td>${r.a ? '▲' + r.a.up + ' ▼' + r.a.down : '<span class="muted">not in A</span>'}</td><td>${r.b ? '▲' + r.b.up + ' ▼' + r.b.down : '<span class="muted">not in B</span>'}</td>
        <td class="g">${r.diffs.map(x => `${x.code} ${ST[x.a].g || 'ns'}→${ST[x.b].g || 'ns'}`).join(', ')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No differences.</p>'}`;
  }

  // ---- by cancer ----
  function renderCancer(v) {
    const c = cur.cancer, info = X.cancerInfo(c), list = X.cancerView(cur.data.data, c, vth);
    const sig = list.filter(x => x.s === 'U' || x.s === 'D');
    v.innerHTML = `<div class="gene-head"><label class="field inl"><span>Cancer</span><select id="c-pick">${CODES.map(x => `<option value="${x}" ${x === c ? 'selected' : ''}>${x} — ${esc(CN[x] ? CN[x].name : '')}</option>`).join('')}</select></label>
      <span class="muted">${info.nTumor} tumor vs ${info.nNormal} normal (${info.nTcgaNormal} TCGA + ${info.nGtexNormal} GTEx${info.gtexTissue ? ' ' + esc(info.gtexTissue) : ''}) · <b>${sig.length}</b> significant genes</span></div>
      ${info.warnings.length ? `<div class="banner inline">${I('alert', 15)}<div>${info.warnings.map(esc).join(' · ')}</div></div>` : ''}
      ${!X.hasNormal(c) ? '' : `<div class="r-table-wrap"><table class="r-table" data-csv="cancer-${c}"><thead><tr><th>#</th><th>Gene</th><th>Direction</th><th>log2FC</th><th>q</th><th>Tumor TPM</th><th>Normal TPM</th><th>Research</th></tr></thead><tbody>
      ${list.map((x, i) => `<tr class="lnk" data-g="${esc(x.gene)}"><td class="num">${i + 1}</td><td class="g">${esc(x.gene)}</td><td><span class="stb st-${x.s}">${ST[x.s].g} ${ST[x.s].l}</span></td>
        <td class="num">${x.raw ? fmtFc(x.raw[2]) : '—'}</td><td class="num">${x.raw ? fmtQ(x.raw[3]) : '—'}</td><td class="num">${x.raw ? x.raw[0] : '—'}</td><td class="num">${x.raw ? x.raw[1] : '—'}</td>
        <td>${research(x.gene, c) ? RL[research(x.gene, c)] : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>`}`;
    $('c-pick').onchange = e => { cur.cancer = e.target.value; render(); };
  }

  // ---- research gap ----
  function renderGap(v) {
    const gap = X.researchGap(cur.data.data, research, vth);
    const checked = Object.keys(cur.data.data).filter(g => CODES.some(c => research(g, c))).length;
    v.innerHTML = `<div class="banner inline hyp">${I('info', 15)}<div><b>Hypothesis-generating only:</b> a large expression change is not evidence of function. These are gene × cancer pairs where the research tool found ❌ no research or ◐ mention only, AND GEPIA2 shows a significant change with |log2FC| ≥ <input type="number" id="gap-fc" min="1" step="0.5" value="${vth.gapFc}" aria-label="Minimum log2FC for gaps">.</div></div>
      <p class="muted">${checked} of ${Object.keys(cur.data.data).length} genes in this run have research-tool results (gene × cancer, or pan-cancer which applies to every cancer). Ranked by confidence of the expression call (normal-sample quality), then |log2FC|.</p>
      ${gap.length ? `<div class="r-table-wrap"><table class="r-table" data-csv="research-gap"><thead><tr><th>#</th><th>Gene</th><th>Cancer</th><th>Research</th><th>Direction</th><th>log2FC</th><th>q</th><th>Confidence</th><th>Caveats</th></tr></thead><tbody>
      ${gap.map((x, i) => `<tr class="lnk" data-g="${esc(x.gene)}"><td class="num">${i + 1}</td><td class="g">${esc(x.gene)}</td><td class="g">${x.code}</td><td>${RL[x.research]}</td><td><span class="stb st-${x.s}">${ST[x.s].g} ${ST[x.s].l}</span></td>
        <td class="num">${fmtFc(x.fc)}</td><td class="num">${fmtQ(x.q)}</td><td><span class="gx-conf" data-c="${x.conf}"><i></i><i></i><i></i></span> ${{ H: 'High', M: 'Medium', L: 'Low' }[x.conf]}</td><td class="why">${esc(x.warnings.join(' · '))}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted">${checked ? 'No pairs pass the filters.' : 'None of these genes has research-tool results yet. Check them in the Research tab first.'}</p>`}`;
    $('gap-fc').onchange = e => { vth.gapFc = Math.max(1, +e.target.value || 2); render(); };
  }

  // ---------------- export ----------------
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const fileBase = () => (cur.run ? cur.run.name : 'expression').replace(/[^\w.-]+/g, '_') + '_' + cur.view;
  function chartSvg() {
    const svg = document.querySelector('#chart svg'); if (!svg) return null;
    const c = svg.cloneNode(true); c.removeAttribute('style');
    c.insertAdjacentHTML('afterbegin', `<rect width="100%" height="100%" fill="${P.bg}"/>`);
    c.querySelectorAll('[data-g],[data-c],[class]').forEach(n => { n.removeAttribute('data-g'); n.removeAttribute('data-c'); n.removeAttribute('class'); });
    return new XMLSerializer().serializeToString(c);
  }
  $('x-svg').onclick = () => { const s = chartSvg(); if (s) download(fileBase() + '.svg', new Blob([s], { type: 'image/svg+xml' })); };
  $('x-png').onclick = () => {
    const s = chartSvg(); if (!s) return;
    const img = new Image(), svg = document.querySelector('#chart svg');
    const w = +svg.getAttribute('width'), h = +svg.getAttribute('height'), k = 2;
    img.onload = () => { const cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; const x = cv.getContext('2d'); x.scale(k, k); x.drawImage(img, 0, 0); cv.toBlob(b => download(fileBase() + '.png', b)); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  };
  const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  $('x-csv').onclick = () => {
    if (!cur.run) return;
    let lines;
    if (cur.view === 'heat' || cur.view === 'bubble' || cur.view === 'gene') {
      const genes = cur.view === 'gene' ? [cur.gene] : orderedGenes();
      lines = [['gene', 'cancer', 'tumor_median_tpm', 'normal_median_tpm', 'log2fc', 'q', 'direction', 'n_tumor', 'n_normal', 'normal_source', 'research_status', 'warnings', 'value_source']];
      genes.forEach(g => CODES.forEach(c => {
        const raw = cur.data.data[g][c], st = X.status(raw, c, vth), info = X.cancerInfo(c), r = research(g, c);
        lines.push([g, c, raw && raw[0], raw && raw[1], raw && raw[2], raw && raw[3], ST[st].l, info.nTumor, info.nNormal, info.source, r ? RL[r] : '',
          [...info.warnings, ...X.cellNotes(raw, c)].join('; '), raw ? (raw[4] === 'de' ? 'GEPIA2 ' + cur.run.th.method + ' table' : 'GEPIA2 barplot medians') : '']);
      }));
      lines.push([], ['# thresholds', `|log2FC|>=${vth.fc}`, `q<=${vth.q}`, cur.run.th.method], ['# source', cur.run.source.dataset], ['# run', cur.run.name, cur.run.created]);
    } else {
      const tables = [...document.querySelectorAll('#view table[data-csv]')];
      lines = [];
      tables.forEach(t => { lines.push(['# ' + t.dataset.csv]); t.querySelectorAll('tr').forEach(tr => lines.push([...tr.children].map(td => td.innerText.replace(/\s+/g, ' ').trim()))); lines.push([]); });
    }
    download(fileBase() + '.csv', new Blob(['﻿' + lines.map(l => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv' }));
  };

  // ---------------- boot ----------------
  (async () => {
    let theme = 'dark'; try { theme = localStorage.getItem('gx-theme') || 'dark'; } catch (e) {}
    const d = await get(['ex:ui', 'hgnc']);
    hgnc = d.hgnc || null;
    $('in-fc').value = X.DEFAULTS.fc; $('in-q').value = X.DEFAULTS.q;
    await Promise.all([loadRuns(), loadSets(), loadIdx()]);
    // a run that was 'running' when the page closed is resumable
    const job = (await get('ex:job'))['ex:job'];
    runs.forEach(r => { if (r.state === 'running' && !(job && job.runId === r.id)) r.state = 'paused'; });
    try { const v = localStorage.getItem('ex-view'); if (v && document.querySelector(`#views [data-v="${v}"]`)) { cur.view = v; document.querySelectorAll('#views .tab').forEach(x => x.classList.toggle('on', x.dataset.v === v)); } } catch (e) {}
    applyTheme(theme);
    renderRuns(); renderSets(); renderDataInfo(); updateStartBtn();
    let last = null; try { last = localStorage.getItem('ex-run'); } catch (e) {}
    const first = runs.find(r => r.id === last && !r.deletedAt) || runs.find(r => !r.deletedAt);
    if (first) openRun(first.id); else render();
    const qs = new URLSearchParams(location.search);
    if (qs.get('genes')) { $('in-genes').value = qs.get('genes').split(',').join('\n'); }
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (Object.keys(ch).some(k => k.startsWith('idx:'))) loadIdx().then(() => { if (src === 'research') renderResearchPicker(); if (cur.view === 'gap') render(); });
    });
  })();
})();
