// Projects page: one dashboard per cancer (import → screen → review → export), all-cancer overview,
// global candidate ranking (two axes), gene quick search (gene card + GEPIA2 expression), final report.
// Literature evidence and expression data are kept separate; nothing here deletes evidence automatically.
(() => {
  const RT = GPC_RUNTIME, G = GPC_GENES, STO = GPC_STORE, PR = GPC_PROJRUN, PRI = GPC_PRIORITY, EXB = GPC_EXPORT, UI = GPC_UI, I = GX_ICON, CN = GPC_CANCERS;
  const { get, set, del } = RT;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtQ = q => q == null ? '—' : q === 0 ? '0' : q < 1e-3 ? q.toExponential(1) : String(+q.toPrecision(2));
  const fmtFc = v => v == null ? '—' : (v > 0 ? '+' : '') + (+v).toFixed(2);
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fmtD = iso => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const LET = { RESEARCH_FOUND: 'R', MENTION_ONLY: 'M', NO_RELEVANT: 'N', UNCLEAR: 'U' };
  const SHORT = { RESEARCH_FOUND: 'Found', MENTION_ONLY: 'Mention', NO_RELEVANT: 'None', UNCLEAR: 'Unclear' };
  const store = STO.createStore(STO.idbBackend('gpc-projects'));

  document.querySelectorAll('[data-i]').forEach(el => {
    const svg = I(el.dataset.i, el.classList.contains('logo') ? 18 : 15);
    if (el.tagName === 'BUTTON' || el.tagName === 'SUMMARY') el.insertAdjacentHTML('afterbegin', svg); else el.innerHTML = svg;
  });
  function applyTheme(t) { document.body.dataset.theme = t; document.documentElement.dataset.theme = t; $('b-theme').innerHTML = I(t === 'dark' ? 'sun' : 'moon', 16); try { localStorage.setItem('gx-theme', t); } catch (e) {} set({ uiTheme: t }); }
  $('b-theme').onclick = () => applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');
  try { applyTheme(localStorage.getItem('gx-theme') || 'dark'); } catch (e) { applyTheme('dark'); }

  // ---------------- state ----------------
  const st = { view: 'overview', pid: null, pfilter: 'all', gfilter: '', gstatus: '', showFlagged: true, rankCancer: '', rankTier: '', overview: [], running: false, stop: false };
  let settings = {}, hgnc = null, prioCfg = { ...PRI.PRIORITY_DEFAULTS };
  const filterCfg = () => ({ ...G.FILTER_DEFAULTS, ...(settings.filters || {}) });

  // ---------------- small UI helpers ----------------
  function banner(html, kind) { const b = $('banner'); if (!html) { b.hidden = true; return; } b.className = 'banner' + (kind === 'err' ? ' err' : ''); b.innerHTML = I('alert', 16) + '<div>' + html + '</div>'; b.hidden = false; }
  let toastT; function toast(html) { const t = $('toast'); t.innerHTML = '<span>' + html + '</span>'; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4000); }
  function dialog(title, body, buttons) {
    return new Promise(res => {
      $('dlg-h').textContent = title; $('dlg-body').innerHTML = body; $('dlg-btns').innerHTML = '';
      const close = v => { $('dlg').hidden = true; document.removeEventListener('keydown', key); res(v); };
      const key = e => { if (e.key === 'Escape') close(null); };
      document.addEventListener('keydown', key);
      buttons.forEach(b => { const el = document.createElement('button'); el.className = 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''); el.textContent = b.label;
        el.onclick = async () => { const v = b.value ? await b.value($('dlg-body')) : b.label; if (v !== undefined) close(v); }; $('dlg-btns').appendChild(el); });
      $('dlg-x').onclick = () => close(null); $('dlg').hidden = false;
      const f = $('dlg-body').querySelector('input,textarea,select'); if (f) f.focus();
    });
  }
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const badge = cls => cls ? UI.badge(LET[cls], '', false) : '<span class="gx-badge">Not screened</span>';

  // ---------------- sidebar: project list ----------------
  const PF = [['all', 'All'], ['completed', 'Completed'], ['incomplete', 'In progress'], ['not started', 'Not started'], ['archived', 'Archived']];
  function renderPF() {
    $('p-filter').innerHTML = PF.map(([k, l]) => `<button class="fchip" role="radio" aria-checked="${st.pfilter === k}" data-k="${k}">${l}</button>`).join('');
    $('p-filter').querySelectorAll('button').forEach(b => b.onclick = () => { st.pfilter = b.dataset.k; renderPF(); renderPList(); if (st.view === 'overview') render(); });
  }
  const pfMatch = o => st.pfilter === 'all' ? !o.archived : st.pfilter === 'archived' ? o.archived : !o.archived && o.status === st.pfilter;
  // NOTE 3: genes checked in the Research section (stored as res:GENE|CANCER) count for that cancer's project
  async function withResearch(p, genes) {
    const keys = genes.map(g => 'res:' + g.symbol + '|' + p.cancer);
    const d = await get(keys);
    return genes.map(g => {
      const r = d['res:' + g.symbol + '|' + p.cancer];
      if (!r || r.stale || (g.latest && g.latest.at >= r.checkedAt)) return g;
      return { ...g, latest: { cls: r.cls, confidence: r.confidence || null, at: r.checkedAt, source: 'research' }, override: r.override ? { cls: r.override.cls, note: r.override.note || '' } : g.override, research: r };
    });
  }
  const projectGenes = async p => withResearch(p, await store.listGenes(p.id));
  async function refreshOverview() { st.overview = await store.overview(withResearch); }
  function renderPList() {
    const list = st.overview.filter(pfMatch);
    $('plist').innerHTML = list.length ? list.map(o => {
      const done = o.progress;
      return `<div class="li ${o.id === st.pid ? 'on' : ''}" data-id="${o.id}"><button class="li-main"><b>${esc(o.cancer)} <span class="muted">· ${esc(o.cancerName)}</span></b>
        <small>${o.genes} genes · ${done}% screened (${o.inclScreened} of ${o.included} not-flagged) · ${o.counts.RESEARCH_FOUND} found · ${o.counts.NO_RELEVANT} none · ${o.counts.MENTION_ONLY} mention${o.archived ? ' · archived' : ''}</small>
        <span class="mini-prog"><i style="width:${done}%"></i></span></button></div>`;
    }).join('') : `<div class="hint">${st.overview.length ? 'No project in this filter.' : 'No cancer project yet. Press <b>New</b>, or use “📁 Send full list to Projects” on the GEPIA2 Differential Genes page.'}</div>`;
    $('p-notice').textContent = st.overview.filter(o => !o.archived).length > 12 ? `You have ${st.overview.filter(o => !o.archived).length} active projects — consider archiving finished ones (nothing is deleted automatically).` : '';
    $('plist').querySelectorAll('.li').forEach(li => li.querySelector('.li-main').onclick = () => openProject(li.dataset.id));
  }
  async function openProject(id) { st.pid = id; try { localStorage.setItem('pj-open', id); } catch (e) {} setView('project'); renderPList(); }

  // ---------------- new project + import ----------------
  async function newProject(prefill) {
    prefill = prefill || {};
    const opts = STO.CODES.map(c => `<option value="${c}" ${c === prefill.cancer ? 'selected' : ''}>${c} — ${esc(CN[c].name)}</option>`).join('');
    const v = await dialog('New cancer project', `
      <label class="field"><span>Cancer (TCGA code)</span><select id="n-c">${opts}</select></label>
      <div class="row3"><label class="field"><span>Method</span><select id="n-m"><option ${prefill.method !== 'LIMMA' ? 'selected' : ''}>ANOVA</option><option ${prefill.method === 'LIMMA' ? 'selected' : ''}>LIMMA</option></select></label>
        <label class="field"><span>|log2FC| cutoff</span><input type="number" id="n-fc" step="0.1" value="${prefill.fcCutoff || 1}"></label>
        <label class="field"><span>q cutoff</span><input type="number" id="n-q" step="0.001" value="${prefill.qCutoff || 0.01}"></label></div>
      <div class="hint">Use the same settings you used on GEPIA2 → Differential Genes. Same cancer + same settings = the same project (no duplicates); a re-import becomes a new version.</div>`,
      [{ label: 'Cancel', value: () => null }, { label: 'Create', primary: true, value: b => ({ cancer: b.querySelector('#n-c').value, params: { method: b.querySelector('#n-m').value, fcCutoff: +b.querySelector('#n-fc').value || 1, qCutoff: +b.querySelector('#n-q').value || 0.01 } }) }]);
    if (!v) return null;
    try { const r = await store.createProject(v); if (r.existed) toast(`A ${v.cancer} project with these settings already exists — opened it.`); await refreshOverview(); await openProject(r.project.id); return r.project; }
    catch (e) { banner(esc(e.message), 'err'); return null; }
  }
  $('b-new').onclick = () => newProject();
  async function importDialog(pid, pre) {
    const p = await store.getProject(pid);
    const v = await dialog(`Import gene list — ${p.cancer}`, `
      <p class="hint">GEPIA2 → Differential Genes → choose <b>${p.cancer}</b> → List → <b>Download</b> (the complete list, not only the first page). Or use “📁 Send full list to Projects” on that page.</p>
      <label class="field"><span>File (TSV / CSV)</span><input type="file" id="i-f" accept=".txt,.tsv,.csv,text/plain"></label>
      <label class="field"><span>…or paste the table</span><textarea id="i-t" rows="6" placeholder="Gene Symbol	Gene ID	Median (Tumor)	Median (Normal)	Log2(Fold Change)	adjp">${esc(pre ? pre.text.slice(0, 200000) : '')}</textarea></label>
      <label class="field"><span>Total genes shown by GEPIA2 (optional, recommended — the import is checked against it)</span><input type="number" id="i-n" min="1"></label>
      <div id="i-msg" class="sb-msg"></div>`,
      [{ label: 'Cancel', value: () => null }, { label: 'Check & import', primary: true, value: async b => {
        const f = b.querySelector('#i-f').files[0];
        const text = f ? await f.text() : (pre && b.querySelector('#i-t').value.length >= 199990 ? pre.text : b.querySelector('#i-t').value);
        const parsed = G.parseDETable(text, { declaredTotal: b.querySelector('#i-n').value });
        const msg = b.querySelector('#i-msg');
        if (parsed.errors.length) { msg.innerHTML = '<b class="gx-bad">Not imported:</b><br>' + parsed.errors.slice(0, 6).map(esc).join('<br>') + (parsed.errors.length > 6 ? `<br>… ${parsed.errors.length - 6} more` : ''); return undefined; }
        parsed.declared = b.querySelector('#i-n').value;
        return parsed;
      } }]);
    if (!v) return;
    const imp = await store.importGenes(pid, v, { declaredTotal: v.declared, hgnc, filters: filterCfg(), source: pre ? pre.source : 'GEPIA2 download (file/paste)' });
    toast(`Imported v${imp.version}: ${imp.rows} genes (${imp.added} new, ${imp.updated} changed, ${imp.unchanged} unchanged)${v.duplicates.length ? `, ${v.duplicates.length} duplicate rows skipped` : ''}.`);
    if (v.warnings.length) banner(v.warnings.map(esc).join('<br>'));
    await refreshOverview(); renderPList(); render();
  }

  // (screening is started from the Research section only; this page keeps the full list + saved results)

  // ---------------- views ----------------
  function setView(v) { st.view = v; document.querySelectorAll('#views .tab').forEach(x => x.classList.toggle('on', x.dataset.v === v)); try { localStorage.setItem('pj-view', v); } catch (e) {} render(); }
  document.querySelectorAll('#views .tab').forEach(b => b.onclick = () => setView(b.dataset.v));
  async function render() {
    $('tools').innerHTML = ''; $('tools').hidden = true;
    const v = $('view');
    try { await ({ overview: vOverview, project: vProject, saved: vSaved, ranking: vRanking, report: vReport })[st.view](v); }
    catch (e) { v.innerHTML = `<div class="mx-empty"><div><b>Something went wrong</b>${esc(e.message)}</div></div>`; console.error(e); }
  }
  const empty = (t, s) => `<div class="mx-empty"><div><div class="ic">${I('grid', 22)}</div><b>${t}</b>${s}</div></div>`;

  // ---- all cancers ----
  async function vOverview(v) {
    await refreshOverview(); renderPList();
    $('v-title').textContent = 'All cancers'; $('v-sub').textContent = `${st.overview.filter(o => !o.archived).length} active projects`;
    const list = st.overview.filter(pfMatch);
    if (!list.length) { v.innerHTML = empty('No projects here', 'Create one with <b>New</b> (left), or send a full GEPIA2 list from the GEPIA2 page.'); return; }
    v.innerHTML = `<div class="r-table-wrap"><table class="r-table"><thead><tr><th>Cancer</th><th>Genes</th><th class="gx-st-R" title="Research found">${I('found', 13)} Found</th><th class="gx-st-M" title="Mention only">${I('mention', 13)} Mention</th><th class="gx-st-N" title="No relevant research found">${I('none', 13)} None</th><th class="gx-st-U" title="Unclear — needs review">${I('unclear', 13)} Unclear</th><th>Flagged</th><th>Progress</th><th>Last analysis</th><th>Status</th></tr></thead><tbody>
      ${list.map(o => { const pct = o.progress; return `<tr class="lnk" data-id="${o.id}"><td><b class="gx-mono">${o.cancer}</b> <span class="muted">${esc(o.cancerName)}</span></td><td class="num">${o.genes}</td>
        <td class="num">${o.counts.RESEARCH_FOUND}</td><td class="num">${o.counts.MENTION_ONLY}</td><td class="num">${o.counts.NO_RELEVANT}</td><td class="num">${o.counts.UNCLEAR}</td><td class="num" title="flagged low priority; skipped unless included">${o.flagged}</td>
        <td><span class="mini-prog wide"><i style="width:${pct}%"></i></span> <span class="num">${pct}%</span> <small class="muted">(${o.inclScreened} of ${o.included} not-flagged)</small></td><td>${fmtD(o.lastAnalysis)}</td><td>${o.archived ? 'archived' : ({ incomplete: 'in progress' })[o.status] || o.status}</td></tr>`; }).join('')}
    </tbody></table></div>`;
    v.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => openProject(tr.dataset.id));
  }

  // ---- one cancer dashboard ----
  async function vProject(v) {
    if (!st.pid) { $('v-title').textContent = 'Cancer dashboard'; $('v-sub').textContent = ''; v.innerHTML = empty('No project open', 'Pick a cancer on the left, or create one with <b>New</b>.'); return; }
    const p = await store.getProject(st.pid);
    if (!p || p.deleted) { st.pid = null; return vProject(v); }
    const genes = await projectGenes(p);
    const last = p.imports[p.imports.length - 1];
    $('v-title').textContent = `${p.cancer} — ${p.cancerName}`;
    $('v-sub').innerHTML = `${p.params.method} · |log2FC| ≥ ${p.params.fcCutoff} · q ≤ ${p.params.qCutoff}` + (last ? ` · import v${last.version} ${fmtD(last.at)}: ${last.rows} genes${last.declaredTotal != null ? (last.complete ? ' (matches GEPIA2 total ✓)' : ` <b class="gx-bad">(GEPIA2 shows ${last.declaredTotal}!)</b>`) : ' (total not checked)'}` : ' · no genes imported yet');
    const t = $('tools'); t.hidden = false;
    t.innerHTML = `<button class="btn primary" id="t-imp" data-i="plus">Import gene list</button>
      <label class="field inl"><span>Status</span><select id="t-s"><option value="">Any</option>${['NO_RELEVANT', 'MENTION_ONLY', 'UNCLEAR', 'RESEARCH_FOUND', 'none'].map(k => `<option value="${k}" ${st.gstatus === k ? 'selected' : ''}>${k === 'none' ? 'Not screened' : SHORT[k]}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="t-fl" ${st.showFlagged ? 'checked' : ''}> Show flagged</label>
      <span class="grow"></span>
      <button class="btn" id="t-xl" data-i="download">Excel</button>
      <button class="btn ghost" id="t-hist">History</button>
      <button class="btn ghost" id="t-arc">${p.archived ? 'Unarchive' : 'Archive'}</button>
      <button class="btn ghost danger" id="t-del">Delete</button>`;
    $('t-imp').onclick = () => importDialog(p.id);
    $('t-s').onchange = e => { st.gstatus = e.target.value; drawRows(); };
    $('t-fl').onchange = e => { st.showFlagged = e.target.checked; drawRows(); };
    $('t-xl').onclick = () => exportProjects([p.id]);
    $('t-hist').onclick = () => showProjectHistory(p);
    $('t-arc').onclick = async () => { await store.archiveProject(p.id, !p.archived); await refreshOverview(); renderPList(); render(); };
    $('t-del').onclick = async () => {
      const v2 = await dialog(`Delete ${p.cancer} project?`, `<p>The dashboard and its gene list are removed. This cannot be undone.</p><label class="chk"><input type="checkbox" id="x-purge"> Also erase its screening history and change log (otherwise the history is kept)</label>`,
        [{ label: 'Cancel', value: () => null }, { label: 'Delete', danger: true, value: b => ({ purge: b.querySelector('#x-purge').checked }) }]);
      if (v2) { await store.deleteProject(p.id, { purgeHistory: v2.purge }); st.pid = null; await refreshOverview(); renderPList(); setView('overview'); toast(`${p.cancer} project deleted${v2.purge ? ' with its history' : ' (history kept)'}.`); }
    };
    if (!genes.length) { v.innerHTML = empty('No genes yet', 'Press <b>Import gene list</b>, or use “📁 Send full list to Projects” on the GEPIA2 Differential Genes page.'); return; }
    const c = { RESEARCH_FOUND: 0, MENTION_ONLY: 0, NO_RELEVANT: 0, UNCLEAR: 0 }; let fl = 0, scr = 0;
    let inclN = 0, inclScr = 0;
    genes.forEach(g => { const e = store.effective(g); if (e) { c[e]++; scr++; } if (g.lowPriority) fl++; if (g.include) { inclN++; if (e) inclScr++; } });
    v.innerHTML = `<div class="kpis">
        <div><b class="num">${genes.length}</b><span>genes</span></div><div><b class="num">${scr}</b><span>screened · ${inclN ? Math.round(inclScr / inclN * 1000) / 10 : 0}% (${inclScr} of ${inclN} not-flagged)</span></div>
        <div class="gx-st-N"><b class="num">${c.NO_RELEVANT}</b><span>${I('none', 13)} no relevant research</span></div><div class="gx-st-M"><b class="num">${c.MENTION_ONLY}</b><span>${I('mention', 13)} mention only</span></div>
        <div class="gx-st-U"><b class="num">${c.UNCLEAR}</b><span>${I('unclear', 13)} unclear</span></div><div class="gx-st-R"><b class="num">${c.RESEARCH_FOUND}</b><span>${I('found', 13)} research found</span></div>
        <div><b class="num">${fl}</b><span>flagged low priority</span></div></div>
      <div class="r-table-wrap"><table class="r-table pj-t"><thead><tr><th>#</th><th>Gene</th><th>log2FC</th><th>adj p</th><th>Tumor / normal TPM</th><th>Flags</th><th>Literature</th><th>Last screened</th></tr></thead><tbody id="g-rows"></tbody></table></div>`;
    function drawRows() {
      const q = st.gfilter.trim().toUpperCase();
      const rows = genes.filter(g => (!q || g.symbol.toUpperCase().includes(q) || (g.geneId || '').toUpperCase().includes(q)) &&
        (!st.gstatus || (st.gstatus === 'none' ? !store.effective(g) : store.effective(g) === st.gstatus)) && (st.showFlagged || !g.lowPriority));
      $('g-rows').innerHTML = rows.slice(0, 2000).map(g => {
        const e = store.effective(g);
        const flags = (g.flags || []).map(f => `<span class="gx-chip warn" title="${esc(f.reason)}">${{ clone: 'clone ID', biotype: esc(g.biotype), lowexpr: 'low expr' }[f.code] || f.code}</span>`).join(' ');
        return `<tr data-k="${esc(g.key)}" class="${g.lowPriority && !g.include ? 'dimrow' : ''}"><td class="num">${g.order + 1}</td><td class="g"><b>${esc(g.symbol)}</b><br><small class="muted">${esc(g.geneId || '')}</small></td>
          <td class="num">${fmtFc(g.fc)}</td><td class="num">${fmtQ(g.q)}</td><td class="num">${g.tm ?? '—'} / ${g.nm ?? '—'}</td>
          <td>${flags}${g.lowPriority ? ` <label class="chk inl-chk" title="Include this flagged gene in screening and export"><input type="checkbox" data-inc ${g.include ? 'checked' : ''}> include</label>` : ''}</td>
          <td><button class="cellbtn" data-ev>${badge(e)}${g.override ? ' ✎' : ''}${g.latest && g.latest.newPapers ? ` <span class="gx-chip good">+${g.latest.newPapers} new</span>` : ''}</button></td>
          <td>${g.latest ? fmtD(g.latest.at) : '—'}</td></tr>`;
      }).join('') + (rows.length > 2000 ? `<tr><td colspan="8" class="muted">… ${rows.length - 2000} more — use search.</td></tr>` : '');
      $('g-rows').querySelectorAll('[data-inc]').forEach(cb => cb.onchange = async () => { await store.setInclude(p.id, cb.closest('tr').dataset.k, cb.checked); const g = genes.find(x => x.key === cb.closest('tr').dataset.k); g.include = cb.checked; drawRows(); });
      $('g-rows').querySelectorAll('[data-ev]').forEach(b => b.onclick = () => openGene(p, genes.find(x => x.key === b.closest('tr').dataset.k)));
    }
    drawRows();
  }
  async function openGene(p, g) {
    const hist = await store.screensOf(p.id, g.key);
    const last = hist[hist.length - 1];
    $('d-title').textContent = `${g.symbol} × ${p.cancer}`;
    const res = g.latest && g.latest.source === 'research' ? g.research : last ? { gene: g.symbol, cancer: p.cancer, cls: last.cls, confidence: last.confidence, rule: last.rule, reason: last.reason, counts: last.counts, trace: last.trace, papers: last.papers, queries: last.queries, checkedAt: last.at, mode: last.mode, override: g.override } : null;
    $('d-body').innerHTML = `
      <div class="sub">Expression (GEPIA2 import v${g.version})</div>
      <div class="kv"><span>Median tumor / normal</span><b class="num">${g.tm ?? '—'} / ${g.nm ?? '—'} TPM</b><span>log2FC</span><b class="num">${fmtFc(g.fc)}</b><span>adj p</span><b class="num">${fmtQ(g.q)}</b><span>raw p</span><b>${g.p == null ? 'not provided by GEPIA2' : fmtQ(g.p)}</b>
        <span>Biotype</span><b>${esc(g.biotype)} <small class="muted">(${esc(g.biotypeSource)})</small></b></div>
      ${(g.flags || []).length ? `<div class="flagbox">${g.flags.map(f => `<div>${I('alert', 13)} ${esc(f.reason)}</div>`).join('')}</div>` : ''}
      ${(g.prev || []).length ? `<div class="hint">Earlier import values: ${g.prev.map(x => `v${x.version} log2FC ${fmtFc(x.fc)}, adj p ${fmtQ(x.q)}`).join('; ')}</div>` : ''}
      <div class="sub">Literature</div>
      ${res ? `<div class="gx-card-inline">${UI.resultHTML(res, { full: true, max: 5 })}</div>` : '<p class="muted">Not screened yet.</p>'}
      <div class="override"><div class="sub">Your decision</div>
        <select id="o-cls"><option value="">Automatic result</option>${Object.keys(SHORT).map(k => `<option value="${k}" ${g.override && g.override.cls === k ? 'selected' : ''}>${esc(UI.LABEL[k])}</option>`).join('')}</select>
        <input type="text" id="o-note" placeholder="Note (why?)" value="${esc(g.override ? g.override.note : '')}"><button class="btn primary" id="o-save">Save decision</button></div>
      <div class="sub">History (${hist.length} screening${hist.length === 1 ? '' : 's'})</div>
      <ol class="histlist">${hist.slice().reverse().map(h => `<li><b>${fmtD(h.at)}</b> — ${esc(UI.LABEL[h.cls] || h.cls)}${h.confidence ? ' (' + esc(h.confidence) + ')' : ''} · ${h.papers.length} papers · ${h.queries.length} searches${h.newPapers && h.newPapers.length ? ` · <span class="gx-chip good">${h.newPapers.length} new paper(s)</span>` : ''}</li>`).join('') || '<li class="muted">none</li>'}</ol>
      <div class="sub">External</div><div class="extlinks">${extLinks(g.symbol, g.geneId)}</div>`;
    $('o-save').onclick = async () => { await store.setOverride(p.id, g.key, $('o-cls').value, $('o-note').value); toast('Decision saved and logged.'); $('drawer').hidden = true; render(); refreshOverview().then(renderPList); };
    $('drawer').hidden = false;
  }
  $('d-close').onclick = () => { $('drawer').hidden = true; };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('drawer').hidden && $('dlg').hidden) $('drawer').hidden = true; });
  async function showProjectHistory(p) {
    const ch = await store.changesOf(p.id);
    $('d-title').textContent = `${p.cancer} — change history`;
    $('d-body').innerHTML = `<p class="hint">Every classification change (automatic re-analysis or your decision). Nothing is overwritten; older evidence stays in each gene's history.</p>
      <div class="r-table-wrap"><table class="r-table"><thead><tr><th>Date</th><th>Gene</th><th>From</th><th>To</th><th>Why</th></tr></thead><tbody>
      ${ch.slice().reverse().slice(0, 1000).map(c => `<tr><td>${fmtD(c.at)}</td><td class="g">${esc(c.symbol)}</td><td>${esc(SHORT[c.from] || c.from || '—')}</td><td>${esc(SHORT[c.to] || c.to || '—')}</td><td>${esc(c.reason)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No changes yet.</td></tr>'}</tbody></table></div>`;
    $('drawer').hidden = false;
  }
  function extLinks(sym, id) {
    const e = encodeURIComponent(sym), ens = (id || '').split('.')[0];
    return [['GeneCards', `https://www.genecards.org/cgi-bin/carddisp.pl?gene=${e}`], ['NCBI Gene', `https://www.ncbi.nlm.nih.gov/gene/?term=${e}%5Bsym%5D+AND+human%5Borgn%5D`],
      ['Ensembl', ens ? `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${ens}` : `https://www.ensembl.org/Multi/Search/Results?q=${e};species=Homo_sapiens`],
      ['HPA', `https://www.proteinatlas.org/search/${e}`], ['cBioPortal', `https://www.cbioportal.org/results/mutations?gene_list=${e}&cancer_study_list=pancan_atlas`], ['GEPIA2', 'http://gepia2.cancer-pku.cn/#general']]
      .map(([n, u]) => `<a class="btn ghost" href="${u}" target="_blank" rel="noopener">${n} ${I('external', 12)}</a>`).join('');
  }

  // ---- export ----
  async function packProject(pid) {
    const project = await store.getProject(pid), genes = await projectGenes(project), screens = {};
    for (const g of genes) screens[g.key] = await store.screensOf(pid, g.key);
    return { project, genes, screens, changes: await store.changesOf(pid) };
  }
  async function exportProjects(ids) {
    const v = await dialog('Export to Excel', `<p>Sheets: README/Parameters · Research Candidates (MENTION ONLY + NO RELEVANT RESEARCH FOUND) · Needs Review (UNCLEAR) · Complete Audit History. RESEARCH FOUND is never exported as a candidate and never deleted.</p>
      <label class="chk"><input type="checkbox" id="e-fl"> Include low-priority flagged genes (marked in a column)</label><label class="chk"><input type="checkbox" id="e-pr" checked> Add priority tier and reason</label>`,
      [{ label: 'Cancel', value: () => null }, { label: 'Export', primary: true, value: b => ({ fl: b.querySelector('#e-fl').checked, pr: b.querySelector('#e-pr').checked }) }]);
    if (!v) return;
    try {
      const data = []; for (const id of ids) data.push(await packProject(id));
      let prio = null;
      if (v.pr) { const rk = PRI.globalRanking(data.map(d => ({ cancer: d.project.cancer, genes: d.genes.map(g => ({ ...g, cls: store.effective(g) })) })), prioCfg, { includeStudied: true, includeFlagged: true, includeUnscreened: true }); prio = new Map(rk.map(r => [r.cancer + '|' + r.key, r])); }
      const name = (ids.length === 1 ? data[0].project.cancer : 'all-cancers') + '_candidates_' + today() + '.xlsx';
      const out = EXB.exportWorkbook(data, { includeFlagged: v.fl, prio }, { exportedAt: new Date().toISOString(), rulesVersion: GPC_RULES.version, priorityVersion: prioCfg.version },
        bytes => download(name, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })));
      toast(`Saved ${name}: ${out.counts.candidates} candidates, ${out.counts.review} to review, ${out.counts.audit} audit rows (row counts verified).`);
    } catch (e) { banner('Export failed, nothing was saved: ' + esc(e.message), 'err'); }
  }

  // ---- saved results: every gene checked in the Research section, per cancer, in list order (kept after Clear) ----
  const savedSel = new Set();
  let savedCancer = '', savedScope = 'all', savedFresh = true;
  // a saved row's status for a cancer project = the result checked FOR THAT CANCER (NOTE 9); a pan-cancer result is only an extra
  async function savedRowsFor(cancer) {
    const m = ((await get('savedResults')).savedResults || {})[cancer] || {};
    const ents = Object.entries(m).map(([g, x]) => ({ g, s: x.s }));
    const d = await get(ents.flatMap(e => ['res:' + e.g + '|' + cancer, 'res:' + e.g + '|PAN']));
    const ok = r => r && !r.stale ? r : null;
    return ents.map(e => ({ ...e, res: ok(d['res:' + e.g + '|' + cancer]), pan: ok(d['res:' + e.g + '|PAN']) }))
      .filter(e => e.res || e.pan).sort((a, b) => a.s - b.s);
  }
  async function vSaved(v) {
    $('v-title').textContent = 'Saved results'; $('v-sub').textContent = 'genes you checked in Research, kept per cancer';
    // NOTE 2: the cancers come from your real (active) projects, not from where genes were sent
    const cancers = [...new Set((await store.listProjects()).map(p => p.cancer))].sort();
    if (!cancers.includes(savedCancer)) { savedCancer = cancers[0] || ''; savedSel.clear(); savedFresh = true; }
    const t = $('tools'); t.hidden = false;
    t.innerHTML = `<label class="field inl"><span>Cancer</span><select id="sv-c">${cancers.map(c => `<option ${c === savedCancer ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <span class="grow"></span>
      <label class="field inl"><span>Excel</span><select id="sv-scope">${[['all', 'All (with and without research)'], ['with', 'Only genes with research'], ['without', 'Only genes without research']].map(([k, l]) => `<option value="${k}" ${k === savedScope ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn primary" id="sv-xl" data-i="download">Download selected</button>`;
    if (!savedCancer) { v.innerHTML = empty('No cancer project yet', 'Create a project first; genes you check in Research for that cancer appear here.'); return; }
    $('sv-c').onchange = e => { savedCancer = e.target.value; savedSel.clear(); savedFresh = true; render(); };
    const all = await savedRowsFor(savedCancer);
    const rows = all.filter(r => r.res);                       // checked for this cancer -> selectable / exportable
    if (!all.length) { v.innerHTML = empty('Nothing checked yet for ' + savedCancer, 'Results appear here as soon as the Research section has checked genes of the ' + savedCancer + ' list.'); return; }
    [...savedSel].forEach(g => { if (!rows.some(r => r.g === g)) savedSel.delete(g); });
    // NOTE 1: choosing an Excel option ticks the matching rows (UNCLEAR / mention / none = without research)
    const applyScope = () => { savedSel.clear(); rows.forEach(r => { if (GPC_BATCH.inScope(r.res, savedScope)) savedSel.add(r.g); }); };
    if (savedFresh) { applyScope(); savedFresh = false; }
    const lab = r => GPC_BATCH.effective(r.res);
    const panChip = r => r.pan ? ` <span class="gx-chip" title="Pan-cancer search result — extra information only, not proof for ${savedCancer}">pan-cancer: ${esc(SHORT[GPC_BATCH.effective(r.pan)] || '')} (extra)</span>` : '';
    v.innerHTML = `<div class="r-table-wrap"><table class="r-table"><thead><tr><th><input type="checkbox" id="sv-all" aria-label="Select all"></th><th>#</th><th>Gene</th><th>Searched as</th><th>Literature (${savedCancer})</th><th>Checked</th></tr></thead><tbody>
      ${all.map(r => `<tr data-g="${esc(r.g)}"><td><input type="checkbox" data-sel ${savedSel.has(r.g) ? 'checked' : ''} ${r.res ? '' : 'disabled title="Not checked for ' + savedCancer + ' yet"'} aria-label="Select ${esc(r.g)}"></td><td class="num">${r.s}</td><td class="g"><b>${esc(r.g)}</b></td><td>${r.res ? esc(savedCancer) : 'pan-cancer only'}</td>
        <td>${r.res ? `<button class="cellbtn" data-ev>${badge(lab(r))}${r.res.override ? ' ✎' : ''}</button>${lab(r) === 'UNCLEAR' ? ' <span class="muted">(counted as without research)</span>' : ''}` : `<span class="gx-badge">Not checked for ${savedCancer}</span>`}${panChip(r)}</td><td>${fmtD((r.res || r.pan).checkedAt)}</td></tr>`).join('')}
    </tbody></table></div>`;
    const syncAll = () => { const a = $('sv-all'); a.checked = rows.length > 0 && rows.every(r => savedSel.has(r.g)); a.indeterminate = !a.checked && savedSel.size > 0; $('sv-xl').textContent = `Download selected (${savedSel.size})`; };
    const syncBoxes = () => v.querySelectorAll('[data-sel]').forEach(cb => { cb.checked = savedSel.has(cb.closest('tr').dataset.g); });
    $('sv-scope').onchange = e => { savedScope = e.target.value; applyScope(); syncBoxes(); syncAll(); };
    v.querySelectorAll('[data-sel]').forEach(cb => cb.onchange = () => { const g = cb.closest('tr').dataset.g; cb.checked ? savedSel.add(g) : savedSel.delete(g); syncAll(); });
    $('sv-all').onchange = e => { rows.forEach(r => e.target.checked ? savedSel.add(r.g) : savedSel.delete(r.g)); syncBoxes(); syncAll(); };
    v.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => {
      const r = rows.find(x => x.g === b.closest('tr').dataset.g);
      $('d-title').textContent = `${r.g} × ${savedCancer}`;
      $('d-body').innerHTML = `<div class="gx-card-inline">${UI.resultHTML(r.res, { full: true, max: 5 })}</div>`; $('drawer').hidden = false;
    });
    // downloads exactly the ticked rows
    $('sv-xl').onclick = () => {
      const picked = rows.filter(r => savedSel.has(r.g));
      if (!picked.length) { banner('Select at least one gene (or use the select-all box).', 'err'); return; }
      const items = picked.map(r => ({ s: r.s, res: r.res }));
      const xrows = GPC_BATCH.excelRows(items);
      const bytes = GPC_XLSX.buildXlsx([{ name: savedCancer + ' results', rows: xrows, widths: GPC_BATCH.W }]);
      const back = GPC_XLSX.readXlsxRows(bytes)[savedCancer + ' results'];
      if (!back || back.length !== xrows.length) { banner('Excel check failed — nothing was saved.', 'err'); return; }
      download(`${savedCancer}_${{ all: 'all', with: 'with_research', without: 'without_research' }[savedScope]}_${today()}.xlsx`, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      banner(`Excel saved: ${items.length} ticked genes.`);
    };
    syncAll();
  }
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !Object.keys(ch).some(k => k.startsWith('idx:'))) return;
    clearTimeout(window.__rsT); window.__rsT = setTimeout(async () => { await refreshOverview(); renderPList(); if (st.view === 'overview' || st.view === 'project') render(); }, 800);
  });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && st.view === 'saved' && (ch.savedResults || Object.keys(ch).some(k => k.startsWith('idx:')))) { clearTimeout(window.__svT); window.__svT = setTimeout(render, 800); } });

  // ---- global ranking ----
  async function rankingData() {
    const ps = (await store.listProjects()).filter(p => !p.archived);
    const out = [];
    for (const p of ps) out.push({ cancer: p.cancer, pid: p.id, genes: (await projectGenes(p)).map(g => ({ ...g, cls: store.effective(g) })) });
    return out;
  }
  async function vRanking(v) {
    $('v-title').textContent = 'Global candidate ranking'; $('v-sub').textContent = 'literature novelty × biological evidence, across all active cancer projects';
    const data = await rankingData();
    const rk = PRI.globalRanking(data, prioCfg);
    const t = $('tools'); t.hidden = false;
    const cancers = [...new Set(rk.map(r => r.cancer))].sort();
    t.innerHTML = `<label class="field inl"><span>Cancer</span><select id="r-c"><option value="">All</option>${cancers.map(c => `<option ${st.rankCancer === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="field inl"><span>Tier</span><select id="r-t"><option value="">All</option>${[1, 2, 3, 4].map(n => `<option value="${n}" ${String(st.rankTier) === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field inl"><span>Sort</span><select id="r-s"><option value="rank">Priority</option><option value="cancer">Cancer</option><option value="bio">Expression evidence</option><option value="q">Significance</option></select></label>
      <span class="grow"></span><button class="btn ghost" id="r-w" data-i="sliders">Weights & thresholds</button><button class="btn" id="r-x" data-i="download">Excel (all cancers)</button>`;
    $('r-c').onchange = e => { st.rankCancer = e.target.value; render(); };
    $('r-t').onchange = e => { st.rankTier = e.target.value; render(); };
    $('r-w').onclick = editWeights;
    $('r-x').onclick = () => exportProjects(data.map(d => d.pid));
    if (!rk.length) { v.innerHTML = empty('No candidates yet', 'Candidates appear after genes are screened (MENTION ONLY, NO RELEVANT RESEARCH FOUND or UNCLEAR).'); return; }
    let rows = rk.filter(r => (!st.rankCancer || r.cancer === st.rankCancer) && (!st.rankTier || String(r.tier) === String(st.rankTier)));
    const sorter = { rank: (a, b) => a.rank - b.rank, cancer: (a, b) => a.cancer.localeCompare(b.cancer) || a.rank - b.rank, bio: (a, b) => b.bio.score - a.bio.score, q: (a, b) => (a.q ?? 1) - (b.q ?? 1) };
    const draw = key => { rows.sort(sorter[key]);
      $('rk-rows').innerHTML = rows.slice(0, 1500).map(r => `<tr><td class="num">${r.rank}</td><td><span class="tier t${r.tier}">${r.tier}</span></td><td class="g">${r.cancer}</td>
        <td class="g"><b>${esc(r.symbol)}</b>${r.multiCancer ? ` <span class="gx-chip good" title="Also a candidate in ${esc(r.otherCancers.join(', '))}">multi-cancer</span>` : ''}${r.lowPriority ? ' <span class="gx-chip warn">flagged</span>' : ''}</td>
        <td>${esc(r.novelty)}</td><td><span class="lvl l${r.bio.level}">${r.bio.level}</span> <span class="num muted">${r.bio.score}</span></td><td class="num">${fmtFc(r.fc)}</td><td class="num">${fmtQ(r.q)}</td>
        <td>${{ H: 'TCGA+GTEx', M: 'GTEx-only / mismatch', L: '< 10 normals' }[r.bio.normalConf]}</td><td class="why">${esc(r.why)}</td></tr>`).join(''); };
    v.innerHTML = `<div class="banner inline hyp">${I('info', 15)}<div>Two separate axes: <b>literature novelty</b> (from screening) and <b>biological evidence</b> (within-cancer percentiles of |log2FC| and adj p, expression floor, normal-sample quality). Prioritization ≠ proof of causation or clinical relevance; no literature ≠ biological importance. Sample-level consistency and survival are not scored (not available from GEPIA2 summary data).</div></div>
      <div class="matrix-legend">${matrixHTML()}</div>
      <div class="r-table-wrap"><table class="r-table"><thead><tr><th>#</th><th>Tier</th><th>Cancer</th><th>Gene</th><th>Novelty</th><th>Evidence</th><th>log2FC</th><th>adj p</th><th>Normals</th><th>Why this rank</th></tr></thead><tbody id="rk-rows"></tbody></table></div>`;
    $('r-s').onchange = e => draw(e.target.value); draw('rank');
  }
  function matrixHTML() {
    const m = prioCfg.matrix, nov = Object.keys(m);
    return `<table class="mx-mini"><thead><tr><th>Novelty \\ evidence</th><th>High</th><th>Medium</th><th>Low</th></tr></thead><tbody>${nov.map(n => `<tr><th>${n}</th>${['High', 'Medium', 'Low'].map(l => `<td><span class="tier t${m[n][l]}">${m[n][l]}</span></td>`).join('')}</tr>`).join('')}</tbody></table>
      <div class="hint">Evidence High ≥ ${prioCfg.bioHigh}, Medium ≥ ${prioCfg.bioMedium} (0–100); weights effect ${prioCfg.weights.effect} / significance ${prioCfg.weights.significance}; floor ${prioCfg.floorTpm} TPM (×${prioCfg.floorPenalty}); adj p > ${prioCfg.significantQ} → Low. Tier 5 = already studied.</div>`;
  }
  async function editWeights() {
    const c = prioCfg;
    const v = await dialog('Priority weights & thresholds', `
      <div class="row2"><label class="field"><span>Weight: effect size</span><input type="number" step="0.1" id="w-e" value="${c.weights.effect}"></label><label class="field"><span>Weight: significance</span><input type="number" step="0.1" id="w-s" value="${c.weights.significance}"></label></div>
      <div class="row2"><label class="field"><span>Evidence High ≥</span><input type="number" id="w-h" value="${c.bioHigh}"></label><label class="field"><span>Evidence Medium ≥</span><input type="number" id="w-m" value="${c.bioMedium}"></label></div>
      <div class="row2"><label class="field"><span>Expression floor (TPM)</span><input type="number" step="0.5" id="w-f" value="${c.floorTpm}"></label><label class="field"><span>Not significant above adj p</span><input type="number" step="0.01" id="w-q" value="${c.significantQ}"></label></div>
      <div class="hint">Saved for this browser and written into every export (README sheet). Tier matrix is shown above the ranking.</div>`,
      [{ label: 'Reset defaults', value: () => 'reset' }, { label: 'Cancel', value: () => null }, { label: 'Save', primary: true, value: b => ({ weights: { effect: +b.querySelector('#w-e').value, significance: +b.querySelector('#w-s').value }, bioHigh: +b.querySelector('#w-h').value, bioMedium: +b.querySelector('#w-m').value, floorTpm: +b.querySelector('#w-f').value, significantQ: +b.querySelector('#w-q').value }) }]);
    if (!v) return;
    prioCfg = v === 'reset' ? { ...PRI.PRIORITY_DEFAULTS } : { ...prioCfg, ...v, version: (prioCfg.version || 1) + (v === 'reset' ? 0 : 0.1) };
    await set({ priorityCfg: prioCfg }); render();
  }

  // ---- final report ----
  async function vReport(v) {
    $('v-title').textContent = 'Final prioritization report'; $('v-sub').textContent = 'top candidates across your active cancer projects';
    const data = await rankingData(), rk = PRI.globalRanking(data, prioCfg), top = rk.filter(r => r.tier && r.tier <= 3).slice(0, 25);
    const t = $('tools'); t.hidden = false; t.innerHTML = `<span class="grow"></span><button class="btn" id="rep-dl" data-i="download">Save as HTML</button><button class="btn ghost" id="rep-pr">Print / PDF</button>`;
    const totals = data.map(d => ({ c: d.cancer, n: d.genes.length, s: d.genes.filter(g => g.cls).length }));
    const html = `<article class="report" id="report">
      <h2>Cancer gene prioritization report</h2><p class="muted">Generated ${new Date().toLocaleString()} · literature rules v${GPC_RULES.version} · priority rules v${prioCfg.version}</p>
      <h3>Scope</h3><p>${totals.map(x => `${x.c}: ${x.s}/${x.n} genes screened`).join(' · ') || 'No projects.'}</p>
      <h3>Top candidates (tiers 1–3)</h3>
      ${top.length ? `<table class="r-table"><thead><tr><th>#</th><th>Tier</th><th>Cancer</th><th>Gene</th><th>Novelty</th><th>Evidence</th><th>log2FC</th><th>adj p</th><th>Reason</th><th>Missing evidence</th></tr></thead><tbody>
        ${top.map(r => `<tr><td>${r.rank}</td><td>${r.tier}</td><td>${r.cancer}</td><td><b>${esc(r.symbol)}</b>${r.multiCancer ? ' (multi-cancer)' : ''}</td><td>${esc(r.novelty)}</td><td>${r.bio.level} (${r.bio.score})</td><td>${fmtFc(r.fc)}</td><td>${fmtQ(r.q)}</td><td>${esc(r.why)}</td><td>${['sample-level consistency', 'survival association', ...(r.novelty === 'Uncertain' ? ['manual literature review'] : [])].join(', ')}</td></tr>`).join('')}</tbody></table>` : '<p>No candidates in tiers 1–3 yet. Screen more genes first.</p>'}
      <h3>Method</h3><ul><li>Expression: GEPIA2 Differential Genes (TCGA tumor vs TCGA normal + GTEx), imported per cancer with row-count checks.</li>
        <li>Literature: Tier 1 NCBI E-utilities (abstracts, MeSH, keywords, retractions, Gene↔PubMed links), Tier 2 Google Scholar (≤ 3 searches, top 10). Failed searches = UNCLEAR, never "no research".</li>
        <li>Priority: novelty (screening class) and biological evidence (within-cancer percentiles) kept separate; tier from a fixed matrix (shown in Global ranking).</li></ul>
      <h3>Limitations</h3><ul>${PRI.LIMITATIONS.map(l => `<li>${esc(l)}</li>`).join('')}<li>Automatic literature classification is not 100% accurate; check the evidence of every top candidate yourself.</li></ul></article>`;
    v.innerHTML = html;
    $('rep-dl').onclick = () => download('prioritization-report_' + today() + '.html', new Blob([`<!doctype html><meta charset="utf-8"><title>Prioritization report</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:1100px;margin:24px auto;color:#141826}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}.muted{color:#666}</style>${html}`], { type: 'text/html' }));
    $('rep-pr').onclick = () => window.print();
  }

  // ---------------- settings (filters) ----------------
  function fillFilters() {
    const f = filterCfg();
    $('o-floor').value = f.expressionFloorTpm; $('o-noncoding').checked = f.flagNonCoding; $('o-clone').checked = f.flagCloneIds;
    $('o-hgnc').innerHTML = hgnc ? `HGNC file loaded (${hgnc.meta ? hgnc.meta.count.toLocaleString() : ''} genes) — biotypes come from HGNC.` : 'No HGNC file loaded: biotypes are only guessed for clone IDs / LINC / -AS names; pseudogenes are not guessed. Load it in Research → Settings.';
  }
  ['o-floor', 'o-noncoding', 'o-clone'].forEach(id => $(id).addEventListener('change', async () => {
    settings.filters = { expressionFloorTpm: Math.max(0, +$('o-floor').value || 0), flagNonCoding: $('o-noncoding').checked, flagCloneIds: $('o-clone').checked };
    await set({ projSettings: settings }); toast('Filter settings saved — they apply to the next import (re-import to re-flag a project).');
  }));

  // ---------------- boot ----------------
  (async () => {
    const d = await get(['projSettings', 'settings', 'hgnc', 'priorityCfg', 'projInbox']);
    settings = d.projSettings || {}; settings.research = d.settings || {}; hgnc = d.hgnc || null;
    if (d.priorityCfg) prioCfg = { ...PRI.PRIORITY_DEFAULTS, ...d.priorityCfg };
    fillFilters(); renderPF(); await refreshOverview(); renderPList();
    let last = null, lv = null; try { last = localStorage.getItem('pj-open'); lv = localStorage.getItem('pj-view'); } catch (e) {}
    if (last && st.overview.some(o => o.id === last)) st.pid = last;
    setView(lv && ['overview', 'project', 'saved', 'ranking', 'report'].includes(lv) ? lv : 'overview');
    // a full list sent from the GEPIA2 page
    if (d.projInbox && Date.now() - d.projInbox.at < 10 * 60 * 1000) {
      const inbox = d.projInbox; await del('projInbox');
      let pr = (await store.listProjects({ includeArchived: true })).find(p => p.cancer === inbox.cancer && p.paramsHash === G.paramsHash({ dataset: 'GEPIA2', method: inbox.params.method, fcCutoff: inbox.params.fcCutoff, qCutoff: inbox.params.qCutoff, type: 'gene' }));
      if (!pr) pr = await newProject({ cancer: inbox.cancer, ...inbox.params });
      else await openProject(pr.id);
      if (pr) importDialog(pr.id, inbox);
    }
  })();
})();
