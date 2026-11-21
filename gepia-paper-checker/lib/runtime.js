// Extension-page runtime for the Projects page: Scholar via a background tab (scholar.js / sorry.js report back),
// plain HTTP for NCBI, cache in chrome.storage (same keys as the Research dashboard, so caches are shared),
// and a shared "lock" so only one page drives Scholar at a time. Same behaviour as dashboard.js.
(function (root) {
  const S = chrome.storage.local;
  const get = k => new Promise(r => S.get(k, r));
  const set = o => new Promise(r => S.set(o, r));
  const del = k => new Promise(r => S.remove(k, r));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const closeTab = id => { if (id) chrome.tabs.remove(id).catch(() => {}); };

  function createRuntime(opts) {
    const rules = opts.rules;
    let lastBlockedTab = null;
    const scholarUrl = q => 'https://scholar.google.com/scholar?hl=en&as_sdt=0%2C5&q=' + encodeURIComponent(q) + (rules.topN > 10 ? '&num=' + Math.min(20, rules.topN) : '') + '&gpc=1';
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
    async function http(url, o = {}) {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), o.timeoutMs || 30000);
      try { const r = await fetch(url, { method: o.method || 'GET', body: o.body, headers: o.headers, credentials: 'omit', redirect: 'follow', signal: ctrl.signal }); return { status: r.status, text: await r.text() }; }
      catch (e) { return { status: 0, text: String(e.message || e) }; }
      finally { clearTimeout(t); }
    }
    const ck = k => k.startsWith('sq:') || /^(pm|ncs|gl|jp|rb):/.test(k) ? k : 'sq:' + k;
    function engine() {
      const deps = {
        rules, geneInfo: opts.geneInfo || (async () => null), hgncSet: opts.hgncSet || (() => null),
        cacheGet: async k => (await get(ck(k)))[ck(k)] ?? null, cacheSet: async (k, v) => { await set({ [ck(k)]: v }); },
        scholar, sleep, now: () => Date.now(), random: Math.random, shouldStop: opts.shouldStop, log: m => console.log('[projects]', m)
      };
      if (rules.verify.enabled) {
        const base = { rules, http, sleep, now: () => Date.now(), random: Math.random, cacheGet: deps.cacheGet, cacheSet: deps.cacheSet };
        deps.ncbi = GPC_NCBI.createNcbi(base);
        if (rules.verify.journalPages) deps.journal = GPC_JOURNAL.createJournal(base);
      }
      return GPC_ENGINE.createEngine(deps);
    }
    // single-runner lock shared with the Research dashboard
    const MY = Math.random().toString(36).slice(2);
    let beat = null;
    async function acquire() {
      const lock = (await get('lock')).lock;
      if (lock && lock.id !== MY && Date.now() - lock.at < 45000) return false;
      await set({ lock: { id: MY, at: Date.now() } });
      beat = setInterval(() => set({ lock: { id: MY, at: Date.now() } }), 15000);
      return true;
    }
    async function release() { clearInterval(beat); const l = (await get('lock')).lock; if (l && l.id === MY) await del('lock'); }
    return { engine, http, acquire, release, focusBlocked: () => { if (lastBlockedTab) chrome.runtime.sendMessage({ type: 'focusTab', tabId: lastBlockedTab }); } };
  }
  root.GPC_RUNTIME = { createRuntime, get, set, del };
})(typeof globalThis !== 'undefined' ? globalThis : this);
