// Dry run on real data.
//   node tests/dry-run.js <combos.json> <scholar_capture.jsonl> <out-dir>
// Google Scholar pages were captured live (one at a time, 10–30 s apart) and are replayed here;
// mode B additionally verifies with live NCBI E-utilities + journal pages (robots.txt respected).
const fs = require('fs'), path = require('path');
const R = require('../lib/rules.js'), EN = require('../lib/engine.js'), NC = require('../lib/ncbi.js'), JO = require('../lib/journal.js');
const [, , combosFile, capFile, outDir] = process.argv;
const combos = JSON.parse(fs.readFileSync(combosFile, 'utf8'));
const scholar = {};
fs.readFileSync(capFile, 'utf8').split('\n').filter(Boolean).forEach(l => { const x = JSON.parse(l); scholar[x.q] = x.rec; });

const cacheFile = path.join(outDir, 'verify_cache.json');
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
const net = { ncbi: 0, journal: 0 };
async function http(url, o = {}) {
  if (/eutils/.test(url)) net.ncbi++; else net.journal++;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), o.timeoutMs || 30000);
  try {
    const r = await fetch(url, { method: o.method || 'GET', body: o.body, headers: { 'User-Agent': 'Mozilla/5.0 (research verification dry run)', ...(o.headers || {}) }, redirect: 'follow', signal: ctrl.signal });
    return { status: r.status, text: await r.text() };
  } catch (e) { return { status: 0, text: String(e.message || e) }; } finally { clearTimeout(t); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runMode(name, rules) {
  const store = {};
  const deps = {
    rules, geneInfo: async () => null,
    cacheGet: async k => (k.startsWith('"') || k.startsWith('(') ? null : cache[k] ?? null),
    cacheSet: async (k, v) => { if (!(k.startsWith('"') || k.startsWith('('))) cache[k] = v; },
    scholar: async q => scholar[q] || { status: 'error', error: 'not captured' },
    sleep: async () => {}, now: () => Date.now(), random: Math.random,
    loadJob: async () => store.job || { combos: [], pos: 0 }, saveJob: async j => { store.job = j; },
    getResult: async () => null, saveResult: async () => {}, takeInbox: async () => [], shouldStop: () => false, log: () => {}
  };
  if (rules.verify.enabled) {
    const base = { rules, http, sleep, now: () => Date.now(), random: Math.random, cacheGet: deps.cacheGet, cacheSet: deps.cacheSet };
    deps.ncbi = NC.createNcbi(base);
    deps.journal = JO.createJournal(base);
  }
  const eng = EN.createEngine(deps);
  const out = [];
  for (const c of combos) {
    const r = await eng.processCombo(c.g, c.c);
    out.push(r.result);
    process.stderr.write(`${name} ${c.g}|${c.c} -> ${r.result.cls} ${r.result.confidence}\n`);
    fs.writeFileSync(cacheFile, JSON.stringify(cache));
  }
  return out;
}

(async () => {
  const A = await runMode('scholar-only', { ...R, geneLevelPrecheck: false });
  const B = await runMode('verified', { ...R, geneLevelPrecheck: false, verify: { ...R.verify, enabled: true, email: '' } });
  const short = { RESEARCH_FOUND: 'Research found', MENTION_ONLY: 'Mention only', NO_RELEVANT: 'No relevant research', UNCLEAR: 'Unclear' };
  const dist = rs => { const d = {}; rs.forEach(r => { const k = short[r.cls] + (r.cls === 'RESEARCH_FOUND' ? ` (${r.confidence})` : ''); d[k] = (d[k] || 0) + 1; }); return d; };
  let md = `# Dry run — 20 Gene × Cancer combinations\n\nScholar pages captured live ${new Date().toISOString().slice(0, 10)}, one at a time (≥10 s apart, no CAPTCHA). Mode B also used live NCBI E-utilities and journal pages (robots.txt respected; ${net.ncbi} NCBI + ${net.journal} journal requests this run, rest from cache).\n\n`;
  md += '## Distribution\n\n| Label | A: Scholar only (default) | B: Scholar + PubMed/journal verify |\n|---|---|---|\n';
  const keys = [...new Set([...Object.keys(dist(A)), ...Object.keys(dist(B))])].sort();
  keys.forEach(k => { md += `| ${k} | ${dist(A)[k] || 0} | ${dist(B)[k] || 0} |\n`; });
  md += '\n## Per combination\n\n| Gene | Cancer | A: label (conf) · rule · d/s/m/u | B: label (conf) · rule · d/s/m/u |\n|---|---|---|---|\n';
  const cell = r => `${short[r.cls]} (${r.confidence}) · ${r.rule} · ${r.counts.direct}/${r.counts.supporting}/${r.counts.mention}/${r.counts.undetermined}`;
  A.forEach((a, i) => { md += `| ${a.gene} | ${a.cancer} | ${cell(a)} | ${cell(B[i])} |\n`; });
  // spot-check: 30 random papers from mode B across labels
  const papers = [];
  B.forEach(r => r.papers.forEach(p => papers.push({ ...p, gene: r.gene, cancer: r.cancer })));
  const byLabel = {};
  papers.forEach(p => { (byLabel[p.label] = byLabel[p.label] || []).push(p); });
  const pick = [];
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  Object.values(byLabel).forEach(list => list.sort(() => rnd() - .5));
  while (pick.length < 30 && Object.values(byLabel).some(l => l.length)) Object.values(byLabel).forEach(l => { if (l.length && pick.length < 30) pick.push(l.shift()); });
  md += `\n## Spot-check sample (30 papers, mode B, spread over paper labels)\n\n| # | Gene × Cancer | Paper label | Evidence | Title (year) | Signals | Why |\n|---|---|---|---|---|---|---|\n`;
  pick.forEach((p, i) => { md += `| ${i + 1} | ${p.gene} × ${p.cancer} | ${p.label}${p.excluded ? ' (retracted)' : ''} | ${p.level} | ${(p.title || '').replace(/\|/g, '/').slice(0, 110)} (${p.year || '?'}) | ${(p.signals || []).filter(s => !/^Cancer:/.test(s)).join(', ')} | ${(p.why || '').replace(/\|/g, '/').slice(0, 90)} |\n`; });
  fs.writeFileSync(path.join(outDir, 'dry-run-report.md'), md);
  fs.writeFileSync(path.join(outDir, 'dry-run-results.json'), JSON.stringify({ A, B }, null, 1));
  console.log(md);
})();
