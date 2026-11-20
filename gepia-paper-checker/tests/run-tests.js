// Offline tests — fixtures only; no live Google Scholar, NCBI or journal request.   Run:  node tests/run-tests.js
const RULES = require('../lib/rules.js');
const PA = require('../lib/paper.js');
const NC = require('../lib/ncbi.js');
const JO = require('../lib/journal.js');
const EN = require('../lib/engine.js');
const F = require('./fixtures.js');

const rows = [];
function check(id, name, expected, got, ok) { rows.push({ id, name, expected, got, ok: !!ok }); }

const pubmed = Object.fromEntries(NC.parsePubmedXml(F.xml).map(p => [p.pmid, p]));
const V = { ...RULES, verify: { ...RULES.verify, enabled: true } };
const pmCand = id => ({ via: 'ncbi', it: { t: pubmed[id].title, s: '', y: pubmed[id].year, url: pubmed[id].url }, pmid: id, pm: pubmed[id], fetch: [] });
const snCand = it => ({ via: 'scholar', it, fetch: [] });
const cell = (gene, code, cands, rules, queries, info, extra) =>
  PA.classifyCell(gene, code, info || null, cands, queries || [{ q: 'q', kind: 'scholar', status: 'ok', count: cands.length || 0 }], rules || V, extra);
const lab = r => `${r.cls}${r.confidence ? ' (' + r.confidence + ')' : ''} · paper: ${r.papers.map(p => p.label + (p.excluded ? '/' + p.excluded : '')).join(', ') || '—'}`;

