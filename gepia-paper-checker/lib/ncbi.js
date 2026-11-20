// ============================================================================
//  OPTIONAL verification source: NCBI E-utilities (official API). Used only when rules.verify.enabled.
//  Pure helpers (URL/term builders, PubMed XML parser) + a small client with rate limiting and permanent cache.
//  http(url, {method, body, headers}) -> Promise<{ status, text }>  is injected (fetch in the browser / node).
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS;
  const BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const decode = s => String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
  const strip = s => decode(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  const all = (re, s) => { const out = []; let m; const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); while ((m = r.exec(s))) out.push(m); return out; };

  // ---------- PubMed XML -> papers ----------
  function parsePubmedXml(xml) {
    return all(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/, xml).map(m => {
      const a = m[1];
      const one = re => { const x = a.match(re); return x ? x[1] : ''; };
      const pmid = strip(one(/<PMID[^>]*>([\s\S]*?)<\/PMID>/));
      const abstractParts = all(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/, a).map(x => {
        const lab = (x[1].match(/Label="([^"]*)"/) || [])[1];
        return (lab ? lab + ': ' : '') + strip(x[2]);
      });
      const mesh = all(/<MeshHeading>([\s\S]*?)<\/MeshHeading>/, a).map(x => {
        const d = x[1].match(/<DescriptorName([^>]*)>([\s\S]*?)<\/DescriptorName>/);
        return d ? { name: strip(d[2]), major: /MajorTopicYN="Y"/.test(d[1]) || /<QualifierName[^>]*MajorTopicYN="Y"/.test(x[1]) } : null;
      }).filter(Boolean);
      const suppl = all(/<SupplMeshName[^>]*>([\s\S]*?)<\/SupplMeshName>/, a).map(x => strip(x[1]));
      const keywords = all(/<Keyword[^>]*>([\s\S]*?)<\/Keyword>/, a).map(x => strip(x[1]));
      const pubTypes = all(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/, a).map(x => strip(x[1]));
      const doi = strip(one(/<ArticleId IdType="doi">([\s\S]*?)<\/ArticleId>/)) || strip(one(/<ELocationID EIdType="doi"[^>]*>([\s\S]*?)<\/ELocationID>/));
      const pmc = strip(one(/<ArticleId IdType="pmc">([\s\S]*?)<\/ArticleId>/));
      const year = strip(one(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/)) || (strip(one(/<MedlineDate>([\s\S]*?)<\/MedlineDate>/)).match(/\d{4}/) || [''])[0];
      const retracted = pubTypes.some(t => /Retracted Publication/i.test(t)) || /RefType="RetractionIn"/.test(a);
      return {
        source: 'pubmed', pmid, doi: doi.toLowerCase(), pmc,
        title: strip(one(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/)),
        abstract: abstractParts.join(' ').slice(0, 4000),
        journal: strip(one(/<Journal>[\s\S]*?<Title>([\s\S]*?)<\/Title>/)),
        year, mesh, suppl, keywords, pubTypes, retracted,
        url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : ''
      };
    });
  }

  // ---------- ids hidden in Scholar result links ----------
  function idsFromUrl(url) {
    const u = String(url || '');
    const doi = (decodeURIComponent(u).match(/\b(10\.\d{4,9}\/[^\s?#&"<>]+)/) || [])[1];
    const pmid = (u.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/) || u.match(/ncbi\.nlm\.nih\.gov\/pubmed\/(\d+)/) || [])[1];
    const pmcid = (u.match(/\b(PMC\d+)\b/i) || [])[1];
    return { doi: doi ? doi.replace(/[.,;)]+$/, '').replace(/\.(?:pdf|full|abstract|html)$/i, '').toLowerCase() : '', pmid: pmid || '', pmcid: pmcid ? pmcid.toUpperCase() : '' };
  }
  const titleKey = t => String(t || '').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function titleSimilar(a, b) {
    const A = new Set(titleKey(a).split(' ').filter(w => w.length > 2)), B = new Set(titleKey(b).split(' ').filter(w => w.length > 2));
    if (!A.size || !B.size) return 0;
    let n = 0; A.forEach(w => { if (B.has(w)) n++; });
    return n / Math.max(A.size, B.size);
  }

  // ---------- search terms ----------
  const q = s => '"' + String(s).replace(/"/g, '') + '"';
  function crossCheckTerm(gene, code, info) {
    const c = CANCERS[code];
    const genePart = [q(gene) + '[tiab]'].concat(info && info.name ? [q(info.name) + '[tiab]'] : []).join(' OR ');
    const cancerPart = c.synonyms.filter(s => s.length > 4).slice(0, 4).map(s => q(s) + '[tiab]').concat((c.mesh || []).map(m => q(m) + '[mh]')).join(' OR ');
    return `(${genePart}) AND (${cancerPart})`;
  }
  // one term that resolves many Scholar results at once
  function resolveTerm(items) {
    const parts = [];
    items.forEach(it => {
      const id = idsFromUrl(it.url);
      if (id.pmid) parts.push(id.pmid + '[uid]');
      else if (id.doi) parts.push(q(id.doi) + '[doi]');
      else if (id.pmcid) parts.push(id.pmcid + '[pmcid]');
      else if (it.t && !/…|\.\.\.$/.test(it.t) && it.t.split(/\s+/).length >= 4) parts.push(q(it.t.replace(/[\[\]]/g, ' ')) + '[ti]');
    });
    return parts.join(' OR ');
  }

  // ---------- client ----------
  function createNcbi(deps) {
    const v = deps.rules.verify;
    const minGap = 1000 / (v.apiKey ? 9 : 3) + 20;
    let last = 0;
    const common = () => `tool=${encodeURIComponent(v.tool || 'gepia_paper_checker')}` +
      (v.email ? `&email=${encodeURIComponent(v.email)}` : '') + (v.apiKey ? `&api_key=${encodeURIComponent(v.apiKey)}` : '');
    async function call(path, params) {
      const body = params + '&' + common();
      for (let attempt = 0; attempt < 4; attempt++) {
        const wait = last + minGap - deps.now();
        if (wait > 0) await deps.sleep(wait);
        last = deps.now();
        let r;
        try { r = await deps.http(BASE + path, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); }
        catch (e) { r = { status: 0, text: String(e.message || e) }; }
        if (r.status === 200) return { status: 'ok', text: r.text };
        if (r.status !== 429 && r.status < 500 && r.status !== 0) return { status: 'error', error: 'HTTP ' + r.status };
        await deps.sleep(1500 * (attempt + 1));                     // ordinary network error / rate limit -> back off
      }
      return { status: 'error', error: 'NCBI not reachable' };
    }
    async function esearch(term, retmax) {
      const key = 'ncs:' + retmax + ':' + term;
      const c = await deps.cacheGet(key);
      if (c) return { ...c, cached: true };
      const r = await call('esearch.fcgi', `db=pubmed&retmode=json&retmax=${retmax}&sort=relevance&term=${encodeURIComponent(term)}`);
      if (r.status !== 'ok') return r;
      let j; try { j = JSON.parse(r.text).esearchresult; } catch (e) { return { status: 'error', error: 'bad JSON' }; }
      if (!j || j.ERROR) return { status: 'error', error: (j && j.ERROR) || 'bad answer' };
      const out = { status: 'ok', count: +j.count || 0, ids: j.idlist || [] };
      await deps.cacheSet(key, out);
      return out;
    }
    // parsed PubMed records, cached forever per PMID
    async function efetch(pmids) {
      const want = [...new Set(pmids.filter(Boolean))];
      const have = {};
      for (const id of want) { const c = await deps.cacheGet('pm:' + id); if (c) have[id] = c; }
      const missing = want.filter(id => !have[id]);
      let status = 'ok', error = null;
      for (let i = 0; i < missing.length; i += 100) {
        const r = await call('efetch.fcgi', `db=pubmed&retmode=xml&id=${missing.slice(i, i + 100).join(',')}`);
        if (r.status !== 'ok') { status = 'error'; error = r.error; continue; }
        for (const p of parsePubmedXml(r.text)) { have[p.pmid] = p; await deps.cacheSet('pm:' + p.pmid, p); }
      }
      return { status, error, papers: want.map(id => have[id]).filter(Boolean) };
    }
    // NCBI Gene -> PubMed links (once per gene)
    async function geneLinks(symbol) {
      const key = 'gl:' + symbol;
      const c = await deps.cacheGet(key);
      if (c) return c;
      const s = await call('esearch.fcgi', `db=gene&retmode=json&retmax=1&term=${encodeURIComponent(symbol + '[sym] AND 9606[taxid]')}`);
      if (s.status !== 'ok') return { status: 'error', pmids: [] };
      let geneId = '';
      try { geneId = (JSON.parse(s.text).esearchresult.idlist || [])[0] || ''; } catch (e) {}
      let pmids = [];
      if (geneId) {
        const l = await call('elink.fcgi', `dbfrom=gene&db=pubmed&linkname=gene_pubmed&retmode=json&id=${geneId}`);
        if (l.status === 'ok') {
          try { const ls = JSON.parse(l.text).linksets[0].linksetdbs || []; pmids = (ls.find(x => x.linkname === 'gene_pubmed') || {}).links || []; } catch (e) {}
        } else return { status: 'error', pmids: [] };
      }
      const out = { status: 'ok', geneId, pmids: pmids.map(String) };
      await deps.cacheSet(key, out);
      return out;
    }
    // map Scholar items -> PubMed records (DOI / PMID / exact-ish title)
    async function resolve(items) {
      const term = resolveTerm(items);
      if (!term) return { status: 'ok', map: new Map() };
      const s = await esearch(term, Math.min(100, items.length * 3));
      if (s.status !== 'ok') return { status: s.status, error: s.error, map: new Map() };
      const f = await efetch(s.ids);
      const map = new Map();
      items.forEach((it, i) => {
        const id = idsFromUrl(it.url);
        const p = f.papers.find(p => (id.pmid && p.pmid === id.pmid) || (id.doi && p.doi === id.doi) || (id.pmcid && p.pmc === id.pmcid)) ||
                  f.papers.find(p => titleSimilar(p.title, it.t) >= 0.9);
        if (p) map.set(i, p);
      });
      return { status: f.status, error: f.error, map };
    }
    return { esearch, efetch, geneLinks, resolve };
  }

  const API = { parsePubmedXml, idsFromUrl, titleKey, titleSimilar, crossCheckTerm, resolveTerm, createNcbi, decode, strip };
  if (isNode) module.exports = API;
  else root.GPC_NCBI = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
