// GEPIA2 General page (Quick Search) driver — runs inside the GEPIA2 page (content script).
// Types the gene into GEPIA2's own Quick Search box, presses GoPIA!, waits until the page has finished loading
// THAT gene (never the previous gene's frames), then reads the page's own data. No other requests are made.
(function (root) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const para = label => {
    const p = [...document.querySelectorAll('p')].find(x => x.textContent.trim().startsWith(label + ':'));
    return p ? p.textContent.trim().slice(label.length + 1).trim() : null;
  };
  const frameDoc = id => { const f = document.getElementById(id); try { return f && f.contentDocument && f.contentWindow ? { f, d: f.contentDocument, url: f.contentWindow.location.href } : null; } catch (e) { return null; } };
  const isGeneral = () => /^#general/.test(location.hash) && !!document.getElementById('genesearch') && !!document.getElementById('gopic');

  // snapshot of what is on the page now (to know when it has really changed)
  function snapshot() { return { id: para('Ensembl ID') || '', desc: para('Description') || '' }; }
  // gene whose plots are loaded right now (from the bar-plot frame's own script)
  function shownGene() { const b = frameDoc('general_load_barplot'); const m = b && b.d.documentElement && b.d.documentElement.innerHTML.match(/var gene\s*=\s*'([^']*)'/); return m ? m[1] : ''; }

  // Wait for gene `g` after a search was started. prev = snapshot() taken BEFORE the search, prevGene = gene shown before.
  async function waitFor(g, prev, prevGene, timeoutMs) {
    const G = g.toUpperCase(), t0 = Date.now();
    let notFoundSince = 0;
    while (Date.now() - t0 < timeoutMs) {
      await sleep(400);
      const id = para('Ensembl ID') || '', desc = para('Description') || '';
      // unknown symbol: GEPIA2 shows "-" and no Ensembl ID, and never loads new plots
      if (!id && desc === '-') { if (!notFoundSince) notFoundSince = Date.now(); if (Date.now() - notFoundSince > 3000) return { status: 'notfound' }; continue; }
      notFoundSince = 0;
      if (!id) continue;
      if (id === prev.id && G !== String(prevGene || '').toUpperCase()) continue;            // still the previous gene's info
      const bar = frameDoc('general_load_barplot'), prof = frameDoc('general_load_profile_log');
      if (!bar || !prof) continue;
      if (!new RegExp('[?&]gene=' + G.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(&|$)', 'i').test(bar.url) || bar.d.readyState !== 'complete') continue;
      const html = bar.d.documentElement ? bar.d.documentElement.innerHTML : '';
      const m = html.match(/var gene\s*=\s*'([^']*)'/);
      if (!m || m[1].toUpperCase() !== G || !/var t\s*=/.test(html)) continue;
      if (!prof.url.includes(id) || prof.d.readyState !== 'complete') continue;
      const texts = [...prof.d.querySelectorAll('text')];
      if (texts.length < 30) continue;
      return { status: 'ok', raw: {
        info: { ensembl: id, description: desc, alias: para('Alias'), summary: para('Summary') },
        barText: html.slice(Math.max(0, html.indexOf('var gene')), html.indexOf('var types') > 0 ? html.indexOf(';', html.indexOf('var types')) + 1 : html.length),
        profileTexts: texts.map(t => ({ text: t.textContent.trim(), fill: t.getAttribute('fill'), x: t.getAttribute('x'), size: t.getAttribute('font-size') }))
      } };
    }
    return { status: 'timeout' };
  }
  // run one Quick Search for gene g and read it
  async function search(g, timeoutMs) {
    if (!isGeneral()) return { status: 'error', error: 'Not on the GEPIA2 General (Quick Search) page' };
    const box = document.getElementById('genesearch'), go = document.getElementById('gopic');
    const prevGene = shownGene(), prev = snapshot();
    box.value = g;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    go.click();
    return waitFor(g, prev, prevGene, timeoutMs || 45000);
  }
  root.GPC_QSDRIVER = { search, waitFor, snapshot, shownGene, isGeneral };
})(typeof globalThis !== 'undefined' ? globalThis : this);
