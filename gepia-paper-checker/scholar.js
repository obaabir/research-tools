// Runs on Google Scholar result pages (opened by the checker, or by you).
// Reads ONLY what Scholar shows: result count + for each result title, snippet, year, link.
// Saves it under "sq:<query>" for the engine. Tabs opened by the checker (gpc=1) close themselves.
// It never touches CAPTCHAs: if one appears it records a block, brings the tab to you and stops.
(() => {
  const params = new URLSearchParams(location.search);
  const q = params.get('q');
  if (!q) return;
  const key = q.trim().replace(/\s+/g, ' ');
  const auto = params.get('gpc') === '1';

  const isCaptcha = () =>
    !!document.querySelector('#gs_captcha_ccl, #gs_captcha_f, #recaptcha, iframe[src*="recaptcha"]') ||
    /unusual traffic|not a robot/i.test(document.body ? document.body.innerText.slice(0, 2000) : '');

  function readCount() {
    const txt = document.body ? document.body.innerText : '';
    if (/did not match any articles/i.test(txt)) return 0;
    // Scholar silently searched a "corrected" spelling -> the real query had no results
    if (/Showing results for/i.test(txt) && /Search instead for/i.test(txt)) return 0;
    const ab = document.querySelector('#gs_ab_md');
    if (ab) {
      const m = ab.textContent.replace(/[,  ]/g, '').match(/(\d+)\s*results?/i);
      if (m) return parseInt(m[1], 10);
    }
    const n = document.querySelectorAll('#gs_res_ccl_mid .gs_r.gs_or').length;
    return n || null;
  }

  const clean = el => {
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll('.gs_ctc, .gs_ctu, .gs_ct1, .gs_ct2').forEach(x => x.remove()); // [PDF] [HTML] [CITATION] tags
    return c.textContent.replace(/\s+/g, ' ').trim();
  };
  function readResults() {
    return [...document.querySelectorAll('#gs_res_ccl_mid .gs_r.gs_or')].slice(0, 20).map(r => {
      const a = r.querySelector('.gs_rt a');
      const meta = clean(r.querySelector('.gs_a'));
      const years = meta.match(/\b(19|20)\d{2}\b/g);
      const cid = r.getAttribute('data-cid') || '';
      return {
        t: clean(r.querySelector('.gs_rt')).slice(0, 300),
        s: clean(r.querySelector('.gs_rs')).slice(0, 600),
        y: years ? years[years.length - 1] : '',
        url: a ? a.href : (cid ? 'https://scholar.google.com/scholar?cluster=' + cid : ''),
        src: meta.slice(0, 160)
      };
    }).filter(x => x.t);
  }

  let tries = 0, reported = false;
  const send = m => { try { chrome.runtime.sendMessage(m); } catch (e) {} };

  function reportBlock() {
    if (reported) return;
    reported = true;
    if (auto) chrome.storage.local.set({ ['sqblock:' + key]: { at: Date.now(), url: location.href } });
    send({ type: 'focusMe' });   // show the tab; the user solves it manually
  }

  function attempt() {
    if (isCaptcha()) { reportBlock(); setTimeout(attempt, 3000); return; }
    if (document.readyState !== 'complete' && tries < 20) { tries++; setTimeout(attempt, 500); return; }   // never read a half-loaded result list
    const count = readCount();
    if (count === null) {
      if (++tries < 15) setTimeout(attempt, 700);
      else if (auto) chrome.storage.local.set({ ['sqerr:' + key]: { at: Date.now(), error: 'page could not be read' } });
      return;
    }
    const items = count > 0 ? readResults() : [];
    const rec = { status: 'ok', count, items, at: Date.now(), url: location.href.replace(/&gpc=1/, '') };
    chrome.storage.local.set({ ['sq:' + key]: rec }, () => {
      if (auto) send({ type: 'closeMe' });
    });
  }
  attempt();
})();
