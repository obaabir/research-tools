// GEPIA Paper Checker v3 — GEPIA page panel
//  * Auto-selects genes from the FULL GEPIA table (Log2FC > 2, adjp < 0.05, no "." in the name)
//  * "Check on Scholar" sends the selected genes x the cancer shown on GEPIA to the batch dashboard
//  * Shows each gene's result for THIS cancer: ✅ research / ◐ mention / ❌ no research / ⚠️ unclear,
//    with the Scholar evidence on hover. Google Scholar is the only research source.
(() => {
  if (window.__gpcLoaded) return;
  window.__gpcLoaded = true;

  const CANCERS = window.GPC_CANCERS || {};
  const UI = window.GPC_UI;
  const S = chrome.storage.local;
  // After the extension is reloaded/updated, this already-open page keeps the OLD script, which can no longer talk
  // to the extension (every button would silently do nothing). Detect it and tell the user to refresh the page.
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const STALE = 'Paper Checker was updated or reloaded. Press F5 to refresh this GEPIA page, then try again. (You can also open the dashboard from the extension icon in the toolbar.)';
  function send(msg) {
    if (!alive()) { staleNotice(); return false; }
    try { chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError); return true; } catch (e) { staleNotice(); return false; }
  }
  function staleNotice() {
    const el = document.querySelector('#gpc-panel .gpc-status');
    if (el) { el.textContent = '⚠ ' + STALE; el.style.color = '#F5B544'; } else alert(STALE);
  }
  const get = k => new Promise(r => S.get(k, r));
  const set = o => new Promise(r => S.set(o, r));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------------- state ----------------
  const cfg = { fc: 2, adjp: 0.05, skipDot: true };
  const selected = new Set();
  const info = new Map();      // gene -> { gene, ensg, fc, adjp }
  let idxMap = {};             // gene -> 'R'|'M'|'N'|'U' (+'*') for the current cancer
  let queued = new Set();      // "GENE|CANCER" still waiting in the batch
  let job = { combos: [], pos: 0, state: 'idle' };
  let hideMarks = false;
  let message = '';

  let mode = 'pancancer';                                   // same default as lib/rules.js; follows Dashboard → Settings
  const gepiaDataset = () => (document.getElementById('degenes_select') || {}).value || '';
  // the column a gene is checked in: PAN (pan-cancer mode) or the cancer chosen on GEPIA
  // NOTE 9: genes from a cancer list are always checked for THAT cancer (e.g. KICH), never only "pan-cancer"
  const dataset = () => gepiaDataset();
  const quote = s => '"' + String(s).replace(/"/g, '') + '"';
  const manualQuery = g => {
    const c = CANCERS[dataset()];
    return c ? `${quote(g)} (${c.synonyms.slice(0, 3).map(quote).join(' OR ')})` : quote(g);
  };

  // ---------------- full table (GEPIA keeps it in the Download link) ----------------
  function readFullTable() {
    const a = [...document.querySelectorAll('a[download]')]
      .find(x => x.href.startsWith('data:') && x.href.includes('Gene%20Symbol'));
    if (!a) return null;
    let text;
    try { text = decodeURIComponent(a.href.slice(a.href.indexOf(',') + 1)); } catch (e) { return null; }
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    const head = lines.shift().split('\t').map(h => h.trim());
    const iS = head.indexOf('Gene Symbol'), iI = head.indexOf('Gene ID');
    const iF = head.findIndex(h => /log2/i.test(h)), iP = head.findIndex(h => /^adjp/i.test(h));
    if (iS < 0 || iF < 0 || iP < 0) return null;
    return lines.map(l => {
      const c = l.split('\t');
      return { gene: (c[iS] || '').trim(), ensg: (c[iI] || '').trim().split('.')[0], fc: parseFloat(c[iF]), adjp: parseFloat(c[iP]) };
    }).filter(r => r.gene);
  }
  function syncInfo() {
    const rows = readFullTable();
    if (rows) rows.forEach(r => info.set(r.gene, r));
    return rows;
  }
  const hasDot = g => g.includes('.');
  const passes = r => !!r && !(cfg.skipDot && hasDot(r.gene)) && r.fc > cfg.fc && r.adjp < cfg.adjp;

  // ---------------- table injection ----------------
  function columnIndexes(table) {
    const heads = table.tHead ? [...table.tHead.rows[table.tHead.rows.length - 1].cells] : [];
    const find = re => heads.findIndex(th => re.test(th.textContent.trim()));
    return { sym: find(/^gene\s*symbol/i), id: find(/^gene\s*id/i), fc: find(/log2/i), p: find(/^adjp/i) };
  }

  function inject() {
    let sawTable = false;
    document.querySelectorAll('table').forEach(table => {
      const idx = columnIndexes(table);
      if (idx.sym < 0) return;
      sawTable = true;
      table.querySelectorAll('tbody tr').forEach(tr => {
        const cell = tr.cells[idx.sym];
        if (!cell || cell.colSpan > 1 || cell.querySelector('.gpc-cb')) return;
        const gene = cell.textContent.trim();
        if (!gene || /\s/.test(gene)) return;
        if (!info.has(gene)) {
          const txt = i => (i >= 0 && tr.cells[i] ? tr.cells[i].textContent.trim() : '');
          info.set(gene, { gene, ensg: txt(idx.id).split('.')[0], fc: parseFloat(txt(idx.fc)), adjp: parseFloat(txt(idx.p)) });
        }
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'gpc-cb';
        cb.dataset.gene = gene;
        cb.checked = selected.has(gene);
        cb.title = 'Select for the Scholar check';
        cb.addEventListener('click', e => e.stopPropagation());
        cb.addEventListener('change', () => {
          cb.checked ? selected.add(gene) : selected.delete(gene);
          syncCheckbox(gene);
          updatePanel();
        });
        cell.insertBefore(cb, cell.firstChild);

        const tools = document.createElement('span');
        tools.className = 'gpc-tools gx';
        tools.dataset.theme = 'light';            // GEPIA's table is white -> light tokens for in-table badges
        const badge = document.createElement('span');
        badge.className = 'gpc-badge';
        badge.dataset.gene = gene;
        const gs = document.createElement('a');
        gs.className = 'gpc-gs';
        gs.target = '_blank';
        gs.rel = 'noopener';
        gs.textContent = 'GS';
        gs.dataset.gene = gene;
        tools.append(badge, gs);
        tools.addEventListener('click', e => e.stopPropagation());
        cell.appendChild(tools);
        renderGene(gene);
      });
    });
    if (sawTable) syncInfo();
  }

  function syncCheckbox(gene) {
    document.querySelectorAll(`.gpc-cb[data-gene="${CSS.escape(gene)}"]`).forEach(c => { c.checked = selected.has(gene); });
  }
  function syncAllCheckboxes() {
    document.querySelectorAll('.gpc-cb').forEach(c => { c.checked = selected.has(c.dataset.gene); });
  }

  const ROW = { R: 'gpc-row-has', M: 'gpc-row-mention', N: 'gpc-row-novel', U: 'gpc-row-unclear' };
  function renderGene(gene) {
    const v = idxMap[gene];
    const key = gene + '|' + dataset();
    const sel = `[data-gene="${CSS.escape(gene)}"]`;
    document.querySelectorAll('.gpc-badge' + sel).forEach(b => {
      const tr = b.closest('tr');
      if (tr) tr.classList.remove('gpc-row-has', 'gpc-row-mention', 'gpc-row-novel', 'gpc-row-unclear');
      b.className = 'gpc-badge';
      delete b.dataset.k;
      b.removeAttribute('tabindex');
      if (hideMarks) { b.style.display = 'none'; return; }
      if (v) {
        const s = UI.parseIdx(v);
        b.innerHTML = UI.badge(s.letter, s.conf, s.over);
        b.dataset.k = key;
        b.tabIndex = 0;
        b.style.display = '';
        if (tr) tr.classList.add(ROW[s.letter]);
      } else if (queued.has(key)) {
        b.innerHTML = UI.badge('Q');
        b.style.display = '';
      } else {
        b.style.display = 'none';
      }
    });
    document.querySelectorAll('.gpc-gs' + sel).forEach(a => {
      a.href = UI.scholarSearchUrl(manualQuery(gene));
      a.title = `Open Google Scholar: ${manualQuery(gene)}`;
    });
  }
  function renderAll() {
    const genes = new Set([...document.querySelectorAll('.gpc-badge')].map(b => b.dataset.gene));
    genes.forEach(renderGene);
  }

  // ---------------- data from the batch ----------------
  let lastCancer = '', lastList = '';
  async function loadIdx() {
    const c = dataset();
    lastCancer = c;
    if (!lastList) lastList = gepiaDataset();
    idxMap = c ? ((await get('idx:' + c))['idx:' + c] || {}) : {};
  }
  function refreshQueued() {
    queued = new Set((job.combos || []).slice(job.pos || 0));
  }

  // ---------------- panel ----------------
  const panel = document.createElement('div');
  panel.id = 'gpc-panel';
  panel.className = 'gx-glass';
  panel.dataset.theme = 'dark';
  panel.innerHTML = `
    <div class="gpc-head">
      <span class="gpc-logo">${GX_ICON('logo', 18)}</span>
      <span class="gpc-title">Paper Checker <small>Gene × Cancer · research check</small></span>
      <span class="gpc-toggle">–</span>
    </div>
    <div class="gpc-body">
      <div class="gpc-tabs">
        <button data-v="check" class="gpc-on">Check</button>
        <button data-v="saved">No research (<span class="gpc-nsaved">0</span>)</button>
      </div>
      <div class="gpc-view gpc-v-check">
        <div class="gpc-cancer">Cancer: <b class="gpc-ds">—</b></div>
        <div class="gpc-grid">
          <label>Log2FC &gt;<input type="number" step="0.1" class="gpc-fc"></label>
          <label>adjp &lt;<input type="number" step="0.01" class="gpc-adjp"></label>
        </div>
        <label class="gpc-chk"><input type="checkbox" class="gpc-dot"> Skip genes with a dot ( . )</label>
        <button class="gpc-auto gpc-primary">⚡ Auto-select from full table</button>
        <div class="gpc-row">
          <button class="gpc-page">☑ Select page</button>
          <button class="gpc-clear">☐ Unselect all</button>
          <button class="gpc-reset" title="Hide all marks and unselect everything">↺ Reset</button>
        </div>
        <button class="gpc-start gpc-gold">▶ Check on Scholar (0)</button>
        <button class="gpc-dash">📊 Open dashboard</button>
        <button class="gpc-proj" title="Send this cancer's COMPLETE differential-genes list (all pages) to a Projects dashboard">📁 Send full list to Projects</button>
        <div class="gpc-progress"><div></div></div>
        <div class="gpc-status"></div>
        <div class="gpc-summary"></div>
      </div>
      <div class="gpc-view gpc-v-saved" hidden>
        <div class="gpc-hint">This cancer — genes with ❌ no relevant research or ◐ mention only (hover for evidence):</div>
        <div class="gpc-list"></div>
        <div class="gpc-row">
          <button class="gpc-csv gpc-primary">⬇ Excel / Sheets</button>
          <button class="gpc-copy">Copy</button>
        </div>
        <div class="gpc-hint">All cancers, overrides and the full matrix are in the dashboard.</div>
        <div class="gpc-status2"></div>
      </div>
    </div>`;
  document.body.appendChild(panel);
  const $ = s => panel.querySelector(s);

  function fillSettings() {
    $('.gpc-fc').value = cfg.fc;
    $('.gpc-adjp').value = cfg.adjp;
    $('.gpc-dot').checked = cfg.skipDot;
  }
  function saveCfg() { set({ cfg: { ...cfg } }); }
  function flash(t) { message = t; updatePanel(); }
  let flashTimer = null;
  function flash2(t) {
    $('.gpc-status2').textContent = t;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { $('.gpc-status2').textContent = ''; }, 6000);
  }

  $('.gpc-head').addEventListener('click', () => {
    const min = panel.classList.toggle('gpc-min');
    $('.gpc-toggle').textContent = min ? '+' : '–';
    try { localStorage.setItem('gpc_min', min ? '1' : '0'); } catch (e) {}
  });
  try { if (localStorage.getItem('gpc_min') === '1') { panel.classList.add('gpc-min'); $('.gpc-toggle').textContent = '+'; } } catch (e) {}

  panel.querySelectorAll('.gpc-tabs button').forEach(b => b.addEventListener('click', () => {
    panel.querySelectorAll('.gpc-tabs button').forEach(x => x.classList.toggle('gpc-on', x === b));
    $('.gpc-v-check').hidden = b.dataset.v !== 'check';
    $('.gpc-v-saved').hidden = b.dataset.v !== 'saved';
    updatePanel();
  }));

  $('.gpc-fc').addEventListener('change', e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { cfg.fc = v; saveCfg(); } fillSettings(); });
  $('.gpc-adjp').addEventListener('change', e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { cfg.adjp = v; saveCfg(); } fillSettings(); });
  $('.gpc-dot').addEventListener('change', e => { cfg.skipDot = e.target.checked; saveCfg(); });

  $('.gpc-auto').addEventListener('click', () => {
    const rows = syncInfo();
    if (!rows) { flash('আগে GEPIA-তে "List" চাপো, টেবিল আসার পর এই বাটন চাপো।'); return; }
    const dots = rows.filter(r => cfg.skipDot && hasDot(r.gene)).length;
    const pick = rows.filter(passes).map(r => r.gene);
    selected.clear();
    pick.forEach(g => selected.add(g));
    syncAllCheckboxes();
    flash(`পুরো টেবিলে ${rows.length}টা gene → ${pick.length}টা select হয়েছে (Log2FC > ${cfg.fc}, adjp < ${cfg.adjp}` +
      (cfg.skipDot ? `, ডট-ওয়ালা ${dots}টা বাদ` : '') + ')। এখন "Check on Scholar" চাপো।');
  });
  function pageGenes() {
    const ok = [], dots = [], weak = [];
    document.querySelectorAll('.gpc-cb').forEach(c => {
      if (c.offsetParent === null) return;
      const g = c.dataset.gene, r = info.get(g);
      if (passes(r)) ok.push(g);
      else if (cfg.skipDot && hasDot(g)) dots.push(g);
      else weak.push(g);
    });
    return { ok, dots, weak };
  }
  $('.gpc-page').addEventListener('click', () => {
    const { ok, dots, weak } = pageGenes();
    const allOn = ok.length && ok.every(g => selected.has(g));
    if (allOn) {
      document.querySelectorAll('.gpc-cb').forEach(c => { if (c.offsetParent !== null) selected.delete(c.dataset.gene); });
      syncAllCheckboxes();
      flash('এই পেজের সব gene unselect হয়েছে।');
      return;
    }
    ok.forEach(g => selected.add(g));
    syncAllCheckboxes();
    const why = [];
    if (dots.length) why.push(`ডট-ওয়ালা ${dots.length}টা (${dots.slice(0, 3).join(', ')}${dots.length > 3 ? '…' : ''})`);
    if (weak.length) why.push(`Log2FC/adjp শর্তে পড়েনি ${weak.length}টা`);
    flash(`এই পেজ থেকে ${ok.length}টা select হয়েছে।` + (why.length ? ` বাদ: ${why.join('; ')}।` : ''));
  });
  $('.gpc-clear').addEventListener('click', () => {
    selected.clear();
    syncAllCheckboxes();
    flash('সব gene unselect হয়েছে।');
  });
  $('.gpc-reset').addEventListener('click', () => {
    selected.clear();
    hideMarks = true;
    syncAllCheckboxes();
    renderAll();
    flash('↺ টেবিল আবার স্বাভাবিক। (ফলাফল dashboard-এ রাখা আছে)');
  });

  // send selected genes x current cancer to the batch
  $('.gpc-start').addEventListener('click', async () => {
    if (!alive()) { staleNotice(); return; }
    const c = dataset();
    if (!CANCERS[c]) { flash('GEPIA-তে কোনো cancer (Dataset) বেছে List চাপো।'); return; }
    if (!selected.size) { flash('কোনো gene select করা নেই।'); return; }
    // ONLY the selected genes go to Research, numbered by their row in GEPIA's full list (source order)
    const rows = syncInfo() || [];
    const listCancer = gepiaDataset() || c;
    const items = GPC_BATCH.serials([...selected], rows.map(r => r.gene));
    const keys = items.map(x => x.g + '|' + c);
    const d = await get(['inbox', 'batch', 'savedResults']);
    await set({ inbox: (d.inbox || []).concat(keys),
                batch: GPC_BATCH.mergeBatch(d.batch, { cancer: listCancer, code: c, genes: items }),
                savedResults: GPC_BATCH.addSaved(d.savedResults, listCancer, c, items) });
    hideMarks = false;
    keys.forEach(k => queued.add(k));
    selected.clear();                       // sent -> selection starts empty again (no stale re-sends)
    syncAllCheckboxes();
    renderAll(); updatePanel();
    send({ type: 'openDashboard', focus: false });
    flash(`${keys.length}টা gene (${c}) Research-এ পাঠানো হয়েছে। Selection খালি করা হলো। ` +
          'আগে চেক হওয়া gene আবার চেক হবে না।');
  });
  // full Download data (all rows, not only the visible page) -> Projects page import dialog
  $('.gpc-proj').addEventListener('click', () => {
    const a = [...document.querySelectorAll('a[download]')].find(x => x.href.startsWith('data:') && x.href.includes('Gene%20Symbol'));
    const code = gepiaDataset();
    const status = t => { $('.gpc-status').textContent = t; };
    if (!a || !code) { status('Open Differential Genes, pick a cancer and press "List" first.'); return; }
    let text = ''; try { text = decodeURIComponent(a.href.slice(a.href.indexOf(',') + 1)); } catch (e) { status('Could not read the GEPIA2 download data.'); return; }
    const params = { method: (document.querySelector('#degenes_anova') || {}).checked === false ? 'LIMMA' : 'ANOVA',
      fcCutoff: parseFloat((document.getElementById('degenes_fccutoff') || {}).value) || 1, qCutoff: parseFloat((document.getElementById('degenes_qcutoff') || {}).value) || 0.01 };
    if (!alive()) { staleNotice(); return; }
    chrome.storage.local.set({ projInbox: { cancer: code, text, params, at: Date.now(), source: 'GEPIA2 page (Differential Genes download data)' } }, () =>
      send({ type: 'openPage', page: 'projects.html', focus: true }));
  });
  $('.gpc-dash').addEventListener('click', () => send({ type: 'openDashboard', focus: true }));

  // ---------------- saved / export for this cancer ----------------
  const savedGenes = () => Object.entries(idxMap).filter(([, v]) => v[0] === 'N' || v[0] === 'M').map(([g, v]) => ({ g, v })).sort((a, b) => a.g.localeCompare(b.g));
  async function savedRows() {
    const c = dataset();
    const list = savedGenes();
    const d = list.length ? await get(list.map(x => 'res:' + x.g + '|' + c)) : {};
    return list.map(x => {
      const r = d['res:' + x.g + '|' + c] || {};
      const i = info.get(x.g) || {};
      const ev = (r.evidence || [])[0] || {};
      return [x.g, i.ensg || '', c, Number.isFinite(i.fc) ? i.fc : '', Number.isFinite(i.adjp) ? i.adjp : '',
        UI.LABEL[UI.effective(r)] || '', r.override ? 'yes' : '', r.rule || '', r.reason || '',
        (r.queries || []).map(q => `${q.q} → ${q.status === 'ok' ? q.count : q.status}`).join(' | '),
        ev.t || '', ev.y || '', ev.url || '', r.checkedAt || ''];
    });
  }
  const HEAD = ['Gene Symbol', 'Gene ID', 'Cancer', 'Log2FC', 'adjp', 'Classification', 'Overridden', 'Rule', 'Reason',
    'Scholar searches', 'Top evidence title', 'Year', 'Link', 'Checked at'];

  $('.gpc-csv').addEventListener('click', async () => {
    const rows = await savedRows();
    if (!rows.length) { flash2('এই cancer-এ এখনো কিছু নেই।'); return; }
    const cell = (v, i) => {
      const s = String(v == null ? '' : v);
      if (i === 0 && /^(MARCH|SEPT|DEC)\d/i.test(s)) return `"=""${s}"""`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv = '﻿' + [HEAD, ...rows].map(a => a.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `no_research_${dataset()}_${today()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    flash2('⬇ CSV download হয়েছে — Excel-এ খোলো, বা Google Sheets → File → Import।');
  });
  function copyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }
  $('.gpc-copy').addEventListener('click', async () => {
    const rows = await savedRows();
    if (!rows.length) { flash2('এই cancer-এ এখনো কিছু নেই।'); return; }
    const ok = copyText([HEAD, ...rows].map(a => a.join('\t')).join('\n'));
    flash2(ok ? '📋 Copy হয়েছে — Google Docs / Sheets / Excel-এ Ctrl+V দাও।' : 'Copy হয়নি, "Excel / Sheets" বাটন ব্যবহার করো।');
  });

  function updatePanel() {
    const c = dataset();
    $('.gpc-ds').textContent = c === 'PAN' ? 'Pan-cancer analysis (1 Scholar search per gene)'
      : c ? `${c} — ${(CANCERS[c] || {}).name || ''}` : '— (choose a Dataset and press List)';
    const startBtn = $('.gpc-start');
    startBtn.textContent = `▶ Check on Scholar (${selected.size})`;
    const pg = pageGenes().ok;
    $('.gpc-page').textContent = pg.length && pg.every(g => selected.has(g)) ? '☐ Unselect page' : '☑ Select page';

    const total = (job.combos || []).length, pos = Math.min(job.pos || 0, total);
    const active = total && (job.state === 'running' || job.state === 'blocked' || job.state === 'paused') && pos < total;
    $('.gpc-progress').style.display = active ? '' : 'none';
    $('.gpc-progress div').style.width = total ? `${Math.round(pos / total * 100)}%` : '0';
    let st = message;
    if (job.state === 'blocked') st = '⛔ Google Scholar CAPTCHA — batch থেমে আছে। Scholar tab-এ নিজে solve করো, তারপর dashboard-এ "Start / Resume" চাপো।';
    else if (active && !message) st = `Batch: ${pos} / ${total} (${job.state})`;
    $('.gpc-status').textContent = st || 'GEPIA-তে List চাপো → "Auto-select" → "Check on Scholar"।';

    const n = { R: 0, M: 0, N: 0, U: 0 };
    Object.values(idxMap).forEach(v => { n[v[0]]++; });
    $('.gpc-summary').innerHTML = (n.R + n.M + n.N + n.U) ?
      ['R', 'M', 'N', 'U'].map(l => `<span class="gx-badge gx-st-${l}">${GX_ICON(UI.ICON_NAME[l], 13)}${n[l]}</span>`).join('') : '';

    const list = savedGenes();
    $('.gpc-nsaved').textContent = list.length;
    if (!$('.gpc-v-saved').hidden) {
      $('.gpc-list').innerHTML = list.length ? list.map(x => {
        const s = UI.parseIdx(x.v);
        return `<div data-k="${esc(x.g + '|' + c)}" tabindex="0"><span class="gx-mono">${esc(x.g)}</span>${UI.badge(s.letter, s.conf, s.over)}</div>`;
      }).join('') : '<div class="gpc-empty">এখনো কিছু নেই।</div>';
    }
  }

  // evidence popups
  const hoverHTML = async el => {
    const k = el.dataset.k;
    if (!k) return '';
    const r = (await get('res:' + k))['res:' + k];
    return r ? UI.resultHTML(r, { max: 5 }) : '';
  };
  UI.attachHover(document.body, '.gpc-badge[data-k]', hoverHTML);
  UI.attachHover(panel, '.gpc-list > div[data-k]', hoverHTML);

  // ---------------- storage ----------------
  (async () => {
    const d = await get(['cfg', 'job', 'uiTheme', 'settings']);
    Object.assign(cfg, d.cfg || {});
    if (d.settings && d.settings.mode) mode = d.settings.mode;
    applyTheme(d.uiTheme || 'dark');
    delete cfg.keyword;
    job = d.job || job;
    refreshQueued();
    await loadIdx();
    fillSettings();
    renderAll();
    updatePanel();
  })();
  // same light/dark theme as the dashboard
  function applyTheme(t) {
    panel.dataset.theme = t;
    const card = document.getElementById('gpch-card');
    if (card) card.dataset.theme = t;
  }
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local') return;
    if (ch.uiTheme) applyTheme(ch.uiTheme.newValue || 'dark');
    if (ch.settings) {
      const m = (ch.settings.newValue || {}).mode || 'pancancer';
      if (m !== mode) { mode = m; await loadIdx(); renderAll(); updatePanel(); }
    }
    if (ch.job) { job = ch.job.newValue || job; refreshQueued(); }
    if (ch.selReset) { selected.clear(); syncAllCheckboxes(); updatePanel(); flash('Research খালি করা হয়েছে — selection-ও খালি।'); }
    if (ch['idx:' + dataset()]) idxMap = ch['idx:' + dataset()].newValue || {};
    if (ch.job || ch['idx:' + dataset()]) { renderAll(); updatePanel(); }
  });

  // ---------------- watch table redraws (pagination, sorting, new List, other cancer) ----------------
  let timer = null;
  new MutationObserver(muts => {
    if (muts.every(m => panel.contains(m.target) || (m.target.id === 'gpch-card') || (m.target.closest && m.target.closest('#gpch-card')))) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (gepiaDataset() !== lastList) { lastList = gepiaDataset(); selected.clear(); info.clear(); syncAllCheckboxes(); }   // another cancer list: old selection is stale
      if (dataset() !== lastCancer) { await loadIdx(); renderAll(); }
      inject();
      updatePanel();
    }, 150);
  }).observe(document.body, { childList: true, subtree: true });

  // the Dataset dropdown changes without any DOM mutation
  document.addEventListener('change', async e => {
    if (e.target && e.target.id === 'degenes_select') { selected.clear(); syncAllCheckboxes(); await loadIdx(); renderAll(); updatePanel(); }
  }, true);

  // ---------------- Expression notes: GEPIA2 General page (Quick Search) ----------------
  // Queue runner: one gene at a time, polite random delay, stops on a site error and marks that gene failed.
  // Auto-capture: when YOU run a Quick Search here, that gene's data is saved too.
  const TAB = Math.random().toString(36).slice(2);
  let qsDriving = false;
  async function saveQsNote(note) {
    const cur = (await get('qsNotes')).qsNotes;
    const next = GPC_QS.upsert(cur, note);
    await set({ qsNotes: next });
    return next.list.length;
  }
  async function qsDrive() {
    if (qsDriving || !alive() || !window.GPC_QSDRIVER || !GPC_QSDRIVER.isGeneral()) return;
    const d = await get(['qsQueue', 'qsLock']); const q0 = d.qsQueue;
    if (!q0 || q0.state !== 'running') return;
    if (d.qsLock && d.qsLock.id !== TAB && Date.now() - d.qsLock.at < 20000) return;      // another GEPIA tab is reading
    qsDriving = true;
    const beat = setInterval(() => { if (alive()) set({ qsLock: { id: TAB, at: Date.now() } }); }, 5000);
    await set({ qsLock: { id: TAB, at: Date.now() } });
    try {
      while (alive()) {
        const q = (await get('qsQueue')).qsQueue;
        if (!q || q.state !== 'running') break;
        if (q.pos >= q.items.length) { await set({ qsQueue: { ...q, state: 'done', current: null, msg: `Done: ${q.items.length} genes in the queue processed.` } }); flash('Expression: queue finished.'); break; }
        const it = q.items[q.pos];
        await set({ qsQueue: { ...q, current: it.g, msg: '' } });
        flash(`Expression: reading ${it.g} (${q.pos + 1} of ${q.items.length})…`);
        const r = await GPC_QSDRIVER.search(it.g, 45000);
        const at = new Date().toISOString();
        let stop = null;
        if (r.status === 'ok') { const n = await saveQsNote(GPC_QS.buildNote(it.g, r.raw, it.cat, at)); flash(`✓ ${it.g} saved — ${n} genes in Gene notes (${q.pos + 1} of ${q.items.length} in the queue)`); }
        else if (r.status === 'notfound') await saveQsNote({ gene: it.g, status: 'failed', error: 'Gene not found in GEPIA2', category: it.cat, readAt: at });
        else {
          stop = r.status === 'timeout' ? 'GEPIA2 did not finish loading this gene within 45 s (site error, slow server or a block).' : (r.error || 'unknown error');
          await saveQsNote({ gene: it.g, status: 'failed', error: stop, category: it.cat, readAt: at });
        }
        const q2 = (await get('qsQueue')).qsQueue;
        const next = { ...q2, pos: q2.pos + 1, current: null };
        if (stop) { next.state = 'error'; next.msg = `Stopped at ${it.g}: ${stop} Progress is saved — press Resume to continue.`; await set({ qsQueue: next }); flash('Expression: stopped — ' + stop); break; }
        await set({ qsQueue: next });
        if (next.state !== 'running' || next.pos >= next.items.length) continue;
        const lo = Math.max(1, +q2.delayMin || 5), hi = Math.max(lo, +q2.delayMax || 10);
        const until = Date.now() + (lo + Math.random() * (hi - lo)) * 1000;     // polite delay between genes
        while (Date.now() < until) { await new Promise(x => setTimeout(x, 500)); const qq = (await get('qsQueue')).qsQueue; if (!qq || qq.state !== 'running') break; }
      }
    } finally { clearInterval(beat); qsDriving = false; if (alive()) { const l = (await get('qsLock')).qsLock; if (l && l.id === TAB) chrome.storage.local.remove('qsLock'); } }
  }
  // auto-capture of your own Quick Search
  function qsManual() {
    if (qsDriving || !alive() || !window.GPC_QSDRIVER || !GPC_QSDRIVER.isGeneral()) return;
    const g = (document.getElementById('genesearch').value || '').trim();
    if (!g || !/^[A-Za-z0-9][A-Za-z0-9.\-_]*$/.test(g)) return;
    const prev = GPC_QSDRIVER.snapshot(), prevGene = GPC_QSDRIVER.shownGene();
    GPC_QSDRIVER.waitFor(g, prev, prevGene, 45000).then(async r => {
      if (qsDriving || !alive()) return;
      if (r.status === 'ok') { const n = await saveQsNote(GPC_QS.buildNote(g, r.raw, 'Manual search', new Date().toISOString())); flash(`✓ ${g} saved — ${n} genes in Gene notes`); }
      else if (r.status === 'notfound') flash(`${g}: not found in GEPIA2 — not saved.`);
    });
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'gopic' && !qsDriving) qsManual(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'genesearch' && !qsDriving) qsManual(); }, true);
  window.addEventListener('hashchange', () => setTimeout(qsDrive, 1500));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.qsQueue && ch.qsQueue.newValue && ch.qsQueue.newValue.state === 'running' && !qsDriving) setTimeout(qsDrive, 800); });
  setTimeout(qsDrive, 2500);

  fillSettings();
  inject();
  updatePanel();
})();