// 1. gene directly investigated (gene in title)
let r = cell('IGF2', 'ACC', [pmCand('1001')]);
check(1, 'gene in title (PubMed record)', 'DIRECT / FOUND High', lab(r), r.papers[0].label === 'DIRECT' && r.cls === 'RESEARCH_FOUND' && r.confidence === 'High');
r = cell('IGF2', 'ACC', [snCand(F.scholar.igf2Title)], RULES);
check('1b', 'gene in title (Scholar snippet only)', 'DIRECT / FOUND Medium', lab(r), r.papers[0].label === 'DIRECT' && r.cls === 'RESEARCH_FOUND' && r.confidence === 'Medium');
// 2. large gene list
r = cell('TOP2A', 'LIHC', [snCand(F.scholar.hubList)], RULES);
check(2, 'gene only in a large gene list', 'MENTION / MENTION_ONLY', lab(r), r.papers[0].label === 'MENTION' && r.cls === 'MENTION_ONLY');
// 3. table / supplementary snippet
r = cell('RPL41P2', 'ACC', [snCand(F.scholar.table)], RULES);
check(3, 'gene only in table/supplementary snippet', 'MENTION / MENTION_ONLY', lab(r), r.papers[0].label === 'MENTION' && r.cls === 'MENTION_ONLY');
// 4. finding in abstract, not in title
r = cell('NPTX2', 'ACC', [pmCand('1002')]);
check(4, 'gene in abstract with finding, not in title', 'DIRECT or SUPPORTING / FOUND', lab(r), ['DIRECT', 'SUPPORTING'].includes(r.papers[0].label) && r.cls === 'RESEARCH_FOUND');
r = cell('EIF5AP4', 'SKCM', [snCand(F.scholar.eif1), snCand(F.scholar.eif2)], RULES);
check('4b', 'EIF5AP4 real Scholar snippets (2 papers)', 'SUPPORTING ×2 / FOUND Medium', lab(r), r.papers.every(p => p.label === 'SUPPORTING') && r.cls === 'RESEARCH_FOUND' && r.confidence === 'Medium');
// 5. keywords / MeSH only
r = cell('LINC00473', 'LIHC', [pmCand('1003')]);
check(5, 'gene in author keywords only (abstract light)', 'DIRECT', lab(r), r.papers[0].label === 'DIRECT' && r.papers[0].signals.includes('In keywords'));
// 6. 50-gene DEG list
r = cell('IGF2', 'LIHC', [pmCand('1004')]);
check(6, 'abstract with a 50-gene DEG list', 'MENTION', lab(r), r.papers[0].label === 'MENTION' && r.cls === 'MENTION_ONLY');
// 7. ambiguous symbol
r = cell('MET', 'BRCA', [pmCand('1005')], V, null, { name: 'MET proto-oncogene, receptor tyrosine kinase', aliases: [] });
check(7, 'ambiguous symbol ("MET hours")', 'NOT_RELEVANT', lab(r), r.papers[0].label === 'NOT_RELEVANT' && r.cls !== 'RESEARCH_FOUND');
r = cell('MET', 'LUAD', [pmCand('1008')], V, null, { name: 'MET proto-oncogene, receptor tyrosine kinase', aliases: [] });
check('7b', 'ambiguous symbol used as the gene ("MET amplification")', 'DIRECT / FOUND', lab(r), r.cls === 'RESEARCH_FOUND');
// ambiguous-symbol refinements found in the dry-run spot-check
{
  const mk = (title, abstract, extra) => ({ via: 'ncbi', it: { t: title }, pm: { source: 'pubmed', pmid: '9' + Math.floor(Math.random() * 1e6), title, abstract, mesh: [{ name: 'Humans' }, { name: 'Carcinoma, Non-Small-Cell Lung' }], keywords: [], pubTypes: [], ...(extra || {}) }, fetch: [] });
  const info = { name: 'MET proto-oncogene, receptor tyrosine kinase', aliases: [] };
  r = cell('MET', 'LUAD', [mk('KRAS and MET in non-small-cell lung cancer: two new drivers', 'Oncogenic drivers in non-small-cell lung cancer are reviewed.')], V, null, info);
  check('7c', '"KRAS and MET" (gene next to another gene symbol)', 'DIRECT', lab(r), r.papers[0].label === 'DIRECT');
  r = cell('MET', 'THYM', [mk('c-MET expression in thymic epithelial tumors', 'c-MET was overexpressed in thymic carcinoma and c-MET expression predicted poor survival in thymoma.', { mesh: [{ name: 'Humans' }, { name: 'Thymoma' }] })], V, null, info);
  check('7d', '"c-MET" written with the c- prefix', 'DIRECT', lab(r), r.papers[0].label === 'DIRECT');
  r = cell('SET', 'ACC', [mk('Comprehensive genomic landscape of adrenocortical carcinoma', 'We set out to characterize adrenocortical carcinoma in a data set of 91 tumors.', { mesh: [{ name: 'Humans' }, { name: 'Adrenocortical Carcinoma' }] })], V);
  check('7e', 'ambiguous symbol only as an ordinary word, verified abstract', 'NOT_RELEVANT', lab(r), r.papers[0].label === 'NOT_RELEVANT');
}
// 8. right gene, wrong cancer
r = cell('IGF2', 'ACC', [pmCand('1006')]);
check(8, 'right gene, wrong cancer (breast paper for ACC)', 'NOT_RELEVANT, not counted', lab(r), r.papers[0].label === 'NOT_RELEVANT' && r.cls === 'NO_RELEVANT');
// 9. retracted
r = cell('IGF2', 'ACC', [pmCand('1007')]);
check(9, 'retracted paper', 'flagged, not counted', lab(r), r.papers[0].excluded === 'retracted' && r.papers[0].signals.includes('Retracted') && r.cls !== 'RESEARCH_FOUND');
// 10. blocked / failed search
r = cell('SNRPGP2', 'ACC', [], RULES, [{ q: 'q', kind: 'scholar', status: 'blocked', count: 0 }]);
check(10, 'blocked search', 'UNCLEAR, never NO_RELEVANT', lab(r), r.cls === 'UNCLEAR' && r.rule === 'C8_SEARCH_INCOMPLETE');
r = cell('HNRNPCP2', 'ACC', [snCand(F.scholar.hidden)], RULES);
check('10b', 'gene not visible in snippet (Scholar only)', 'UNCLEAR (never forced)', lab(r), r.cls === 'UNCLEAR');
r = cell('HNRNPCP2', 'ACC', [snCand(F.scholar.hidden)], { ...RULES, simpleMode: true });
check('10c', 'same, simple mode switched on', 'NO_RELEVANT (Low)', lab(r), r.cls === 'NO_RELEVANT' && r.confidence === 'Low');
r = cell('SNRPGP2', 'ACC', [], RULES, [{ q: 'q', kind: 'scholar', status: 'ok', count: 0 }]);
check('10d', 'completed search, 0 results', 'NO_RELEVANT (High)', lab(r), r.cls === 'NO_RELEVANT' && r.confidence === 'High');

