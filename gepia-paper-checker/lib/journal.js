// ============================================================================
//  OPTIONAL verification source: public journal landing pages (only when rules.verify.enabled).
//  Reads standard meta tags (citation_abstract, citation_keywords, citation_doi …) and nothing else.
//  Respects robots.txt and paywalls: a 401/402/403/429 or a login/CAPTCHA page is recorded as "restricted"
//  and skipped — never bypassed.
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const N = isNode ? require('./ncbi.js') : root.GPC_NCBI;

  function metaAll(html, names) {
    const out = [];
    const re = /<meta\s+[^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[0];
      const name = (tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i) || [])[1];
      if (!name || !names.includes(name.toLowerCase())) continue;
      const content = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
      if (content) out.push(N.strip(content));
    }
    return out;
  }

  function parseMeta(html) {
    const h = String(html || '').slice(0, 600000);
    const first = names => metaAll(h, names)[0] || '';
    const kw = metaAll(h, ['citation_keywords', 'keywords', 'dc.subject'])
      .flatMap(s => s.split(/\s*[;,]\s*/)).map(s => s.trim()).filter(s => s && s.length < 80);
    const abstract = first(['citation_abstract', 'dc.description', 'description', 'og:description']);
    return {
      title: first(['citation_title', 'dc.title', 'og:title']),
      abstract: abstract.length > 120 ? abstract.slice(0, 4000) : '',   // short descriptions are not abstracts
      keywords: [...new Set(kw)].slice(0, 30),
      doi: (first(['citation_doi', 'dc.identifier']).match(/10\.\d{4,9}\/\S+/) || [''])[0].toLowerCase(),
      pmid: first(['citation_pmid']),
      journal: first(['citation_journal_title']),
      year: (first(['citation_publication_date', 'citation_date', 'dc.date']).match(/(19|20)\d{2}/) || [''])[0]
    };
  }

  // minimal robots.txt check for "User-agent: *"
  function robotsAllows(txt, path) {
    if (!txt) return true;
    let applies = false, rules = [];
    String(txt).split(/\r?\n/).forEach(line => {
      const l = line.replace(/#.*$/, '').trim();
      const m = l.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!m) return;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'user-agent') applies = v === '*';
      else if (applies && (k === 'disallow' || k === 'allow') && v) rules.push({ allow: k === 'allow', p: v });
    });
    let best = null;
    rules.forEach(r => {
      const re = new RegExp('^' + r.p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
      if (re.test(path) && (!best || r.p.length > best.p.length)) best = r;
    });
    return !best || best.allow;
  }

  const looksBlocked = html => /captcha|are you a robot|access denied|cf-chl|unusual traffic|just a moment/i.test(String(html).slice(0, 5000));

  function createJournal(deps) {
    const v = deps.rules.verify;
    const lastByHost = {};
    async function hostWait(host) {
      const gap = (v.journalDelayMinSec + deps.random() * (v.journalDelayMaxSec - v.journalDelayMinSec)) * 1000;
      const wait = (lastByHost[host] || 0) + gap - deps.now();
      if (wait > 0) await deps.sleep(wait);
      lastByHost[host] = deps.now();
    }
    async function robots(origin, host) {
      const key = 'rb:' + host;
      const c = await deps.cacheGet(key);
      if (c) return c.txt;
      let txt = '';
      try { await hostWait(host); const r = await deps.http(origin + '/robots.txt', {}); if (r.status === 200) txt = String(r.text).slice(0, 100000); } catch (e) {}
      await deps.cacheSet(key, { txt });
      return txt;
    }
    async function meta(url) {
      const key = 'jp:' + url;
      const c = await deps.cacheGet(key);
      if (c) return { ...c, cached: true };
      let u;
      try { u = new URL(url); } catch (e) { return { status: 'error', error: 'bad url' }; }
      if (!/^https?:$/.test(u.protocol) || /scholar\.google\./.test(u.hostname)) return { status: 'skipped', error: 'not a journal page' };
      if (/\.pdf($|\?)/i.test(u.pathname)) return { status: 'skipped', error: 'PDF link (not parsed)' };
      if (v.respectRobots && !robotsAllows(await robots(u.origin, u.host), u.pathname + u.search)) {
        const out = { status: 'robots', error: 'disallowed by robots.txt' };
        await deps.cacheSet(key, out);
        return out;
      }
      await hostWait(u.host);
      let r;
      try { r = await deps.http(url, { timeoutMs: v.journalTimeoutSec * 1000 }); } catch (e) { return { status: 'error', error: String(e.message || e) }; }
      let out;
      if ([401, 402, 403, 429].includes(r.status) || (r.status === 200 && looksBlocked(r.text) && !/citation_title/i.test(r.text))) {
        out = { status: 'restricted', error: 'access restricted (HTTP ' + r.status + ') — skipped, not bypassed' };
      } else if (r.status !== 200) {
        out = { status: 'error', error: 'HTTP ' + r.status };
        if (r.status >= 500 || r.status === 0) return out;     // transient: do not cache
      } else {
        out = { status: 'ok', ...parseMeta(r.text) };
      }
      await deps.cacheSet(key, out);
      return out;
    }
    return { meta };
  }

  const API = { parseMeta, robotsAllows, createJournal };
  if (isNode) module.exports = API;
  else root.GPC_JOURNAL = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
