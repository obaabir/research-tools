// Expression → Gene notes: queue genes for GEPIA2 Quick Search (read by the GEPIA page script), list the saved notes
// by category in read order, select, and compare. Expression difference only — not proof of biological importance.
(() => {
  const Q = GPC_QS, I = GX_ICON;
  const S = chrome.storage.local;
  const get = k => new Promise(r => S.get(k, r));
  const set = o => new Promise(r => S.set(o, r));
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtD = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const NC = '<span class="nc">not captured</span>';
  const v = (x, d) => x == null ? NC : (d != null ? (+x).toFixed(d) : x);
  const STATUS = { RESEARCH_FOUND: 'Research found', MENTION_ONLY: 'Mention only', NO_RELEVANT: 'No research', UNCLEAR: 'Unclear' };

  let notes = { list: [] }, queue = null, sel = new Set(), open = new Set(), result = null;
  let sortKey = 'rank', sortDir = 1, heatN = 30;              // compare table sort + heatmap rows shown

  // ---------------- mode switch (Gene notes | Batch analysis) ----------------
  function setMode(m) {
    document.querySelectorAll('.mode-tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.mode === m));
    $('notes-side').hidden = $('notes-main').hidden = m !== 'notes';
    $('batch-side').hidden = $('batch-main').hidden = m !== 'batch';
    try { localStorage.setItem('ex-mode', m); } catch (e) {}
  }
  document.querySelectorAll('.mode-tabs .tab').forEach(t => t.onclick = () => setMode(t.dataset.mode));
  document.querySelector('.mode-tabs').hidden = true;          // Expression = Gene notes only (Batch analysis hidden, not deleted)
  document.querySelectorAll('#notes-side [data-i]').forEach(el => { if (!el.querySelector('svg')) el.insertAdjacentHTML('afterbegin', I(el.dataset.i, 15)); });

  // ---------------- queue ----------------
  const DELAY = { delayMin: 5, delayMax: 10 };                // polite default delay between genes (seconds)
  function openGepia() { try { chrome.runtime.sendMessage({ type: 'openGepiaGeneral' }, () => void chrome.runtime.lastError); } catch (e) {} }
  // picked genes (from "Import no-research genes"): [{g, s, cat}] in serial order + the ticked ones
  let pick = [], picked = new Set(), lastIdx = null;
  $('qs-start').onclick = async () => {
    const q = (await get('qsQueue')).qsQueue;
    const chosen = pick.filter(x => picked.has(x.g));
    if (!chosen.length) {
      if (q && (q.state === 'paused' || q.state === 'error') && q.pos < q.items.length) { await set({ qsQueue: { ...q, ...DELAY, state: 'running', msg: '' } }); openGepia(); return; }   // Resume
      $('qs-msg').textContent = 'Select genes first: Import no-research genes, then type How many or tick genes.'; return;
    }
    // Start reads ONLY the selected genes: the waiting part of the queue is replaced by them (finished genes stay in history)
    const base = q ? { ...q, items: q.items.slice(0, q.pos) } : { items: [], pos: 0 };
    const nq = Q.addToQueue({ ...base, state: 'idle' }, chosen.map(x => ({ g: x.g, cat: x.cat })));
    await set({ qsQueue: { ...nq, ...DELAY, state: 'running', msg: '' } });
    $('qs-msg').textContent = `${chosen.length} selected gene(s) queued.`;
    openGepia();
  };
  $('qs-pause').onclick = async () => { const q = (await get('qsQueue')).qsQueue; if (q) await set({ qsQueue: { ...q, state: 'paused', msg: 'Paused — press Resume to continue.' } }); };
  // cancers = your real projects (same as Projects → Saved results)
  const pstore = GPC_STORE.createStore(GPC_STORE.idbBackend('gpc-projects'));
  async function fillImport() {
    let cs = [];
    try { cs = [...new Set((await pstore.listProjects()).map(p => p.cancer))].sort(); } catch (e) {}
    const cur = $('qs-imp-c').value;
    $('qs-imp-c').innerHTML = cs.length ? cs.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('') : '<option value="">No cancer project yet</option>';
    $('qs-imp').disabled = !cs.length;
  }
  // import = ALL no-research genes of that cancer in serial order: exactly the Saved results rule
  // "Only genes without research" (checked for THIS cancer and not Research found)
  $('qs-imp').onclick = async () => {
    const c = $('qs-imp-c').value; if (!c) return;
    const m = ((await get('savedResults')).savedResults || {})[c] || {};
    const ents = Object.entries(m).map(([g, x]) => ({ g, s: x.s })).sort((a, b) => a.s - b.s);
    const d = await get(ents.map(e => 'res:' + e.g + '|' + c));
    pick = [];
    ents.forEach(e => { const r = d['res:' + e.g + '|' + c]; if (!r || r.stale || !GPC_BATCH.inScope(r, 'without')) return; const cls = GPC_BATCH.effective(r); pick.push({ g: e.g, s: e.s, cat: `${c} · ${STATUS[cls] || cls}` }); });
    picked = new Set(); lastIdx = null;
    $('qs-n').value = '';
    renderPick();
    $('qs-msg').textContent = pick.length ? '' : `No gene of ${c} is checked "without research" yet (genes are checked in the Research tab).`;
  };
  function renderPick() {
    $('qs-pick').hidden = !pick.length;
    $('qs-total').textContent = `${pick.length} no-research gene${pick.length === 1 ? '' : 's'}`;
    $('qs-plist').innerHTML = pick.map((x, i) => `<label class="chk"><input type="checkbox" data-k="${i}" ${picked.has(x.g) ? 'checked' : ''}><span class="num muted">${x.s}</span> <b class="gx-mono">${esc(x.g)}</b> <small class="muted">${esc(x.cat.split(' · ')[1] || '')}</small></label>`).join('');
    syncPick();
  }
  function syncPick() {
    const a = $('qs-pall'); a.checked = pick.length > 0 && picked.size === pick.length; a.indeterminate = picked.size > 0 && !a.checked;
    $('qs-start').innerHTML = I('play', 15) + (picked.size ? `Start (${picked.size})` : (queue && (queue.state === 'paused' || queue.state === 'error') && queue.pos < queue.items.length ? 'Resume' : 'Start'));
  }
  $('qs-n').oninput = () => { const n = Math.max(0, Math.min(pick.length, parseInt($('qs-n').value, 10) || 0)); picked = new Set(pick.slice(0, n).map(x => x.g)); lastIdx = null; $('qs-plist').querySelectorAll('input').forEach(cb => { cb.checked = picked.has(pick[+cb.dataset.k].g); }); syncPick(); };
  $('qs-pall').onchange = e => { picked = e.target.checked ? new Set(pick.map(x => x.g)) : new Set(); $('qs-plist').querySelectorAll('input').forEach(cb => { cb.checked = e.target.checked; }); syncPick(); };
  $('qs-plist').addEventListener('click', e => {
    const cb = e.target.closest('input[data-k]'); if (!cb) return;
    const i = +cb.dataset.k;
    if (e.shiftKey && lastIdx != null) {                       // shift-click: set the whole range like this box
      const [a, b] = [Math.min(lastIdx, i), Math.max(lastIdx, i)];
      for (let k = a; k <= b; k++) { cb.checked ? picked.add(pick[k].g) : picked.delete(pick[k].g); }
      $('qs-plist').querySelectorAll('input').forEach(x => { x.checked = picked.has(pick[+x.dataset.k].g); });
    } else cb.checked ? picked.add(pick[i].g) : picked.delete(pick[i].g);
    lastIdx = i; syncPick();
  });
  function renderQueue() {
    const q = queue;
    const st = q ? q.state : 'idle';
    const total = q ? q.items.length : 0, pos = q ? q.pos : 0;
    $('qs-prog').innerHTML = total ? `<b>${pos} of ${total}</b> read${q.current ? ` · now <b>${esc(q.current)}</b>` : ''} · ${st}` : '';
    $('qs-msg').textContent = q && q.msg ? q.msg : $('qs-msg').textContent;
    syncPick();
    $('qs-start').disabled = st === 'running';
    $('qs-pause').disabled = st !== 'running';
  }

  // ---------------- notes list ----------------
  function render() {
    const list = notes.list.slice().sort((a, b) => a.serial - b.serial);
    const ok = list.filter(n => n.status === 'ok');
    [...sel].forEach(g => { if (!ok.some(n => n.gene === g)) sel.delete(g); });
    $('qs-count').textContent = list.length ? `${list.length} genes · ${ok.length} read · ${list.length - ok.length} failed` : '';
    $('qs-compare').disabled = sel.size < 1;
    $('qs-compare').textContent = `Compare selected (${sel.size})`;
    if (!list.length) { $('qs-view').innerHTML = `<div class="mx-empty"><div><div class="ic">${I('grid', 22)}</div><b>No gene notes yet</b>Choose a cancer on the left, press Import no-research genes, select genes and press Start — or search a gene yourself on the GEPIA2 General page.</div></div>`; return; }
    const groups = []; const gi = new Map();
    list.forEach(n => { const c = n.category || 'Uncategorised'; if (!gi.has(c)) { gi.set(c, groups.length); groups.push({ c, items: [] }); } groups[gi.get(c)].items.push(n); });
    const allOk = ok.length && ok.every(n => sel.has(n.gene));
    let h = (result ? resultHTML() : '') + `<div class="r-table-wrap qs-list"><table class="r-table"><thead><tr><th><input type="checkbox" id="qs-all" ${allOk ? 'checked' : ''} aria-label="Select all read genes"></th><th>#</th><th>Gene</th><th>GEPIA2 marks</th><th>Read</th><th>Status</th></tr></thead><tbody>`;
    groups.forEach(g => {
      const gOk = g.items.filter(n => n.status === 'ok'), gAll = gOk.length && gOk.every(n => sel.has(n.gene));
      h += `<tr class="grp" data-cat="${esc(g.c)}"><td><input type="checkbox" data-gsel ${gAll ? 'checked' : ''} ${gOk.length ? '' : 'disabled'} aria-label="Select all read genes in ${esc(g.c)}"></td><td colspan="5">${esc(g.c)} <span class="muted">(${g.items.length}${gOk.length !== g.items.length ? `, ${gOk.length} read` : ''})</span></td></tr>`;
      g.items.forEach(n => {
        const s = n.status === 'ok' ? Q.summarize(n) : null;
        h += `<tr data-g="${esc(n.gene)}" class="${n.status !== 'ok' ? 'failed' : ''}"><td><input type="checkbox" data-sel ${sel.has(n.gene) ? 'checked' : ''} ${n.status !== 'ok' ? 'disabled title="Not read — cannot be compared"' : ''} aria-label="Select ${esc(n.gene)}"></td>
          <td class="num">${n.serial}</td><td class="g"><button class="linkbtn" data-open>${esc(n.gene)}</button>${n.description ? `<br><small class="muted">${esc(n.description.slice(0, 60))}</small>` : ''}</td>
          <td>${s ? `<span class="up">▲ ${s.up}</span> <span class="down">▼ ${s.down}</span>${s.notCaptured ? ` <small class="muted">· ${s.notCaptured} not captured</small>` : ''}` : '—'}</td>
          <td>${fmtD(n.readAt)}</td><td>${n.status === 'ok' ? `<span class="okb">${I('found', 13)} read</span>${(n.missing || []).length ? ` <small class="nc">${esc(n.missing.join(', '))} not captured</small>` : ''}` : `<span class="failb">${I('alert', 13)} failed</span> <small class="muted">${esc(n.error || '')}</small>`}</td></tr>`;
        if (open.has(n.gene) && n.status === 'ok') h += `<tr class="detail"><td></td><td colspan="5">${detailHTML(n)}</td></tr>`;
      });
    });
    h += '</tbody></table></div>';
    $('qs-view').innerHTML = h;
    // selection changes only update the checkboxes + button (no full redraw: fast with 200 genes)
    const syncSel = () => {
      $('qs-view').querySelectorAll('[data-sel]').forEach(cb => { cb.checked = sel.has(cb.closest('tr').dataset.g); });
      $('qs-view').querySelectorAll('[data-gsel]').forEach(cb => { const g = groups.find(x => x.c === cb.closest('tr').dataset.cat); const o = g.items.filter(n => n.status === 'ok'); cb.checked = o.length > 0 && o.every(n => sel.has(n.gene)); cb.indeterminate = !cb.checked && o.some(n => sel.has(n.gene)); });
      const a = $('qs-all'); a.checked = ok.length > 0 && ok.every(n => sel.has(n.gene)); a.indeterminate = !a.checked && sel.size > 0;
      $('qs-compare').disabled = sel.size < 1; $('qs-compare').textContent = `Compare selected (${sel.size})`;
    };
    $('qs-all').onchange = e => { ok.forEach(n => e.target.checked ? sel.add(n.gene) : sel.delete(n.gene)); syncSel(); };
    $('qs-view').querySelectorAll('[data-gsel]').forEach(cb => cb.onchange = () => {
      const g = groups.find(x => x.c === cb.closest('tr').dataset.cat);
      g.items.filter(n => n.status === 'ok').forEach(n => cb.checked ? sel.add(n.gene) : sel.delete(n.gene)); syncSel(); });
    syncSel();
    $('qs-view').querySelectorAll('[data-sel]').forEach(cb => cb.onchange = () => { const g = cb.closest('tr').dataset.g; cb.checked ? sel.add(g) : sel.delete(g); syncSel(); });
    $('qs-view').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const g = b.closest('tr').dataset.g; open.has(g) ? open.delete(g) : open.add(g); render(); });
    const x = $('qs-res-x'); if (x) x.onclick = () => { result = null; render(); };
    $('qs-view').querySelectorAll('[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; sortDir = sortKey === k ? -sortDir : (k === 'gene' || k === 'rank' ? 1 : -1); sortKey = k; render(); });
    const more = $('qs-more'); if (more) more.onclick = () => { heatN += 30; render(); };
    const all = $('qs-heat-all'); if (all) all.onclick = () => { heatN = Infinity; render(); };
  }
  function detailHTML(n) {
    const rows = Q.CODES.map(c => { const x = n.cancers[c];
      return `<tr><td class="g">${c}</td><td class="num">${v(x.tm)}</td><td class="num">${v(x.nm)}</td><td class="num">${x.nT == null ? NC : x.nT} / ${x.nN == null ? (c === 'MESO' || c === 'UVM' ? '—' : NC) : x.nN}</td>
        <td class="num">${x.fc == null ? NC : (x.fc > 0 ? '+' : '') + x.fc.toFixed(2)}</td><td>${x.mark === 'up' ? '<span class="up">▲ red (higher in tumor)</span>' : x.mark === 'down' ? '<span class="down">▼ green (lower in tumor)</span>' : x.mark === 'none' ? '—' : NC}</td></tr>`; }).join('');
    return `<div class="qs-detail"><div class="kv2"><span>Ensembl</span><b>${v(n.ensembl)}</b><span>Aliases</span><b>${v(n.aliases)}</b><span>Summary</span><b>${n.summary ? esc(n.summary) : NC}</b></div>
      <table class="r-table mini"><thead><tr><th>Cancer</th><th>Tumor TPM</th><th>Normal TPM</th><th>n tumor / normal</th><th>log2FC</th><th>GEPIA2 mark</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ---------------- compare ----------------
  // compare = saved notes only (no GEPIA2 search is made here)
  $('qs-compare').onclick = () => { result = Q.compare(notes.list.filter(n => sel.has(n.gene))); sortKey = 'rank'; sortDir = 1; heatN = 30; render(); $('qs-view').scrollTop = 0; };
  function resultHTML() {
    const { rows, final, excluded } = result;
    // NOTE 8: nothing missing is ignored silently — excluded genes and not-captured cancers are listed here
    const allNc = rows.length ? Q.CODES.filter(c => rows.every(r => r.notCapturedCodes.includes(c))) : [];
    const someNc = rows.filter(r => r.notCapturedCodes.some(c => !allNc.includes(c)));
    const warn = (excluded.length || allNc.length || someNc.length) ? `<div class="banner inline qs-warn">${I('alert', 15)}<div><b>Not captured — not used in the ranking:</b>
      ${excluded.length ? `<br>${excluded.length} gene(s) excluded: ${excluded.map(x => `<b>${esc(x.gene)}</b> (${esc(x.why)})`).join(', ')}` : ''}
      ${allNc.length ? `<br>${allNc.join(', ')}: no median on the GEPIA2 page for any of these genes.` : ''}
      ${someNc.length ? `<br>${someNc.map(r => `<b>${esc(r.gene)}</b>: ${r.notCapturedCodes.filter(c => !allNc.includes(c)).join(', ')}`).join('; ')}` : ''}</div></div>` : '';
    const fin = final.length ? final.map(r => `<b class="gx-mono">${esc(r.gene)}</b> — strongest in ${r.strongest.map(x => `<b>${x.code}</b> (${x.fc > 0 ? '▲ higher' : '▼ lower'} in tumor, log2FC ${x.fc > 0 ? '+' : ''}${x.fc.toFixed(2)})`).join(', ')}`).join('<br>')
      : 'None of the selected genes has a GEPIA2-marked cancer above the expression floor.';
    const key = { rank: r => r.rank, gene: r => r.gene, score: r => r.score, counted: r => r.counted }[sortKey];
    const sorted = rows.slice().sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : a.rank - b.rank) * sortDir; });
    const th = (k, label) => `<th data-sort="${k}" class="sortable${sortKey === k ? ' on' : ''}" aria-sort="${sortKey === k ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'}">${label}${sortKey === k ? (sortDir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
    const shown = Math.min(heatN, rows.length);
    return `<section class="qs-result"><div class="qs-res-h"><b>Comparison of ${rows.length} gene${rows.length > 1 ? 's' : ''}</b><span class="muted">from saved notes only — no new GEPIA2 searches</span><button class="btn icon" id="qs-res-x" aria-label="Close comparison">${I('x', 15)}</button></div>
      <div class="final">${I('found', 16)}<div><span class="lbl">Final gene${final.length > 1 ? 's' : ''}</span><br>${fin}</div></div>${warn}
      <p class="hint">Score = sum of |log2FC| (log2 of (tumor+1)/(normal+1) medians) over the cancers GEPIA2 marks red or green, counting only cancers where tumor or normal median is at least ${Q.FLOOR} TPM. This shows an expression difference, not proof of biological importance.</p>
      <div class="r-table-wrap qs-rank"><table class="r-table"><thead><tr>${th('rank', '#')}${th('gene', 'Gene')}<th>Category</th><th>Strongest cancers</th><th>Direction</th>${th('score', 'Size (score)')}${th('counted', 'Cancers affected')}<th>Reason</th></tr></thead><tbody>
      ${sorted.map(r => `<tr><td class="num">${r.rank}</td><td class="g"><b>${esc(r.gene)}</b></td><td>${esc(r.category || '')}</td><td>${r.strongest.map(x => `${x.code} <span class="${x.fc > 0 ? 'up' : 'down'}">${x.fc > 0 ? '▲' : '▼'}${Math.abs(x.fc).toFixed(2)}</span>`).join(', ') || '—'}</td>
        <td>${r.direction}</td><td class="num"><b>${r.score}</b></td><td class="num">${r.counted}${r.marked !== r.counted ? ` <small class="muted">(${r.marked} marked)</small>` : ''}</td><td class="why">${esc(r.why)}</td></tr>`).join('')}</tbody></table></div>
      <div class="heat-h"><b>Heatmap</b> <span class="muted">top ${shown} of ${rows.length} by rank</span></div>
      <div class="chart-wrap">${heatmap(rows.slice(0, shown).map(r => notes.list.find(n => n.gene === r.gene)))}</div>
      ${shown < rows.length ? `<div class="heat-more"><button class="btn" id="qs-more">Show ${Math.min(30, rows.length - shown)} more</button><button class="btn ghost" id="qs-heat-all">Show all ${rows.length}</button></div>` : ''}</section>`;
  }
  function heatmap(list) {
    const dark = document.body.dataset.theme !== 'light';
    const P = dark ? { up: '#e66767', down: '#3fae6a', mid: '#383835', na: '#1d2238', t: '#E8EBF4', m: '#7D859B' } : { up: '#e34948', down: '#1f8f4e', mid: '#f0efec', na: '#e2e3e8', t: '#141826', m: '#6B7389' };
    const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const mix = (a, b, t) => { const A = hx(a), B = hx(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join(''); };
    const CW = 24, RH = 20, LW = 110, TH = 64, w = LW + Q.CODES.length * CW + 8, h = TH + list.length * RH + 30;
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, system-ui, sans-serif" role="img" aria-label="log2 fold change, genes by cancers">`;
    Q.CODES.forEach((c, i) => { const x = LW + i * CW + CW / 2; s += `<text x="${x}" y="${TH - 6}" transform="rotate(-55 ${x} ${TH - 6})" font-size="10" fill="${P.m}" font-family="Consolas, monospace">${c}</text>`; });
    list.forEach((n, r) => {
      const y = TH + r * RH;
      s += `<text x="${LW - 8}" y="${y + RH / 2 + 4}" text-anchor="end" font-size="11" fill="${P.t}" font-family="Consolas, monospace">${esc(n.gene)}</text>`;
      Q.CODES.forEach((c, i) => {
        const x = n.cancers[c], cx = LW + i * CW;
        const t = x.fc == null ? 0 : Math.min(Math.abs(x.fc) / 4, 1), marked = x.mark === 'up' || x.mark === 'down';
        const fill = x.fc == null ? P.na : mix(P.mid, x.fc >= 0 ? P.up : P.down, marked ? 0.35 + 0.65 * t : 0.25 * t);
        s += `<rect x="${cx + 1}" y="${y + 1}" width="${CW - 2}" height="${RH - 2}" rx="3" fill="${fill}"><title>${esc(n.gene)} ${c}: ${x.tm == null ? 'not captured' : `tumor ${x.tm} / normal ${x.nm} TPM, log2FC ${x.fc.toFixed(2)}`}${marked ? ', GEPIA2 ' + (x.mark === 'up' ? 'red (higher in tumor)' : 'green (lower in tumor)') : ''}</title></rect>`;
        if (marked) s += `<text x="${cx + CW / 2}" y="${y + RH / 2 + 3.5}" text-anchor="middle" font-size="9" fill="${0.35 + 0.65 * t > 0.6 ? '#fff' : P.t}" pointer-events="none">${x.mark === 'up' ? '▲' : '▼'}</text>`;
      });
    });
    const ly = TH + list.length * RH + 18;
    s += `<rect x="${LW}" y="${ly - 9}" width="12" height="12" rx="2" fill="${mix(P.mid, P.up, 0.9)}"/><text x="${LW + 16}" y="${ly + 1}" font-size="10.5" fill="${P.m}">▲ higher in tumor (GEPIA2 red)</text>` +
         `<rect x="${LW + 190}" y="${ly - 9}" width="12" height="12" rx="2" fill="${mix(P.mid, P.down, 0.9)}"/><text x="${LW + 206}" y="${ly + 1}" font-size="10.5" fill="${P.m}">▼ lower in tumor (GEPIA2 green) · faint = no mark · gray = not captured</text>`;
    return s + '</svg>';
  }

  // ---------------- boot + live updates ----------------
  let rT = 0;
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.qsQueue) { queue = ch.qsQueue.newValue || null; renderQueue(); }
    if (ch.qsNotes) { notes = ch.qsNotes.newValue || { list: [] }; clearTimeout(rT); rT = setTimeout(render, 200); }
    if (ch.savedResults) fillImport();
  });
  (async () => {
    setMode('notes');
    const d = await get(['qsNotes', 'qsQueue']);
    notes = d.qsNotes || { list: [] }; queue = d.qsQueue || null;
    fillImport(); renderQueue(); render();
  })();
})();