// pan-cancer mode (default): "X" + pan-cancer search, your rules
{
  const P = (g, items, n) => PA.classifyCell(g, 'PAN', null, items.map(snCand), [{ q: 'q', kind: 'scholar', status: 'ok', count: n ?? items.length }], RULES);
  r = P('IGF2', [{ t: 'Pan-cancer analysis of somatic copy-number alterations implicates IRS4 and IGF2 in enhancer hijacking', s: '… pan-cancer …', y: '2017', url: 'u1' }]);
  check('PC1', 'pan-cancer paper with X in the title', '✅ FOUND → exclude X', lab(r), r.cls === 'RESEARCH_FOUND');
  r = P('NPTX2', [{ t: 'Comprehensive pan-cancer analysis reveals immune roles of secreted proteins', s: '… high NPTX2 expression predicted poor survival in 12 cancer types …', y: '2023', url: 'u4' }]);
  check('PC2', 'pan-cancer title + X-specific finding in snippet', '✅ FOUND → exclude X', lab(r), r.cls === 'RESEARCH_FOUND');
  r = P('ARMCX7P', [{ t: 'Pan-cancer analysis of ARMCX genes identifies ARMCX1 as a novel suppressor gene for pancreatic carcinoma', s: '… The HIGH expression of ARMCX7P is related to poor survival in KIRP, LIHC, and READ …', y: '2022', url: 'u2' }]);
  check('PC3', 'gene-family pan-cancer paper (your rule)', '❌ No research (keep X)', lab(r), r.cls === 'NO_RELEVANT' && r.rule === 'P2_ONLY_FAMILY_OR_LIST');
  r = P('TOP2A', [{ t: 'A pan-cancer analysis of CDK1 reveals its prognostic role', s: '… hub genes including CCNB1, TOP2A, BUB1, CCNA2 and MAD2L1 were co-expressed …', y: '2021', url: 'u3' }]);
  check('PC4', "another gene's pan-cancer paper, X only in a list (your rule)", '❌ No research (keep X)', lab(r), r.cls === 'NO_RELEVANT' && r.rule === 'P2_ONLY_FAMILY_OR_LIST');
  r = P('IGF2', [{ t: 'Pancancer analysis uncovers an immunological role of the m6A reader IGF2BP2 in pancreatic cancer', s: '… IGF2BP2 expression …', y: '2024', url: 'u6' }]);
  check('PC5', 'look-alike gene (IGF2BP2) in a pan-cancer paper', 'not counted for IGF2', lab(r), r.cls !== 'RESEARCH_FOUND');
  r = P('RPS2P55', [], 0);
  check('PC6', 'no pan-cancer results at all', '❌ No research (High)', lab(r), r.cls === 'NO_RELEVANT' && r.confidence === 'High');
  r = PA.classifyCell('RPS2P55', 'PAN', null, [], [{ q: 'q', kind: 'scholar', status: 'blocked', count: 0 }], RULES);
  check('PC7', 'blocked search in pan-cancer mode', '⚠️ Unclear, never "no research"', lab(r), r.cls === 'UNCLEAR');
  const q = EN.planQueries('IGF2', 'PAN', null, RULES)[0].q;
  check('PC8', 'search query', '"X" ("pan-cancer" OR "pancancer" OR "pan cancer")', q, q === '"IGF2" ("pan-cancer" OR "pancancer" OR "pan cancer")');
}

// parsers
const jm = JO.parseMeta(F.journalHtml);
check('P1', 'journal page meta tags parsed', 'abstract + keywords + DOI', `${jm.abstract.length} chars, kw=${jm.keywords.join('|')}, doi=${jm.doi}`, jm.abstract.length > 100 && jm.keywords.includes('NPTX2') && jm.doi === '10.2000/nptx2');
check('P2', 'robots.txt respected', '/search blocked, /search/public allowed', `${JO.robotsAllows(F.robots, '/search?q=1')} / ${JO.robotsAllows(F.robots, '/search/public/x')}`, !JO.robotsAllows(F.robots, '/search?q=1') && JO.robotsAllows(F.robots, '/search/public/x'));
check('P3', 'PubMed XML parsed (MeSH, retraction, DOI)', '8 records', `${Object.keys(pubmed).length} records, 1007 retracted=${pubmed['1007'].retracted}`, Object.keys(pubmed).length === 8 && pubmed['1007'].retracted && pubmed['1001'].doi === '10.1000/igf2acc');

