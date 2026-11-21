// Dashboard: runs the batch (one Scholar tab at a time; optional PubMed/journal verification),
// virtualised gene x cancer matrix, evidence popup, detail drawer with overrides, review mode, CSV export.
// All state lives in chrome.storage.local.
(() => {
  const R0 = GPC_RULES, CANCERS = GPC_CANCERS, EN = GPC_ENGINE, UI = GPC_UI, I = GX_ICON;
  const CODES = Object.keys(CANCERS);
  const S = chrome.storage.local;
  const get = k => new Promise(r => S.get(k, r));
  const set = o => new Promise(r => S.set(o, r));
  const del = k => new Promise(r => S.remove(k, r));
  const $ = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MY_ID = Math.random().toString(36).slice(2);
  const clone = o => JSON.parse(JSON.stringify(o));

  let rules = clone(R0);
  let hgnc = null, hgncSetCache = null;
  let running = false, stopFlag = false, lastBlockedTab = null;
  let job = { combos: [], pos: 0, state: 'idle' };
  let idx = {};                         // code -> { gene: idx value }
  let batch = null;                     // the genes YOU sent (current Research batch) — the only genes shown here
  let loaded = false;

  // icons in static markup
  document.querySelectorAll('[data-i]').forEach(el => {
    const svg = I(el.dataset.i, el.classList.contains('logo') ? 18 : 15);
    if (el.tagName === 'SUMMARY' || el.tagName === 'BUTTON') el.insertAdjacentHTML('afterbegin', svg); else el.innerHTML = svg;
  });

  // ---------------- theme ----------------
  function applyTheme(t) {
    document.body.dataset.theme = t;
    document.documentElement.dataset.theme = t;
    $('b-theme').innerHTML = I(t === 'dark' ? 'sun' : 'moon', 16);
    $('b-theme').title = t === 'dark' ? 'Light theme' : 'Dark theme';
    try { localStorage.setItem('gx-theme', t); } catch (e) {}
    set({ uiTheme: t });
  }
  let theme = 'dark';
  try { theme = localStorage.getItem('gx-theme') || 'dark'; } catch (e) {}
  applyTheme(theme);
  $('b-theme').onclick = () => applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');

  // ---------------- Scholar (one background tab per query; scholar.js / sorry.js report back) ----------------
  const scholarUrl = q => 'https://scholar.google.com/scholar?hl=en&as_sdt=0%2C5&q=' + encodeURIComponent(q) +
    (rules.topN > 10 ? '&num=' + Math.min(20, rules.topN) : '') + '&gpc=1';
  function scholar(q) {
    return new Promise(async resolve => {
      const key = 'sq:' + q, bkey = 'sqblock:' + q, ekey = 'sqerr:' + q;
      await del([bkey, ekey]);
      let tabId = null, done = false, timer = null;
      const finish = r => { if (done) return; done = true; chrome.storage.onChanged.removeListener(onCh); clearTimeout(timer); resolve(r); };
      const onCh = (ch, area) => {
        if (area !== 'local') return;
        if (ch[key] && ch[key].newValue && ch[key].newValue.status === 'ok') finish(ch[key].newValue);
        else if (ch[bkey] && ch[bkey].newValue) { lastBlockedTab = tabId; finish({ status: 'blocked' }); }
        else if (ch[ekey] && ch[ekey].newValue) { closeTab(tabId); finish({ status: 'error', error: ch[ekey].newValue.error }); }
      };
      chrome.storage.onChanged.addListener(onCh);
      try { tabId = (await chrome.tabs.create({ url: scholarUrl(q), active: false })).id; }
      catch (e) { finish({ status: 'error', error: 'could not open tab: ' + e.message }); return; }
      timer = setTimeout(async () => {
        let url = '';
        try { const t = await chrome.tabs.get(tabId); url = t.url || t.pendingUrl || ''; } catch (e) {}
        if (/google\.[a-z.]+\/sorry\//i.test(url) || /captcha/i.test(url)) { lastBlockedTab = tabId; finish({ status: 'blocked' }); }
        else { closeTab(tabId); finish({ status: 'error', error: 'timeout (no answer from Scholar tab)' }); }
      }, rules.resultTimeoutSec * 1000);
    });
  }
  function closeTab(id) { if (id) chrome.tabs.remove(id).catch(() => {}); }

  // plain HTTP for the optional verification sources (NCBI / journal pages)
  async function http(url, opts = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || 30000);
    try {
      const r = await fetch(url, { method: opts.method || 'GET', body: opts.body, headers: opts.headers, credentials: 'omit', redirect: 'follow', signal: ctrl.signal });
      return { status: r.status, text: await r.text() };
    } catch (e) { return { status: 0, text: String(e.message || e) }; }
    finally { clearTimeout(t); }
  }

  // ---------------- HGNC (local name list, optional) ----------------
  function geneInfo(g) {
    if (!hgnc) return null;
    const own = hgnc.map[g];
    if (own) return { name: own.n, aliases: own.a || [] };
    const cur = hgnc.prev[g];
    if (cur && hgnc.map[cur]) return { name: hgnc.map[cur].n, aliases: [cur, ...(hgnc.map[cur].a || [])] };
    return null;
  }
  const hgncSet = () => hgnc ? (hgncSetCache || (hgncSetCache = new Set(Object.keys(hgnc.map)))) : null;
  function parseHGNC(text) {
    const lines = text.split(/\r?\n/);
    const head = lines.shift().split('\t').map(h => h.trim().replace(/^"|"$/g, ''));
    const col = n => head.indexOf(n);
    const iS = col('symbol'), iN = col('name'), iA = col('alias_symbol'), iP = col('prev_symbol'), iSt = col('status'), iLG = col('locus_group'), iLT = col('locus_type'), iE = col('ensembl_gene_id');
    if (iS < 0 || iN < 0) throw new Error('Not an HGNC file: columns "symbol" and "name" are missing.');
    const rows = [];
    for (const l of lines) {
      if (!l.trim()) continue;
      const c = l.split('\t').map(x => x.trim().replace(/^"|"$/g, ''));
      if (iSt >= 0 && c[iSt] && !/approved/i.test(c[iSt])) continue;
      const split = i => (i >= 0 && c[i] ? c[i].split('|').map(s => s.trim()).filter(Boolean) : []);
      rows.push({ s: c[iS], n: c[iN], a: split(iA), p: split(iP), lg: iLG >= 0 ? c[iLG] : '', lt: iLT >= 0 ? c[iLT] : '', e: iE >= 0 ? c[iE] : '' });
    }
    const approved = new Set(rows.map(r => r.s)), amb = new Set(R0.ambiguousSymbols);
    const map = {}, prev = {};
    for (const r of rows) {
      const al = [...r.p, ...r.a].filter(x => x !== r.s && !approved.has(x) && x.length >= R0.minAliasLength && !amb.has(x) && /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(x));
      map[r.s] = { n: r.n, a: [...new Set(al)].slice(0, 6), lg: r.lg || undefined, lt: r.lt || undefined, e: r.e || undefined };
      r.p.forEach(p => { if (!approved.has(p)) prev[p] = r.s; });
    }
    return { map, prev, count: rows.length };
  }

  // ---------------- storage-backed results ----------------
  async function saveResult(res) {
    const key = 'res:' + res.gene + '|' + res.cancer;
    const old = (await get(key))[key];
    if (old && old.override) res.override = old.override;          // never lose a manual decision
    await set({ [key]: res });
    await updateIdx(res);
  }
  async function updateIdx(res) {
    const ik = 'idx:' + res.cancer;
    const m = (await get(ik))[ik] || {};
    m[res.gene] = UI.idxValue(res);
    await set({ [ik]: m });
    idx[res.cancer] = m;
  }
  const getRes = async k => (await get('res:' + k))['res:' + k] || null;
  const getResult = async k => { const r = await getRes(k); return r && !r.stale ? r : null; };
  const loadJob = async () => (await get('job')).job || { combos: [], pos: 0, state: 'idle' };
  const saveJob = async j => { job = j; await set({ job: j }); renderStatus(); };
  async function takeInbox() { const inbox = (await get('inbox')).inbox || []; if (inbox.length) await set({ inbox: [] }); return inbox; }

  function makeEngine() {
    const deps = {
      rules, geneInfo: async g => geneInfo(g), hgncSet,
      cacheGet: async k => { const key = k.startsWith('sq:') || /^(pm|ncs|gl|jp|rb):/.test(k) ? k : 'sq:' + k; return (await get(key))[key] ?? null; },
      cacheSet: async (k, v) => { const key = k.startsWith('sq:') || /^(pm|ncs|gl|jp|rb):/.test(k) ? k : 'sq:' + k; await set({ [key]: v }); },
      scholar, sleep, now: () => Date.now(), random: Math.random,
      loadJob, saveJob, getResult, saveResult, takeInbox,
      shouldStop: () => stopFlag, log: m => console.log('[checker]', m)
    };
    if (rules.verify.enabled) {
      const base = { rules, http, sleep, now: () => Date.now(), random: Math.random, cacheGet: deps.cacheGet, cacheSet: deps.cacheSet };
      if (rules.verify.ncbi || rules.verify.crossCheck || rules.verify.geneLinks) deps.ncbi = GPC_NCBI.createNcbi(base);
      if (rules.verify.journalPages) deps.journal = GPC_JOURNAL.createJournal(base);
    }
    return EN.createEngine(deps);
  }

  // ---------------- run control ----------------
  async function start() {
    if (running) return;
    const lock = (await get('lock')).lock;
    if (lock && lock.id !== MY_ID && Date.now() - lock.at < 45000) { banner('Another dashboard tab is already running the batch. Use that tab, or close it and try again.', 'err'); return; }
    running = true; stopFlag = false;
    banner('');
    const beat = setInterval(() => set({ lock: { id: MY_ID, at: Date.now() } }), 15000);
    await set({ lock: { id: MY_ID, at: Date.now() } });
    renderStatus();
    try {
      const j = await makeEngine().run();
      if (j.state === 'blocked') {
        banner('Paused: Google Scholar is asking for a CAPTCHA (or blocked the request). Progress is saved. Please solve it in the Scholar tab (now in front), wait a few minutes, then press Resume.', 'warn');
        if (lastBlockedTab) chrome.runtime.sendMessage({ type: 'focusTab', tabId: lastBlockedTab });
      }
    } catch (e) {
      banner('Unexpected error: ' + e.message + ' — progress is saved; press Resume.', 'err');
      const j = await loadJob(); j.state = 'paused'; j.msg = 'Stopped by an error.'; await saveJob(j);
    } finally {
      clearInterval(beat); await del('lock'); running = false; renderStatus(); renderMatrix();
    }
  }

  // ---------------- banner + status ----------------
  function banner(text, kind) {
    const b = $('banner');
    b.hidden = !text;
    b.className = 'banner' + (kind === 'err' ? ' err' : '');
    b.innerHTML = text ? I('alert', 18) + `<div>${UI.esc(text)}</div>` : '';
  }
  function fmtDur(sec) {
    if (!isFinite(sec) || sec <= 0) return '—';
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.round(sec % 3600 / 60);
    return (d ? d + 'd ' : '') + (d || h ? h + 'h ' : '') + m + 'm';
  }
  function renderStatus() {
    const total = job.combos.length, pos = Math.min(job.pos, total);
    const state = running ? (stopFlag ? 'pausing' : 'running') : (job.state || 'idle');
    const pct = total ? Math.floor(pos / total * 100) : 0;
    const txt = { running: `Running · ${pct}%`, pausing: 'Pausing…', paused: `Paused · ${pct}%`, blocked: 'Paused — CAPTCHA', done: 'Done', idle: total ? `Ready · ${total - pos} queued` : 'Idle' }[state] || state;
    $('pill').dataset.s = state === 'pausing' ? 'paused' : state;
    $('pill-txt').textContent = txt;
    $('st-prog').textContent = `${pos} / ${total}`;
    $('st-pct').textContent = pct + '%';
    $('st-bar').style.width = (total ? pos / total * 100 : 0) + '%';
    $('st-req').textContent = (job.liveRequests || 0).toLocaleString();
    $('st-cache').textContent = (job.cacheHits || 0).toLocaleString();
    const perCombo = job.done > 5 ? (job.liveRequests || 0) / job.done : 1.5;
    $('st-eta').textContent = fmtDur((total - pos) * perCombo * ((rules.delayMinSec + rules.delayMaxSec) / 2 + 5));
    const cur = running && job.combos[job.pos];
    $('st-now').innerHTML = cur ? `Now: <b>${UI.esc(cur.replace('|', ' × '))}</b>` : '';
    $('st-msg').textContent = job.msg || '';
    $('b-start').innerHTML = I('play', 15) + (job.state === 'paused' || job.state === 'blocked' ? 'Resume' : 'Start');
    $('b-start').disabled = running;
    $('b-pause').disabled = !running;
  }
  $('b-start').onclick = () => start();
  $('b-pause').onclick = () => { stopFlag = true; renderStatus(); };
  // Clear: empty this Research view (genes, statuses, counters) + the waiting queue, and reset the GEPIA selection.
  // Checked results are NOT deleted: they stay cached and in Projects → Saved results.
  $('b-clearq').onclick = async () => {
    if (running) { banner('Pause first, then press Clear.', 'err'); return; }
    await set({ inbox: [], batch: null, selReset: Date.now() });
    batch = null;
    await saveJob({ combos: [], pos: 0, state: 'idle', liveRequests: 0, cacheHits: 0, done: 0 });
    banner('');
    renderMatrix();
  };

  // ---------------- add genes ----------------
  $('cancers').innerHTML = CODES.filter(c => !CANCERS[c].pseudo).map(c => `<label title="${UI.esc(CANCERS[c].name)}"><input type="checkbox" value="${c}">${c}</label>`).join('');
  $('c-all').onclick = () => document.querySelectorAll('#cancers input').forEach(i => { i.checked = true; });
  $('c-none').onclick = () => document.querySelectorAll('#cancers input').forEach(i => { i.checked = false; });
  $('b-add').onclick = async () => {
    const genes = [...new Set($('genes').value.split(/[\s,;]+/).map(s => s.trim()).filter(s => /^[A-Za-z0-9][A-Za-z0-9.\-_]*$/.test(s)))];
    const pan = rules.mode === 'pancancer';
    const codes = pan ? ['PAN'] : [...document.querySelectorAll('#cancers input:checked')].map(i => i.value).filter(c => c !== 'PAN');
    if (!genes.length || !codes.length) { $('add-msg').textContent = pan ? 'Enter at least one gene.' : 'Enter at least one gene and choose at least one cancer.'; return; }
    const keys = [];
    genes.forEach(g => codes.forEach(c => keys.push(g + '|' + c)));   // gene order -> best cache reuse
    if ($('recheck').checked) {
      for (let i = 0; i < keys.length; i += 500) {
        const have = await get(keys.slice(i, i + 500).map(k => 'res:' + k));
        const upd = {};
        Object.entries(have).forEach(([k, v]) => { upd[k] = { ...v, stale: true }; });
        if (Object.keys(upd).length) await set(upd);
      }
    }
    await addKeys(keys);
    {   // manually added genes join the Research view (one cancer column: the first one chosen)
      const code = codes[0], b0 = (await get('batch')).batch;
      const start = b0 && b0.cancer === code && b0.code === code ? Math.max(0, ...b0.genes.map(x => x.s)) : 0;
      const items = genes.map((g, i) => ({ g, s: start + i + 1 }));
      const sv = (await get('savedResults')).savedResults;
      await set({ batch: GPC_BATCH.mergeBatch(b0, { cancer: code, code, genes: items }), savedResults: GPC_BATCH.addSaved(sv, code, code, items) });
      if (codes.length > 1) banner(`All ${codes.length} cancers were queued, but this view shows one cancer (${code}). See Projects → Saved results for each cancer.`);
    }
    $('add-msg').textContent = `${keys.length.toLocaleString()} combinations added (${genes.length} genes × ${codes.length} cancers).`;
    $('genes').value = '';
    renderMatrix();
  };
  async function addKeys(keys) {
    const j = await loadJob();
    const have = new Set(j.combos);
    keys.forEach(k => { if (!have.has(k)) { j.combos.push(k); have.add(k); } });
    for (const k of keys) { const i = j.combos.lastIndexOf(k); if (i >= 0 && i < j.pos && !(await getResult(k))) j.combos.push(k); }
    if (j.state === 'done' && j.pos < j.combos.length) j.state = 'idle';
    await saveJob(j);
  }

  // ---------------- settings ----------------
  function fillSettings() {
    const pan = rules.mode === 'pancancer';
    $('mode-pan').checked = pan; $('mode-cancer').checked = !pan;
    $('pan-note').hidden = !pan;
    document.querySelector('.cancers-head').style.display = pan ? 'none' : '';
    $('cancers').style.display = pan ? 'none' : '';
    $('src-scholar').checked = !rules.verify.enabled; $('src-verify').checked = !!rules.verify.enabled;
    $('verify-opts').setAttribute('aria-disabled', String(!rules.verify.enabled));
    $('v-cc').checked = rules.verify.crossCheck; $('v-ccf').checked = rules.verify.crossCheckFirst; $('v-jp').checked = rules.verify.journalPages;
    $('v-key').value = rules.verify.apiKey || ''; $('v-email').value = rules.verify.email || '';
    $('s-dmin').value = rules.delayMinSec; $('s-dmax').value = rules.delayMaxSec; $('s-topn').value = rules.topN;
    $('s-pre').checked = rules.geneLevelPrecheck; $('s-name').checked = rules.useFullNameQuery; $('s-alias').checked = rules.useAliasQuery;
    $('s-simple').checked = !!rules.simpleMode;
  }
  async function saveSettings() {
    const n = (id, lo, hi, d) => { const v = parseFloat($(id).value); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const s = {
      delayMinSec: n('s-dmin', 1, 600, R0.delayMinSec), delayMaxSec: n('s-dmax', 1, 600, R0.delayMaxSec), topN: n('s-topn', 1, 20, R0.topN),
      mode: $('mode-cancer').checked ? 'cancer' : 'pancancer',
      geneLevelPrecheck: $('s-pre').checked, useFullNameQuery: $('s-name').checked, useAliasQuery: $('s-alias').checked, simpleMode: $('s-simple').checked,
      verify: { ...rules.verify, enabled: $('src-verify').checked, crossCheck: $('v-cc').checked, crossCheckFirst: $('v-ccf').checked,
                journalPages: $('v-jp').checked, apiKey: $('v-key').value.trim(), email: $('v-email').value.trim() }
    };
    if (s.delayMaxSec < s.delayMinSec) s.delayMaxSec = s.delayMinSec;
    Object.assign(rules, s);
    await set({ settings: s });
    fillSettings();
    if (s.delayMinSec < 10) banner('Delays under 10 s make Google Scholar CAPTCHAs much more likely.', 'warn');
    renderStatus();
  }
  // Optional sources need extra host access — asked only when you switch them on.
  $('src-verify').addEventListener('change', async () => {
    const origins = ['https://eutils.ncbi.nlm.nih.gov/*'].concat($('v-jp').checked ? ['https://*/*', 'http://*/*'] : []);
    let ok = false;
    try { ok = await chrome.permissions.request({ origins }); } catch (e) { ok = false; }
    if (!ok) { $('src-scholar').checked = true; banner('Verification needs permission to read PubMed / journal pages. It stays off (Google Scholar only).', 'warn'); }
    saveSettings();
  });
  ['mode-pan', 'mode-cancer', 'src-scholar', 'v-cc', 'v-ccf', 'v-jp', 'v-key', 'v-email', 's-dmin', 's-dmax', 's-topn', 's-pre', 's-name', 's-alias', 's-simple']
    .forEach(id => $(id).addEventListener('change', saveSettings));
  $('hgnc-file').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    $('hgnc-st').textContent = 'Reading…';
    try {
      const p = parseHGNC(await f.text());
      hgnc = { meta: { file: f.name, at: new Date().toISOString().slice(0, 10), count: p.count }, map: p.map, prev: p.prev };
      hgncSetCache = null;
      await set({ hgnc });
      renderHgnc();
    } catch (err) { $('hgnc-st').textContent = 'Could not read the file: ' + err.message; }
  });
  function renderHgnc() {
    $('hgnc-st').textContent = hgnc ? `Loaded ${hgnc.meta.count.toLocaleString()} approved genes (${hgnc.meta.file}, ${hgnc.meta.at}).` : 'Not loaded — only gene symbols are searched.';
  }
  $('b-reclass').onclick = async () => {
    if (running) { banner('Pause first, then re-classify.', 'err'); return; }
    await loadIdx();
    const keys = [];
    CODES.forEach(c => Object.keys(idx[c]).forEach(g => keys.push(g + '|' + c)));
    const eng = makeEngine();
    let n = 0, changed = 0;
    for (let i = 0; i < keys.length; i += 200) {
      const d = await get(keys.slice(i, i + 200).map(k => 'res:' + k));
      for (const r of Object.values(d)) {
        if (!r || !r.cands) continue;                     // results from version 3 have no raw inputs
        const nr = await eng.reclassify(r);
        if (nr.cls !== r.cls || nr.confidence !== r.confidence) changed++;
        await set({ ['res:' + r.gene + '|' + r.cancer]: nr });
        await updateIdx(nr);
        n++;
      }
      $('st-msg').textContent = `Re-classified ${n} / ${keys.length}…`;
    }
    $('st-msg').textContent = `Re-classified ${n} combinations from cache (0 new requests). ${changed} label(s) changed.`;
    renderMatrix();
  };

  // ---------------- legend + filter chips ----------------
  $('legend').innerHTML = [
    ['R', 'A paper studied this gene in this cancer'], ['M', 'Gene only listed (lists, panels, tables)'],
    ['N', 'Searches done — nothing on gene + cancer'], ['U', 'Not enough evidence, or a search failed']
  ].map(([l, t]) => `<div>${UI.badge(l, '', false)}<span>${t}</span></div>`).join('') +
    `<div><span class="gx-conf" data-c="H" style="color:var(--gx-text-2)"><i></i><i></i><i></i></span><span>Confidence: High / Medium / Low</span></div>`;

  let fStatus = '';
  const CHIP_DEF = [['', 'All', null], ['R', 'Found', 'found'], ['M', 'Mention', 'mention'], ['N', 'None', 'none'], ['U', 'Unclear', 'unclear'], ['Q', 'Queued', 'queued']];
  function renderChips(counts) {
    $('f-chips').innerHTML = CHIP_DEF.map(([v, t, ic]) =>
      `<button class="fchip${v && v !== 'Q' ? ' gx-st-' + v : ''}" role="radio" aria-checked="${fStatus === v}" data-v="${v}">${ic ? I(ic, 13) : ''}${t}<span class="n">${v ? (counts[v] || 0).toLocaleString() : (counts.all || 0).toLocaleString()}</span></button>`).join('');
  }
  $('f-chips').addEventListener('click', e => { const b = e.target.closest('.fchip'); if (!b) return; fStatus = b.dataset.v; renderMatrix(false); });
  $('f-conf').addEventListener('change', () => renderMatrix(false));
  $('f-extra').addEventListener('change', () => renderMatrix(false));
  $('f-gene').addEventListener('input', () => { clearTimeout(window.__fg); window.__fg = setTimeout(() => renderMatrix(false), 120); });

  // ---------------- matrix (virtualised rows; no glass per cell) ----------------
  const ROW_H = 33, HEAD_H = 33, OVERSCAN = 12;
  let M = { genes: [], cols: [], cells: new Map(), queued: new Set() };
  let active = { r: 0, c: 0 };

  async function loadIdx() {
    const d = await get(CODES.map(c => 'idx:' + c));
    idx = {};
    CODES.forEach(c => { idx[c] = d['idx:' + c] || {}; });
  }
  const parsed = new Map();                 // idx value -> parsed (only ~25 distinct values)
  const Q_CELL = { letter: 'Q', conf: '', over: false };
  function cellOf(g, c) {
    const v = idx[c] && idx[c][g];
    if (v) { let p = parsed.get(v); if (!p) { p = UI.parseIdx(v); parsed.set(v, p); } return p; }
    if (M.queued.has(g + '|' + c)) return Q_CELL;
    return null;
  }
  function matches(s) {
    if (!s) return false;
    if (fStatus && s.letter !== fStatus) return false;
    const fc = $('f-conf').value, fx = $('f-extra').value;
    if (fc && s.conf !== fc) return false;
    if (fx === 'review' && !(s.letter === 'U' || s.conf === 'L')) return false;
    if (fx === 'over' && !s.over) return false;
    return true;
  }
  // reload=false for pure filter changes: no storage read, just recompute + repaint
  async function renderMatrix(reload = true) {
    if (reload || !Object.keys(idx).length) { await loadIdx(); batch = (await get('batch')).batch || null; }
    M.queued = new Set(job.combos.slice(job.pos));
    // only the current batch, in source-list order, for the one cancer column it was checked in
    const genes = batch ? batch.genes.map(x => x.g) : [];
    const cols = batch ? [batch.code] : [];
    const counts = { all: 0 };
    const q = $('f-gene').value.trim().toUpperCase();
    const filtering = fStatus || $('f-conf').value || $('f-extra').value;
    const list = [];
    genes.forEach(g => {
      let any = false;
      cols.forEach(c => {
        const s = cellOf(g, c);
        if (!s) return;
        counts.all++; counts[s.letter] = (counts[s.letter] || 0) + 1;
        if (matches(s)) any = true;
      });
      if (q && !g.toUpperCase().includes(q)) return;
      if (filtering && !any) return;
      list.push(g);
    });
    M.genes = list; M.cols = cols; M.filtering = filtering;
    renderChips(counts);
    $('mx-sub').textContent = genes.length ? `${list.length.toLocaleString()} of ${genes.length.toLocaleString()} genes` : '';
    $('mx-title').textContent = batch ? `Results — ${batch.cancer}${batch.code === 'PAN' ? ' (pan-cancer search)' : ''}` : 'Results';
    loaded = true;
    paint(true);
  }
  function paint(rebuildHead) {
    const box = $('mx');
    if (!loaded) { box.innerHTML = Array.from({ length: 8 }, () => '<div class="skel"></div>').join(''); return; }
    if (!M.genes.length) {
      const none = !M.cols.length;
      box.innerHTML = `<div class="mx-empty"><div><div class="ic">${I(none ? 'grid' : 'search', 22)}</div>` +
        (none ? '<b>No genes in Research</b>Select genes on the GEPIA page and press “Check on Scholar”. Earlier results are kept in Projects → Saved results.' : '<b>Nothing matches these filters</b>Clear the search or choose “All”.') + '</div></div>';
      return;
    }
    const top = box.scrollTop, h = box.clientHeight || 600;
    const first = Math.max(0, Math.floor((top - HEAD_H) / ROW_H) - OVERSCAN);
    const last = Math.min(M.genes.length, Math.ceil((top + h) / ROW_H) + OVERSCAN);
    let html = `<div class="mx-head" role="row"><div class="mx-g" role="columnheader">Gene</div>${M.cols.map((c, i) => `<div class="mx-h" role="columnheader" data-ci="${i}" title="${UI.esc(batch ? (CANCERS[batch.cancer] || CANCERS[c]).name : CANCERS[c].name)}${c === 'PAN' ? ' — pan-cancer search' : ''}">${batch ? batch.cancer : c}</div>`).join('')}</div>`;
    html += `<div style="height:${first * ROW_H}px"></div>`;
    for (let r = first; r < last; r++) {
      const g = M.genes[r];
      html += `<div class="mx-row" role="row" data-r="${r}"><div class="mx-g" role="rowheader" title="${UI.esc(g)}">${UI.esc(g)}</div>`;
      M.cols.forEach((c, ci) => {
        const s = cellOf(g, c);
        if (!s) { html += '<div class="mx-c" role="gridcell"></div>'; return; }
        const dim = M.filtering && !matches(s) ? ' dim' : '';
        const act = active.r === r && active.c === ci ? ' act' : '';
        const tab = active.r === r && active.c === ci ? '0' : '-1';
        if (s.letter === 'Q') { html += `<div class="mx-c q${dim}" role="gridcell" data-r="${r}" data-ci="${ci}" tabindex="${tab}" title="Queued" aria-label="${g} ${c}: queued"><i class="ic"></i></div>`; return; }
        const label = UI.LABEL[UI.FROM_LETTER[s.letter]];
        html += `<div class="mx-c gx-st-${s.letter}${dim}${act}" role="gridcell" data-k="${UI.esc(g + '|' + c)}" data-r="${r}" data-ci="${ci}" tabindex="${tab}" aria-label="${UI.esc(g)} in ${c}: ${label}${s.conf ? ', confidence ' + s.conf : ''}${s.over ? ', overridden' : ''}">` +
          `<i class="ic"></i>${s.conf ? `<span class="gx-conf" data-c="${s.conf}"><i></i><i></i><i></i></span>` : ''}${s.over ? '<span class="ov">✎</span>' : ''}</div>`;
      });
      html += '</div>';
    }
    html += `<div style="height:${(M.genes.length - last) * ROW_H}px"></div>`;
    box.innerHTML = html;
  }
  let raf = 0;
  $('mx').addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => paint(false)); }, { passive: true });
  window.addEventListener('resize', () => paint(false));

  // row/column highlight
  const colStyle = document.createElement('style');
  document.head.appendChild(colStyle);
  $('mx').addEventListener('mouseover', e => {
    const cell = e.target.closest('.mx-c[data-ci]');
    colStyle.textContent = cell ? `.mx-h[data-ci="${cell.dataset.ci}"]{color:var(--gx-accent)}` : '';
  });
  $('mx').addEventListener('mouseleave', () => { colStyle.textContent = ''; });

  // popup + drawer + keyboard
  const hover = UI.attachHover($('mx'), '.mx-c[data-k]', async el => { const r = await getRes(el.dataset.k); return r ? UI.resultHTML(r, { max: 5 }) : ''; });
  $('mx').addEventListener('click', e => { const td = e.target.closest('.mx-c[data-k]'); if (td) { setActive(+td.dataset.r, +td.dataset.ci, false); hover.pin(td); } });
  $('mx').addEventListener('dblclick', e => { const td = e.target.closest('.mx-c[data-k]'); if (td) openDrawer(td.dataset.k); });
  function setActive(r, c, focus) {
    active = { r: Math.max(0, Math.min(M.genes.length - 1, r)), c: Math.max(0, Math.min(M.cols.length - 1, c)) };
    const box = $('mx');
    const y = HEAD_H + active.r * ROW_H;
    if (y < box.scrollTop + HEAD_H) box.scrollTop = y - HEAD_H;
    else if (y + ROW_H > box.scrollTop + box.clientHeight) box.scrollTop = y + ROW_H - box.clientHeight;
    paint(false);
    if (focus) { const el = box.querySelector(`.mx-c[data-r="${active.r}"][data-ci="${active.c}"]`); if (el) el.focus({ preventScroll: true }); }
  }
  $('mx').addEventListener('keydown', e => {
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageDown: [15, 0], PageUp: [-15, 0] }[e.key];
    if (mv) { e.preventDefault(); hover.hide(); setActive(active.r + mv[0], active.c + mv[1], true); return; }
    const el = $('mx').querySelector(`.mx-c[data-r="${active.r}"][data-ci="${active.c}"]`);
    if (!el || !el.dataset.k) return;
    if (e.key === 'Enter') { e.preventDefault(); openDrawer(el.dataset.k); }
    if (e.key === ' ') { e.preventDefault(); hover.pin(el); }
  });
  $('mx').addEventListener('focus', e => { if (e.target === $('mx') && M.genes.length) setActive(active.r, active.c, true); });

  // ---------------- detail drawer + override ----------------
  let drawerKey = null;
  async function openDrawer(k) {
    const r = await getRes(k);
    if (!r) return;
    drawerKey = k;
    hover.hide();
    $('d-body').innerHTML = UI.resultHTML(r, { max: 50, full: true });
    $('d-cls').value = r.override ? r.override.cls : '';
    $('d-note').value = r.override ? r.override.note || '' : '';
    $('drawer').hidden = false;
    $('d-close').focus();
  }
  $('d-close').onclick = () => { $('drawer').hidden = true; };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('review').hidden) $('review').hidden = true; else $('drawer').hidden = true; } });
  async function decide(k, cls, note) {
    const r = await getRes(k);
    if (!r) return null;
    if (cls) r.override = { cls, note: note || '', at: new Date().toISOString() }; else delete r.override;
    await set({ ['res:' + k]: r });
    await updateIdx(r);
    return r;
  }
  $('d-save').onclick = async () => { const r = await decide(drawerKey, $('d-cls').value, $('d-note').value.trim()); if (r) $('d-body').innerHTML = UI.resultHTML(r, { max: 50, full: true }); renderMatrix(); };
  $('d-approve').onclick = async () => { const r0 = await getRes(drawerKey); if (!r0) return; const r = await decide(drawerKey, r0.cls, 'approved after review'); $('d-cls').value = r.cls; $('d-body').innerHTML = UI.resultHTML(r, { max: 50, full: true }); renderMatrix(); };

  // ---------------- review mode ----------------
  let rTab = 'needs', rRows = [];
  $('b-review').onclick = () => { $('review').hidden = false; loadReview(); };
  $('r-close').onclick = () => { $('review').hidden = true; };
  document.querySelectorAll('.tab').forEach(t => t.onclick = () => { rTab = t.dataset.t; document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t)); loadReview(); });
  $('r-resample').onclick = () => loadReview();
  async function loadReview() {
    await loadIdx();
    const all = [];
    CODES.forEach(c => Object.entries(idx[c]).forEach(([g, v]) => all.push({ k: g + '|' + c, ...UI.parseIdx(v) })));
    let pick;
    if (rTab === 'needs') {
      pick = all.filter(x => !x.over && (x.letter === 'U' || x.conf === 'L')).slice(0, 300);
      $('r-hint').textContent = `${pick.length} combination(s) labelled Unclear or Low confidence and not yet decided by you.`;
    } else {
      pick = [];
      ['R', 'M', 'N', 'U'].forEach(l => {
        const pool = all.filter(x => x.letter === l);
        for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
        pick.push(...pool.slice(0, 30));
      });
      $('r-hint').textContent = 'Random sample of up to 30 per label. Approve if the label is right, or change it.';
    }
    $('r-resample').hidden = rTab !== 'spot';
    const d = pick.length ? await get(pick.map(x => 'res:' + x.k)) : {};
    rRows = pick.map(x => d['res:' + x.k]).filter(Boolean);
    renderReview();
  }
  function renderReview() {
    if (!rRows.length) { $('r-table').innerHTML = '<tr><td style="padding:24px;color:var(--gx-text-3)">Nothing here yet.</td></tr>'; return; }
    $('r-table').innerHTML = '<thead><tr><th>Gene</th><th>Cancer</th><th>Label</th><th>Top paper</th><th>Reason</th><th></th></tr></thead><tbody>' + rRows.map(r => {
      const p = (r.papers || []).find(x => !x.excluded && (x.label === 'DIRECT' || x.label === 'SUPPORTING')) || (r.papers || [])[0];
      const s = UI.parseIdx(UI.idxValue(r));
      const url = p && (p.scholarUrl || p.url);
      return `<tr data-k="${UI.esc(r.gene + '|' + r.cancer)}"><td class="g">${UI.esc(r.gene)}</td><td>${r.cancer}</td><td>${UI.badge(s.letter, s.conf, s.over)}</td>` +
        `<td>${p ? (url ? `<a href="${UI.esc(url)}" target="_blank" rel="noopener">${UI.esc(p.title.slice(0, 110))}</a>` : UI.esc(p.title.slice(0, 110))) + ` <span class="why">${UI.esc(p.year || '')} · ${UI.esc(p.label)}</span>` : '<span class="why">—</span>'}</td>` +
        `<td class="why">${UI.esc((r.reason || '').slice(0, 140))}</td>` +
        `<td class="acts"><button class="btn" data-a="ok">Approve</button><select data-a="set" aria-label="Change label"><option value="">Change…</option><option value="RESEARCH_FOUND">Research found</option><option value="MENTION_ONLY">Mention only</option><option value="NO_RELEVANT">No research</option><option value="UNCLEAR">Unclear</option></select><button class="btn" data-a="open">Open</button></td></tr>`;
    }).join('') + '</tbody>';
  }
  $('r-table').addEventListener('click', async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const k = b.closest('tr').dataset.k;
    if (b.dataset.a === 'open') { $('review').hidden = true; openDrawer(k); return; }
    const r = await getRes(k);
    await decide(k, r.cls, 'approved in review');
    b.closest('tr').style.opacity = .45; b.textContent = 'Approved'; b.disabled = true;
    renderMatrix();
  });
  $('r-table').addEventListener('change', async e => {
    const s = e.target.closest('select[data-a]'); if (!s || !s.value) return;
    const tr = s.closest('tr');
    await decide(tr.dataset.k, s.value, 'changed in review');
    tr.style.opacity = .45;
    renderMatrix();
  });
  $('r-csv').onclick = () => csvDownload(rRows, `review_${rTab}_${new Date().toISOString().slice(0, 10)}.csv`);

  // ---------------- CSV export ----------------
  function csvRows(list) {
    const head = ['Gene', 'Cancer', 'Cancer name', 'Label', 'Confidence', 'Automatic label', 'Overridden', 'Override note', 'Rule', 'Reason',
      'Direct', 'Supporting', 'Mention', 'Undetermined', 'Not relevant', 'Retracted', 'Papers examined', 'Mode', 'Searches (query → results)',
      'Direct/supporting papers (title | year | PMID | DOI | signals | link)', 'Mention-only papers (title | year | why | link)', 'Checked at'];
    const rows = [head];
    list.forEach(r => {
      const c = r.counts || {};
      const ps = r.papers || [];
      const fmt = p => [p.title, p.year, p.pmid, p.doi, (p.signals || []).join('; '), p.scholarUrl || p.url].filter(Boolean).join(' | ');
      rows.push([r.gene, r.cancer, (CANCERS[r.cancer] || {}).name || '', UI.effective(r), r.confidence || '', r.cls, r.override ? 'yes' : '', r.override ? r.override.note || '' : '',
        r.rule, r.reason, c.direct ?? '', c.supporting ?? '', c.mention ?? '', c.undetermined ?? '', c.notRelevant ?? '', c.retracted ?? '', c.examined ?? '',
        r.mode || '', (r.queries || []).map(q => `${q.kind === 'pubmed' ? 'PubMed' : 'Scholar'}: ${q.q} → ${q.status === 'ok' ? q.count : q.status}`).join(' || '),
        ps.filter(p => !p.excluded && (p.label === 'DIRECT' || p.label === 'SUPPORTING')).slice(0, 5).map(fmt).join(' || '),
        ps.filter(p => !p.excluded && p.label === 'MENTION').slice(0, 5).map(p => [p.title, p.year, p.why, p.scholarUrl || p.url].filter(Boolean).join(' | ')).join(' || '),
        r.checkedAt || '']);
    });
    return rows;
  }
  function csvDownload(list, name) {
    const cell = (v, i) => { const s = String(v == null ? '' : v); if (i === 0 && /^(MARCH|SEPT|DEC)\d/i.test(s)) return `"=""${s}"""`; return `"${s.replace(/"/g, '""')}"`; };
    const csv = '﻿' + csvRows(list).map(r => r.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // the ONE export here: genes of this batch WITHOUT research (Mention only, No relevant research, Unclear). Research found is never written.
  $('b-csv').onclick = async () => {
    const b = (await get('batch')).batch;
    if (!b || !b.genes.length) { banner('Research is empty — nothing to export.', 'err'); return; }
    const d = await get(b.genes.map(x => 'res:' + x.g + '|' + b.code));
    const items = [], notChecked = [];
    b.genes.forEach(x => { const r = d['res:' + x.g + '|' + b.code]; if (!r || r.stale) notChecked.push(x.g); else if (GPC_BATCH.inScope(r, 'without')) items.push({ s: x.s, res: r }); });
    if (!items.length) { banner(`No gene without research in this batch${notChecked.length ? ` (${notChecked.length} not checked yet)` : ''}.`, 'err'); return; }
    const rows = GPC_BATCH.excelRows(items);
    const bytes = GPC_XLSX.buildXlsx([{ name: 'Without research', rows, widths: GPC_BATCH.W }]);
    const back = GPC_XLSX.readXlsxRows(bytes)['Without research'];
    if (!back || back.length !== rows.length) { banner('Excel check failed — nothing was saved.', 'err'); return; }
    const d0 = new Date(), day = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `${b.cancer}${b.code !== b.cancer ? '_' + b.code : ''}_without_research_${day}.xlsx`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    banner(`Excel saved: ${items.length} genes without research${notChecked.length ? `; ${notChecked.length} not checked yet were left out (${notChecked.slice(0, 5).join(', ')}${notChecked.length > 5 ? '…' : ''})` : ''}.`);
  };

  // ---------------- live updates ----------------
  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local') return;
    if (ch.job && !running) { job = ch.job.newValue || job; renderStatus(); }
    if (ch.inbox && (ch.inbox.newValue || []).length && !running) {
      const j = await loadJob();
      if (j.state !== 'blocked') start(); else { await addKeys(await takeInbox()); renderMatrix(); }
    }
    if (ch.batch) { batch = ch.batch.newValue || null; renderMatrix(false); }
    if (Object.keys(ch).some(k => k.startsWith('idx:'))) { clearTimeout(window.__rg); window.__rg = setTimeout(renderMatrix, 500); }
  });

  // ---------------- init ----------------
  paint(true);   // skeleton
  (async () => {
    const d = await get(['settings', 'hgnc', 'job']);
    const s = d.settings || {};
    Object.assign(rules, s, { verify: { ...R0.verify, ...(s.verify || {}) } });
    hgnc = d.hgnc || null;
    job = d.job || job;
    if (job.state === 'running') { job.state = 'paused'; job.msg = 'The browser or tab was closed while running. Press Resume.'; await set({ job }); }
    fillSettings(); renderHgnc(); renderStatus(); await renderMatrix();
    if (job.state === 'blocked') banner('Paused: the last run stopped at a Google Scholar CAPTCHA. Please solve it in a Scholar tab, then press Resume.', 'warn');
    const inbox = (await get('inbox')).inbox || [];
    if (inbox.length && job.state !== 'blocked') start();
  })();
})();
