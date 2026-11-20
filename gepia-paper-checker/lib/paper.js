// ============================================================================
//  Paper-level classification and Gene x Cancer cell aggregation.
//  Pure functions (no browser APIs). Works with whatever evidence a paper has:
//    level 'abstract' = PubMed record (abstract, MeSH, keywords …)   [optional verify mode]
//    level 'journal'  = journal page meta tags (abstract, keywords)    [optional verify mode]
//    level 'snippet'  = Google Scholar title + ~2-line snippet only     [default]
//  Paper labels: DIRECT, SUPPORTING, MENTION, NOT_RELEVANT, UNDETERMINED (+ excluded: 'retracted')
//  Cell classes: RESEARCH_FOUND (High/Medium), MENTION_ONLY, NO_RELEVANT, UNCLEAR — always with a rule + trace.
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const DEFAULT_RULES = isNode ? require('./rules.js') : root.GPC_RULES;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS;
  const CL = isNode ? require('./classify.js') : root.GPC_CLASSIFY;
  const N = isNode ? require('./ncbi.js') : root.GPC_NCBI;

  const SENT = /(?<=[.!?…])\s+(?=[A-Z(\[])|\s*…\s*|\s*\[(?:Conclusions?|Results?|Methods?|Background|Objectives?|Purpose|Aims?)\]\s*/;
  const sentences = t => String(t || '').split(SENT).map(s => s.trim()).filter(Boolean);

  const compiledCache = new WeakMap();
  function compiled(rules) {
    let c = compiledCache.get(rules);
    if (c) return c;
    const P = rules.paper;
    const mk = arr => arr.map(p => new RegExp(p.replace(/\{G\}/g, '§G§'), 'i'));
    c = {
      gc: mk(P.geneCentricPatterns),
      variant: P.variantPatterns.map(p => new RegExp(p.replace(/\{G\}/g, '§G§'))),
      finding: new RegExp('\\b(?:' + rules.findingTerms.join('|') + ')', 'i'),
      verb: new RegExp('\\b(?:' + P.findingVerbs + ')', 'i'),
      mention: new RegExp('\\b(?:' + P.mentionPhrases.join('|') + ')', 'i'),
      human: new Set(P.humanMesh), animal: new Set(P.animalMesh)
    };
    compiledCache.set(rules, c);
    return c;
  }

  // Replace verified gene occurrences with a sentinel so the patterns can stay case-insensitive.
  function markGene(text, ctx) {
    const occ = CL.findGene(text, ctx.matchers, ctx.itemText, ctx.rules).sort((a, b) => b.index - a.index);
    let t = text;
    occ.forEach(o => { t = t.slice(0, o.index) + '§G§' + t.slice(o.index + o.len); });
    return { marked: t, count: occ.length, first: occ.length ? occ[occ.length - 1] : null };
  }

  function makeCtx(gene, code, info, rules, extra) {
    rules = rules || DEFAULT_RULES;
    const c = CANCERS[code];
    return {
      gene, code, info, rules,
      matchers: CL.geneMatchers(gene, info, rules),
      cancerOf: CL.cancerMatcher(code),
      cancerMesh: new Set((c.mesh || []).map(s => s.toLowerCase())),
      geneLinks: extra && extra.geneLinks ? new Set(extra.geneLinks) : null,
      hgnc: extra && extra.hgnc ? extra.hgnc : null
    };
  }

  // ---------------------------------------------------------------- one paper
  function scorePaper(p, ctx) {
    const rules = ctx.rules, P = rules.paper, cc = compiled(rules);
    const level = p.level || 'snippet';
    const title = p.title || '';
    // verified papers: abstract + the Scholar snippet (the snippet is real text from the paper; never drop that evidence)
    const body = level === 'snippet' ? (p.snippet || '') : [p.abstract, p.snippet].filter(Boolean).join(' … ');
    const kws = p.keywords || [], meshNames = (p.mesh || []).map(m => m.name || m), suppl = p.suppl || [];
    const local = { ...ctx, itemText: [title, body, kws.join(' '), meshNames.join(' '), suppl.join(' ')].join(' \n ') };
    const signals = [], trace = [];
    const linkedEarly = !!(p.pmid && ctx.geneLinks && ctx.geneLinks.has(String(p.pmid)));
    // An ambiguous symbol (MET, SET, KIT …) is accepted as the gene when NCBI links the paper to the gene
    // or the exact symbol is an author keyword / MeSH term.
    if (ctx.matchers[0].ambiguous) {
      const raw = s => { const r = CL.symbolRegex(ctx.gene); r.lastIndex = 0; return r.test(s); };
      if (linkedEarly || kws.some(raw) || meshNames.concat(suppl).some(raw)) {
        local.matchers = ctx.matchers.map(m => ({ ...m, ambiguous: false, re: new RegExp(m.re.source, m.re.flags) }));
        trace.push('ambiguous symbol confirmed as the gene by NCBI Gene link / keywords / MeSH');
      }
    }
    const res = (label, why, extra) => ({ label, why, signals, trace, level, score: extra && extra.score || 0,
      excerpt: extra && extra.excerpt || '', cancerTerm: extra && extra.cancerTerm || null, excluded: p.retracted ? 'retracted' : null });

    if (p.retracted) signals.push('Retracted');
    const T = markGene(title, local), B = markGene(body, local);
    const inKw = kws.some(k => markGene(k, local).count > 0);
    const inMesh = meshNames.concat(suppl).some(k => markGene(k, local).count > 0);
    const linked = !!(p.pmid && ctx.geneLinks && ctx.geneLinks.has(String(p.pmid)));
    if (T.count) signals.push('Gene in title');
    if (inKw) signals.push('In keywords');
    if (inMesh) signals.push('In MeSH');
    if (linked) signals.push('NCBI Gene-linked');
    if (level === 'snippet') signals.push('Snippet only');

    const meshCancer = meshNames.find(n => ctx.cancerMesh.has(String(n).toLowerCase()));
    const cancerTerm = ctx.cancerOf([title, body, kws.join(' ; ')].join(' \n ')) || meshCancer || null;
    if (cancerTerm) signals.push('Cancer: ' + cancerTerm);
    const humans = meshNames.some(n => cc.human.has(n)), animal = meshNames.some(n => cc.animal.has(n));
    if (animal && !humans) signals.push('Animal-only');

    // verified text (abstract / journal page) without this cancer -> about another disease
    if (!cancerTerm && level !== 'snippet') {
      signals.push('Wrong cancer');
      trace.push(`no "${CANCERS[ctx.code].name}" term in title, abstract, keywords or MeSH`);
      return res('NOT_RELEVANT', 'paper is about a different cancer / disease');
    }
    // gene present anywhere we can see?
    if (!T.count && !B.count && !inKw && !inMesh) {
      const raw = CL.symbolRegex(ctx.gene); raw.lastIndex = 0;
      if (raw.test(title + ' ' + body)) {                                  // the word is there but it is not the gene
        signals.push('Ambiguous symbol');
        trace.push(`"${ctx.gene}" appears only as an ordinary word/abbreviation (no gene context, full name, keyword or MeSH)`);
        return res('NOT_RELEVANT', 'symbol used as an ordinary word, not the gene');
      }
      if (level === 'snippet') { trace.push('gene not visible in the Scholar title/snippet'); return res('UNDETERMINED', 'gene not visible in the title/snippet (Scholar shows no abstract)'); }
      if (ctx.matchers[0].ambiguous) {                                       // Scholar's match was probably the ordinary word
        signals.push('Ambiguous symbol');
        trace.push(`"${ctx.gene}" is also an ordinary word; it is absent from title/abstract/keywords/MeSH, so Scholar's full-text match is not taken as the gene`);
        return res('NOT_RELEVANT', 'ambiguous symbol not found as the gene in title, abstract, keywords or MeSH');
      }
      signals.push('Full text only');
      trace.push('gene absent from title, abstract, keywords and MeSH (Scholar matched it somewhere in the full text)');
      return res('MENTION', 'gene only in the full text / tables, not in title, abstract, keywords or MeSH', { cancerTerm });
    }
    if (!cancerTerm) {
      if (level === 'snippet') { trace.push('this cancer not visible in title/snippet'); return res('UNDETERMINED', 'cancer not visible in the title/snippet'); }
      signals.push('Wrong cancer');
      trace.push(`no "${CANCERS[ctx.code].name}" term in title, abstract, keywords or MeSH`);
      return res('NOT_RELEVANT', 'paper is about a different cancer / disease');
    }

    // sentences with the gene
    const sents = sentences(B.marked);
    const geneSents = sents.map((s, i) => ({ s, i })).filter(x => x.s.includes('§G§'));
    const nGenes = CL.countGenes(title + ' ' + body, ctx.matchers, rules, ctx.hgnc);
    const listSent = x => !!CL.listContext(x.s.replace(/§G§/g, ctx.gene), ctx.matchers, rules) || cc.mention.test(x.s);
    const allList = geneSents.length > 0 && geneSents.every(listSent);
    const gcHits = [T.marked, ...geneSents.map(x => x.s)].filter(s => cc.gc.some(r => r.test(s)));
    const variant = [T.marked, B.marked].some(s => cc.variant.some(r => r.test(s)));
    const findingSent = geneSents.find(x => !listSent(x) && cc.verb.test(x.s));
    const excerptSent = (gcHits.find(s => s !== T.marked) || (findingSent && findingSent.s) || (geneSents[0] && geneSents[0].s) || '').replace(/§G§/g, ctx.gene);
    const extra = { cancerTerm, excerpt: excerptSent.slice(0, 400) };
    if (gcHits.length) signals.push('Gene-centric finding');
    if (variant) signals.push('Variant notation');
    if (nGenes > 1) trace.push(`${nGenes} distinct gene symbols in title/${level === 'snippet' ? 'snippet' : 'abstract'}`);

    // MENTION override (beats points unless gene is in title / keywords / MeSH)
    const strongAnchor = T.count > 0 || inKw || inMesh;
    const manyGenes = nGenes >= P.mentionGeneCount;
    if (!strongAnchor && (allList || (manyGenes && !gcHits.length))) {
      signals.push('List context');
      const why = manyGenes ? `gene is 1 of ${nGenes} genes, only in list context` : 'gene appears only inside a gene list / panel / signature';
      trace.push('MENTION override: ' + why);
      return res('MENTION', why, extra);
    }

    // definite DIRECT
    const findingInTitleOrBody = cc.finding.test(T.marked + ' ' + body);
    const d = [];
    if (T.count && (level !== 'snippet' || !rules.requireFindingTerm || findingInTitleOrBody)) d.push('gene in title + cancer' + (level === 'snippet' ? ' + finding term' : ''));
    if ((inKw || inMesh)) d.push('gene in ' + (inKw ? 'author keywords' : 'MeSH') + ' + cancer');
    if (linked && B.count && (ctx.cancerOf(body) || meshCancer)) d.push('NCBI Gene-linked + gene in abstract + cancer');
    if (B.count >= P.minAbstractMentionsForPattern && gcHits.length) d.push(`gene ${B.count}× in ${level === 'snippet' ? 'snippet' : 'abstract'} with a gene-centric pattern`);
    if (variant) d.push('variant notation tied to the gene');
    if (d.length) {
      trace.push('DIRECT: ' + d.join('; '));
      const out = res('DIRECT', d[0], { ...extra, score: 10 });
      // verified paper, but the only DIRECT signal sits in the Scholar snippet (not title/abstract/keywords/MeSH/NCBI)
      if (level !== 'snippet' && !T.count && !inKw && !inMesh) {
        const A = markGene(p.abstract || '', local);
        const absOnly = (A.count >= P.minAbstractMentionsForPattern && cc.gc.some(r => r.test(A.marked))) || cc.variant.some(r => r.test(A.marked)) ||
                        (linked && A.count > 0 && (ctx.cancerOf(p.abstract || '') || meshCancer));
        if (!absOnly) { out.level = 'snippet'; signals.push('Snippet only'); trace.push('the DIRECT signal comes from the Scholar snippet, not the abstract → counts as snippet evidence (Medium at most)'); }
      }
      return out;
    }

    // additive points
    const W = P.weights;
    let score = 0;
    // first/last sentence = objective/conclusion — only meaningful for a real abstract (a snippet is a random excerpt)
    if (level !== 'snippet' && sents.length > 1 && geneSents.some(x => x.i === 0 || x.i === sents.length - 1)) { score += W.objectiveOrConclusion; signals.push('Objective/conclusion sentence'); }
    if (findingSent) { score += W.resultFinding; signals.push('Finding term'); }
    if (nGenes <= P.fewGenesMax) { score += W.fewGenes; signals.push('Few genes'); }
    if (gcHits.length) score += W.geneCentricOnce;
    if (linked) score += W.geneLinked;
    trace.push(`points = ${score} (DIRECT ≥ ${P.directScore}, SUPPORTING ≥ ${P.supportingScore} with own finding)`);
    extra.score = score;
    if (score >= P.directScore) return res('DIRECT', `points ${score} ≥ ${P.directScore}`, extra);
    if (score >= P.supportingScore && (findingSent || gcHits.length)) return res('SUPPORTING', 'gene has its own finding but is one of a few genes studied', extra);
    if (allList) { signals.push('List context'); return res('MENTION', 'gene only in list context', extra); }
    return res('UNDETERMINED', level === 'snippet' ? 'snippet too short to decide' : 'gene and cancer present, but no gene-specific finding', extra);
  }

  // ---------------------------------------------------------------- one cell (gene x cancer)
  // queries: [{q, kind:'scholar'|'pubmed', status, count}]   papers: scored papers (with .label)
  function aggregateCell(gene, code, papers, queries, rules) {
    rules = rules || DEFAULT_RULES;
    const counted = papers.filter(p => !p.excluded);
    const by = l => counted.filter(p => p.label === l);
    const D = by('DIRECT'), S = by('SUPPORTING'), M = by('MENTION'), U = by('UNDETERMINED'), NR = by('NOT_RELEVANT');
    const counts = { direct: D.length, supporting: S.length, mention: M.length, undetermined: U.length,
                     notRelevant: NR.length, retracted: papers.filter(p => p.excluded === 'retracted').length, examined: papers.length };
    const failed = queries.filter(q => q.status !== 'ok' && q.status !== 'skipped');
    const results = queries.reduce((n, q) => n + (q.count || 0), 0);
    const trace = [`${queries.length} search(es): ` + queries.map(q => `${q.kind === 'pubmed' ? 'PubMed' : 'Scholar'} → ${q.status === 'ok' ? q.count + ' results' : q.status}`).join(', '),
                   `${papers.length} paper(s) examined: ${D.length} direct, ${S.length} supporting, ${M.length} mention, ${U.length} undetermined, ${NR.length} not relevant` + (counts.retracted ? `, ${counts.retracted} retracted (not counted)` : '')];
    const out = (cls, confidence, rule, reason) => { trace.push(`→ ${rule}: ${reason}`); return { gene, cancer: code, cls, confidence, rule, reason, counts, trace }; };

    const verifiedD = D.filter(p => p.level !== 'snippet');
    if (verifiedD.length) return out('RESEARCH_FOUND', 'High', 'C1_DIRECT_VERIFIED', `${verifiedD.length} DIRECT paper(s) verified with abstract/keywords/NCBI evidence`);
    if (S.length >= rules.cell.mediumMinSupporting) return out('RESEARCH_FOUND', 'Medium', 'C2_SUPPORTING', `${S.length} SUPPORTING papers (gene has its own finding in each)`);
    if (D.length) return out('RESEARCH_FOUND', 'Medium', 'C3_DIRECT_SNIPPET', 'DIRECT paper seen in the Scholar title/snippet only (no abstract checked)');
    if (failed.length) return out('UNCLEAR', 'Low', 'C8_SEARCH_INCOMPLETE', `search not completed (${failed.map(f => f.status + (f.error ? ': ' + f.error : '')).join('; ')}) — never treated as "no research"`);
    if (M.length && !S.length) {
      const verified = M.some(p => p.level !== 'snippet');
      return out('MENTION_ONLY', verified ? 'Medium' : 'Low', 'C4_MENTION', M[0].why);
    }
    if (S.length === 1) return out('UNCLEAR', 'Low', 'C9_SINGLE_SUPPORTING', 'only one SUPPORTING paper — needs review');
    if (!papers.length && results === 0) return out('NO_RELEVANT', 'High', 'C5_NO_RESULTS', `all ${queries.length} search(es) completed with 0 results`);
    if (counted.length && NR.length === counted.length) {
      const verified = NR.every(p => p.level !== 'snippet');
      return out('NO_RELEVANT', verified ? 'Medium' : 'Low', 'C6_ALL_NOT_RELEVANT', 'every paper found is about another cancer or uses the symbol as an ordinary word');
    }
    if (rules.simpleMode) return out('NO_RELEVANT', 'Low', 'C10_SIMPLE_MODE', 'simple mode: no title/snippet shows the gene with this cancer');
    return out('UNCLEAR', 'Low', 'C7_UNDETERMINED', `${U.length} of ${papers.length} paper(s) could not be judged from the available text`);
  }

  // ---------------------------------------------------------------- candidates -> papers
  // cand = { via:'scholar'|'ncbi', it:{t,s,y,url}, pm:<pubmed record>|null, jp:<journal meta>|null, fetch:[...] }
  function candidateToPaper(cand) {
    const it = cand.it || {};
    if (cand.pm) return { ...cand.pm, level: cand.pm.abstract || (cand.pm.keywords || []).length || (cand.pm.mesh || []).length ? 'abstract' : 'snippet',
                          snippet: it.s || '', scholarUrl: it.url || '', via: cand.via, fetch: cand.fetch || [] };
    if (cand.jp && cand.jp.status === 'ok' && (cand.jp.abstract || (cand.jp.keywords || []).length)) {
      return { source: 'journal', title: cand.jp.title || it.t, abstract: cand.jp.abstract, keywords: cand.jp.keywords || [], doi: cand.jp.doi,
               pmid: cand.jp.pmid, journal: cand.jp.journal, year: cand.jp.year || it.y, url: it.url, scholarUrl: it.url,
               snippet: it.s || '', level: 'journal', via: cand.via, fetch: cand.fetch || [] };
    }
    return { source: 'scholar', title: it.t || '', snippet: it.s || '', year: it.y || '', url: it.url || '', scholarUrl: it.url || '',
             journal: it.src || '', level: 'snippet', via: cand.via, fetch: cand.fetch || [] };
  }

  const paperKey = p => (p.pmid && 'pmid:' + p.pmid) || (p.doi && 'doi:' + p.doi) || 't:' + N.titleKey(p.title);

  // dedupe (DOI / PMID / title; preprint + published merge on near-identical titles), prefer the best evidence level
  function dedupe(papers) {
    const rank = { abstract: 3, journal: 2, snippet: 1 };
    const out = [];
    papers.forEach(p => {
      const k = paperKey(p);
      const j = out.findIndex(o => paperKey(o) === k || (N.titleSimilar(o.title, p.title) >= 0.92));
      if (j < 0) out.push(p);
      else if ((rank[p.level] || 0) > (rank[out[j].level] || 0)) out[j] = { ...p, via: out[j].via === p.via ? p.via : 'scholar+ncbi' };
    });
    return out;
  }

  // ================================================================ PAN-CANCER MODE
  // Is this paper a pan-cancer analysis OF gene X?
  //   DIRECT  : X named in the title of a pan-cancer paper, or pan-cancer title + an X-specific finding in the text
  //   MENTION : gene-family pan-cancer study (X is one member) or another gene's pan-cancer study with X in a list
  //   NOT_RELEVANT : not a pan-cancer paper, or the symbol is an ordinary word
  //   UNDETERMINED : X not visible in the Scholar title/snippet
  function familyOf(title, gene) {
    const re = /\b([A-Z][A-Za-z0-9]{1,})(?:\s+gene)?\s+(?:family|genes|members|paralogs|isoforms)\b|\b([A-Z][A-Z0-9]{2,})s\b/g;
    let m;
    while ((m = re.exec(title))) {
      const t = (m[1] || m[2] || '').toUpperCase();
      if (t && t !== gene.toUpperCase() && gene.toUpperCase().startsWith(t)) return m[0];
    }
    return null;
  }

  function scorePanPaper(p, ctx) {
    const rules = ctx.rules, P = rules.paper, cc = compiled(rules), PC = rules.pancancer || {};
    const level = p.level || 'snippet';
    const title = p.title || '';
    const body = level === 'snippet' ? (p.snippet || '') : [p.abstract, p.snippet].filter(Boolean).join(' … ');
    const kws = p.keywords || [], meshNames = (p.mesh || []).map(m => m.name || m), suppl = p.suppl || [];
    const local = { ...ctx, itemText: [title, body, kws.join(' '), meshNames.join(' ')].join(' \n ') };
    const linked = !!(p.pmid && ctx.geneLinks && ctx.geneLinks.has(String(p.pmid)));
    const raw = s => { const r = CL.symbolRegex(ctx.gene); r.lastIndex = 0; return r.test(s); };
    if (ctx.matchers[0].ambiguous && (linked || kws.some(raw) || meshNames.concat(suppl).some(raw))) {
      local.matchers = ctx.matchers.map(m => ({ ...m, ambiguous: false, re: new RegExp(m.re.source, m.re.flags) }));
    }
    const signals = [], trace = [];
    const res = (label, why, extra) => ({ label, why, signals, trace, level, score: extra && extra.score || 0,
      excerpt: extra && extra.excerpt || '', cancerTerm: extra && extra.panTerm || null, excluded: p.retracted ? 'retracted' : null });
    if (p.retracted) signals.push('Retracted');
    if (level === 'snippet') signals.push('Snippet only');

    const T = markGene(title, local), B = markGene(body, local);
    const inKw = kws.some(k => markGene(k, local).count > 0);
    if (T.count) signals.push('Gene in title');
    if (inKw) signals.push('In keywords');
    const panTitle = ctx.cancerOf(title);
    const panAny = panTitle || ctx.cancerOf(body + ' \n ' + kws.join(' ; '));
    if (panAny) signals.push('Pan-cancer: ' + panAny);

    if (!T.count && !B.count && !inKw) {
      if (raw(title + ' ' + body)) { signals.push('Ambiguous symbol'); trace.push(`"${ctx.gene}" used as an ordinary word`); return res('NOT_RELEVANT', 'symbol used as an ordinary word, not the gene'); }
      trace.push('gene not visible in the title/snippet');
      return res('UNDETERMINED', level === 'snippet' ? 'gene not visible in the Scholar title/snippet' : 'gene not in title, abstract or keywords');
    }
    if (!panAny) { signals.push('Not pan-cancer'); trace.push('no pan-cancer term in title/snippet/abstract'); return res('NOT_RELEVANT', 'not a pan-cancer analysis'); }

    const sents = sentences(B.marked);
    const geneSents = sents.filter(s => s.includes('§G§'));
    const listSent = s => !!CL.listContext(s.replace(/§G§/g, ctx.gene), ctx.matchers, rules) || cc.mention.test(s.replace(/pan-?cancer/ig, ''));
    const gcHits = [T.marked, ...geneSents].filter(s => cc.gc.some(r => r.test(s)));
    const findingSent = geneSents.find(s => !listSent(s) && cc.verb.test(s));
    const excerpt = ((gcHits.find(s => s !== T.marked)) || findingSent || geneSents[0] || '').replace(/§G§/g, ctx.gene).slice(0, 400);
    const extra = { panTerm: panAny, excerpt };

    const fam = familyOf(title, ctx.gene);
    if (fam && !(T.count && !CL.listContext(T.marked.replace(/§G§/g, ctx.gene), ctx.matchers, rules) && new RegExp('\\b' + ctx.gene + '\\b').test(title))) {
      signals.push('Gene family');
      trace.push(`title is about the "${fam}" family; ${ctx.gene} is one member`);
      if (PC.familyCountsAsResearch) return res('DIRECT', `gene-family pan-cancer study ("${fam}")`, extra);
      return res('MENTION', `gene-family pan-cancer study ("${fam}") — not a pan-cancer analysis of ${ctx.gene} itself`, extra);
    }
    if (T.count && !CL.listContext(T.marked.replace(/§G§/g, ctx.gene), ctx.matchers, rules)) {
      trace.push(`${ctx.gene} named in the title of a pan-cancer paper`);
      return res('DIRECT', `pan-cancer analysis with ${ctx.gene} in the title`, { ...extra, score: 10 });
    }
    if (panTitle && (gcHits.length || findingSent)) {
      signals.push('Gene-centric finding');
      trace.push(`pan-cancer title + ${ctx.gene}-specific finding in the ${level === 'snippet' ? 'snippet' : 'abstract'}`);
      return res('DIRECT', `pan-cancer paper reporting a ${ctx.gene}-specific finding`, { ...extra, score: 8 });
    }
    if (B.count >= P.minAbstractMentionsForPattern && gcHits.length) {
      signals.push('Gene-centric finding');
      return res('DIRECT', `${ctx.gene} ${B.count}× with a gene-centric pattern in a pan-cancer text`, { ...extra, score: 8 });
    }
    if (geneSents.length && geneSents.every(listSent)) {
      signals.push('List context');
      trace.push(`${ctx.gene} only inside a gene list of another pan-cancer study`);
      if (PC.listCountsAsResearch) return res('DIRECT', 'pan-cancer study listing the gene', extra);
      return res('MENTION', `another gene's pan-cancer study — ${ctx.gene} only in a list`, extra);
    }
    if (level !== 'snippet') return res('MENTION', `${ctx.gene} appears in a pan-cancer paper without its own finding`, extra);
    return res('UNDETERMINED', 'snippet too short to decide', extra);
  }

  function aggregatePan(gene, papers, queries) {
    const counted = papers.filter(p => !p.excluded);
    const by = l => counted.filter(p => p.label === l);
    const D = by('DIRECT'), M = by('MENTION'), U = by('UNDETERMINED'), NR = by('NOT_RELEVANT');
    const counts = { direct: D.length, supporting: 0, mention: M.length, undetermined: U.length, notRelevant: NR.length,
                     retracted: papers.filter(p => p.excluded === 'retracted').length, examined: papers.length };
    const failed = queries.filter(q => q.status !== 'ok' && q.status !== 'skipped');
    const results = queries.reduce((n, q) => n + (q.count || 0), 0);
    const trace = [`${queries.length} search(es): ` + queries.map(q => `${q.kind === 'pubmed' ? 'PubMed' : 'Scholar'} → ${q.status === 'ok' ? q.count + ' results' : q.status}`).join(', '),
                   `${papers.length} paper(s): ${D.length} pan-cancer analysis of ${gene}, ${M.length} family/other-gene, ${U.length} undetermined, ${NR.length} not relevant`];
    const out = (cls, confidence, rule, reason) => { trace.push(`→ ${rule}: ${reason}`); return { gene, cancer: 'PAN', cls, confidence, rule, reason, counts, trace }; };
    if (D.length) return out('RESEARCH_FOUND', D.some(p => p.level !== 'snippet') ? 'High' : 'Medium', 'P1_PANCANCER_OF_GENE',
                             `a pan-cancer analysis of ${gene} exists (${D.length} paper(s)) → exclude ${gene}`);
    if (failed.length) return out('UNCLEAR', 'Low', 'P5_SEARCH_INCOMPLETE', `search not completed (${failed.map(f => f.status).join('; ')}) — never treated as "no research"`);
    if (!papers.length && results === 0) return out('NO_RELEVANT', 'High', 'P3_NO_RESULTS', `Scholar has 0 pan-cancer results for ${gene}`);
    if (M.length) return out('NO_RELEVANT', 'Medium', 'P2_ONLY_FAMILY_OR_LIST', `only gene-family or other-gene pan-cancer papers — counted as no research on ${gene} (your rule)`);
    return out('NO_RELEVANT', 'Low', 'P4_NO_GENE_SPECIFIC', `no title/snippet shows a pan-cancer analysis of ${gene}`);
  }

  // the whole cell from cached raw inputs (used live AND for re-classification without new requests)
  function classifyCell(gene, code, info, cands, queries, rules, extra) {
    rules = rules || DEFAULT_RULES;
    const ctx = makeCtx(gene, code, info, rules, extra);
    const pan = code === 'PAN';
    const papers = dedupe(cands.map(candidateToPaper)).map(p => {
      const s = pan ? scorePanPaper(p, ctx) : scorePaper(p, ctx);
      return {
        key: paperKey(p), title: p.title, year: p.year || '', journal: p.journal || '', pmid: p.pmid || '', doi: p.doi || '',
        url: p.url || '', scholarUrl: p.scholarUrl || '', level: p.level, via: p.via, fetch: p.fetch || [],
        snippet: (p.snippet || '').slice(0, 400), label: s.label, why: s.why, score: s.score, signals: s.signals,
        excerpt: s.excerpt || (p.snippet || '').slice(0, 300), trace: s.trace, excluded: s.excluded
      };
    });
    const order = { DIRECT: 0, SUPPORTING: 1, MENTION: 2, UNDETERMINED: 3, NOT_RELEVANT: 4 };
    papers.sort((a, b) => (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || order[a.label] - order[b.label] || (b.score - a.score));
    const cell = pan ? aggregatePan(gene, papers, queries) : aggregateCell(gene, code, papers, queries, rules);
    return { ...cell, papers, queries, mode: rules.verify && rules.verify.enabled ? 'verified' : 'scholar' };
  }

  const API = { scorePaper, scorePanPaper, aggregateCell, aggregatePan, familyOf, classifyCell, candidateToPaper, dedupe, makeCtx, sentences };
  if (isNode) module.exports = API;
  else root.GPC_PAPER = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