// ---------------------------------------------------------------- engine
function makeDeps(scholarAnswer, opts = {}) {
  const store = { cache: {}, results: {}, job: { combos: [], pos: 0, state: 'idle' }, inbox: [] };
  let t = 0; const calls = { scholar: [], ncbi: 0, journal: 0 }; let stopAfter = opts.stopAfterCalls ?? Infinity;
  const rules = { ...RULES, ...(opts.rules || {}) };
  const deps = {
    rules,
    geneInfo: async g => (opts.info || {})[g] || null,
    cacheGet: async k => store.cache[k] ?? null,
    cacheSet: async (k, v) => { store.cache[k] = v; },
    scholar: async q => { calls.scholar.push(q); t += 3000; return scholarAnswer(q) || { status: 'ok', count: 0, items: [] }; },
    sleep: async ms => { t += ms; }, now: () => t, random: () => 0.5,
    loadJob: async () => JSON.parse(JSON.stringify(store.job)), saveJob: async j => { store.job = JSON.parse(JSON.stringify(j)); },
    getResult: async k => store.results[k] || null, saveResult: async res => { store.results[`${res.gene}|${res.cancer}`] = res; },
    takeInbox: async () => { const a = store.inbox; store.inbox = []; return a; },
    shouldStop: () => calls.scholar.length >= stopAfter, log: () => {}
  };
  if (rules.verify.enabled) {
    // fake NCBI client backed by the fixture records
    deps.ncbi = {
      geneLinks: async () => { calls.ncbi++; return { status: 'ok', pmids: [] }; },
      esearch: async term => { calls.ncbi++; const ids = Object.values(pubmed).filter(p => (opts.ccHits || []).includes(p.pmid)).map(p => p.pmid); return { status: 'ok', count: ids.length, ids }; },
      efetch: async ids => { calls.ncbi++; ids.forEach(id => { store.cache['pm:' + id] = pubmed[id]; }); return { status: 'ok', papers: ids.map(id => pubmed[id]) }; },
      resolve: async items => { calls.ncbi++; return { status: 'ok', map: new Map() }; }
    };
    deps.journal = { meta: async url => { calls.journal++; const m = { status: 'ok', ...JO.parseMeta(F.journalHtml) }; store.cache['jp:' + url] = m; return m; } };
  }
  return { deps, store, calls, setStop: n => { stopAfter = n; } };
}

(async () => {
  // Scholar-only default: EIF5AP4 in SKCM
  {
    const { deps, store, calls } = makeDeps(q => q.includes('melanoma') ? { status: 'ok', count: 2, items: [F.scholar.eif1, F.scholar.eif2] } : { status: 'ok', count: 5, items: [F.scholar.hidden] });
    store.inbox = ['EIF5AP4|SKCM'];
    await EN.createEngine(deps).run();
    const res = store.results['EIF5AP4|SKCM'];
    check('E1', 'Scholar-only mode (default): no NCBI/journal calls', 'FOUND Medium, 0 NCBI, 0 journal', `${res.cls} ${res.confidence}, ncbi=${calls.ncbi}, journal=${calls.journal}`, res.cls === 'RESEARCH_FOUND' && calls.ncbi === 0 && calls.journal === 0);
  }
  // verify mode: PubMed cross-check first finds verified DIRECT -> Scholar skipped
  {
    const { deps, store, calls } = makeDeps(() => null, { rules: { verify: { ...RULES.verify, enabled: true } }, ccHits: ['1001'] });
    store.inbox = ['IGF2|ACC'];
    await EN.createEngine(deps).run();
    const res = store.results['IGF2|ACC'];
    check('E2', 'verify mode: cross-check finds verified DIRECT → Scholar skipped', 'FOUND High, 0 Scholar requests', `${res.cls} ${res.confidence}, scholar=${calls.scholar.length}, via=${res.papers[0].via}`, res.cls === 'RESEARCH_FOUND' && res.confidence === 'High' && calls.scholar.length === 0 && res.papers[0].via === 'ncbi');
  }
  // verify mode: Scholar result without PubMed record -> journal page abstract read
  {
    const { deps, store, calls } = makeDeps(q => q.includes('adrenocortical') ? { status: 'ok', count: 1, items: [{ t: 'Neuronal pentraxin 2 in adrenal cancer', s: '… NPTX2 …', y: '2021', url: 'https://journal.example/nptx2' }] } : { status: 'ok', count: 9, items: [] },
                                              { rules: { verify: { ...RULES.verify, enabled: true } }, ccHits: [] });
    store.inbox = ['NPTX2|ACC'];
    await EN.createEngine(deps).run();
    const res = store.results['NPTX2|ACC'];
    check('E3', 'verify mode: journal page abstract used when not in PubMed', 'DIRECT (journal level), FOUND High', `${res.papers[0].label}/${res.papers[0].level}, ${res.cls} ${res.confidence}`, res.papers[0].level === 'journal' && res.cls === 'RESEARCH_FOUND' && res.confidence === 'High' && calls.journal === 1);
    // re-classification from cache: zero new requests
    const before = { s: calls.scholar.length, n: calls.ncbi, j: calls.journal };
    const re = await EN.createEngine(deps).reclassify(res);
    check(11, 're-classification from cache after rule change', '0 new requests, same label', `${re.cls} ${re.confidence}; new requests: scholar ${calls.scholar.length - before.s}, ncbi ${calls.ncbi - before.n}, journal ${calls.journal - before.j}`,
          re.cls === res.cls && calls.scholar.length === before.s && calls.ncbi === before.n && calls.journal === before.j);
  }
  // block -> stop, nothing saved, resume finishes; cache hit on resume
  {
    let blocked = true;
    const { deps, store, calls } = makeDeps(q => q.includes('breast') && blocked ? { status: 'blocked' } : { status: 'ok', count: q === '"ARMCX7P"' ? 12 : 0, items: [] });
    store.inbox = ['ARMCX7P|ACC', 'ARMCX7P|BRCA', 'ARMCX7P|LUAD'];
    let job = await EN.createEngine(deps).run();
    check('11a', 'CAPTCHA/block → stop, blocked combo not saved', 'state blocked at ARMCX7P|BRCA', `${job.state} at ${job.blockedAt}, saved=${Object.keys(store.results).join(',')}`, job.state === 'blocked' && job.blockedAt === 'ARMCX7P|BRCA' && !store.results['ARMCX7P|BRCA']);
    blocked = false;
    const n0 = calls.scholar.length;
    job = await EN.createEngine(deps).run();
    check('11b', 'resume after manual solve; gene-level query from cache', 'done, "ARMCX7P" not re-requested', `${job.state}, new: ${calls.scholar.slice(n0).length}`, job.state === 'done' && !calls.scholar.slice(n0).includes('"ARMCX7P"') && Object.keys(store.results).length === 3);
  }
  // pause / resume
  {
    const { deps, store, calls, setStop } = makeDeps(() => ({ status: 'ok', count: 0, items: [] }));
    store.inbox = ['AAA1|ACC', 'BBB2|ACC', 'CCC3|ACC'];
    setStop(2);
    let job = await EN.createEngine(deps).run();
    const p1 = `${job.state} ${job.pos}/3`;
    setStop(Infinity);
    job = await EN.createEngine(deps).run();
    check('11c', 'pause / resume', 'paused 2/3 → done 3/3, nothing twice', `${p1} → ${job.state} ${job.pos}/3, calls=${calls.scholar.length}`, p1 === 'paused 2/3' && job.state === 'done' && calls.scholar.length === 3);
  }

  // table
  const w = [4, 46, 32];
  console.log('\n| # | Test | Expected | Got | Result |\n|---|---|---|---|---|');
  rows.forEach(x => console.log(`| ${x.id} | ${x.name} | ${x.expected} | ${String(x.got).replace(/\|/g, '/')} | ${x.ok ? 'PASS' : '**FAIL**'} |`));
  const fail = rows.filter(x => !x.ok).length;
  console.log(`\n${rows.length - fail} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
