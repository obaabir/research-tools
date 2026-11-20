// ============================================================================
//  Classification of one Gene x Cancer combination from Google Scholar results.
//  Evidence = title + ~2-line snippet + year + link ONLY (Scholar shows no abstracts).
//  Pure functions: no browser APIs, so they run in the extension AND in the offline tests.
//
//  Result classes:
//    RESEARCH_FOUND  gene (or alias/full name) + cancer + a finding term in one result, gene not just listed
//    MENTION_ONLY    gene only appears in lists / panels / signatures / tables
//    NO_RELEVANT     every search completed and returned 0 results for gene + cancer
//    UNCLEAR         snippets too short/ambiguous, or a search could not be completed
//  Rule ids stored with each result:
//    R1_TITLE, R2_SNIPPET_FINDING, M1_LIST, M2_TABLE, N1_ZERO_RESULTS, N2_GENE_ZERO,
//    N3_NOT_IN_TITLE_SNIPPET, N4_OTHER_CONTEXT (simple mode),
//    U0_SEARCH_INCOMPLETE, U1_NO_FINDING, U2_CANCER_NOT_VISIBLE, U3_HIDDEN_MATCH (strict mode), U4_UNPARSED
// ============================================================================
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const DEFAULT_RULES = isNode ? require('./rules.js') : root.GPC_RULES;
  const CANCERS = isNode ? require('./cancers.js') : root.GPC_CANCERS;

  const CLASSES = ['RESEARCH_FOUND', 'MENTION_ONLY', 'NO_RELEVANT', 'UNCLEAR'];
  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // --- compiled vocabularies (cached per rules object) ---
  const compiled = new WeakMap();
  function C(rules) {
    let c = compiled.get(rules);
    if (c) return c;
    c = {
      finding: new RegExp('\\b(?:' + rules.findingTerms.join('|') + ')', 'i'),
      list: rules.listPatterns.map(p => new RegExp(p, 'i')),
      table: rules.tablePatterns.map(p => new RegExp(p, 'i')),
      ctx: new RegExp('\\b(?:' + rules.geneContextWords.map(escRe).join('|') + ')\\b', 'i'),
      ambiguous: new Set(rules.ambiguousSymbols),
      nonGene: new Set(rules.nonGeneTokens.map(s => s.toUpperCase())),
      geneLike: /\b[A-Z][A-Za-z0-9]*\d[A-Za-z0-9]*(?:-[A-Z0-9]+)*\b|\b[A-Z]{3,}\d*[A-Z]?\b/g
    };
    compiled.set(rules, c);
    return c;
  }

  // Exact-case symbol with word boundaries.
  // IGF2 does NOT match IGF2BP2, IGF2R, INS-IGF2 or the separate lncRNA genes IGF2-AS/-IT1/-DT/-OT/-OS.
  // "c-MET", "c-KIT", "v-SRC" also count as the gene.
  function symbolRegex(sym) {
    return new RegExp('(^|[^A-Za-z0-9-]|(?:^|[^A-Za-z0-9])[cv]-)(' + escRe(sym) + ')(?![A-Za-z0-9]|-(?:AS|IT|DT|OT|OS)\\d*(?![A-Za-z]))', 'g');
  }
  // Multi-word name, case-insensitive, hyphen/space flexible ("insulin-like" == "insulin like").
  function phraseRegex(p) {
    const body = String(p).trim().split(/[\s-]+/).map(escRe).join('[\\s\\-]+');
    return new RegExp('(^|[^A-Za-z0-9])(' + body + ')(?![A-Za-z0-9])', 'gi');
  }

  // Which aliases are safe to search/match (needs the HGNC file; filtered there too).
  function usableAliases(gene, info, rules) {
    rules = rules || DEFAULT_RULES;
    const amb = C(rules).ambiguous;
    return ((info && info.aliases) || [])
      .filter(a => a && a !== gene && a.length >= rules.minAliasLength && !amb.has(a))
      .slice(0, rules.maxAliasesInQuery);
  }

  // All the ways the gene may be written: symbol, full name, aliases.
  function geneMatchers(gene, info, rules) {
    rules = rules || DEFAULT_RULES;
    const c = C(rules);
    const list = [{ label: gene, kind: 'symbol', re: symbolRegex(gene), ambiguous: c.ambiguous.has(gene) }];
    if (info && info.name && info.name.trim().split(/\s+/).length >= 2) {
      list.push({ label: info.name, kind: 'name', re: phraseRegex(info.name), ambiguous: false });
    }
    usableAliases(gene, info, rules).forEach(a =>
      list.push({ label: a, kind: 'alias', re: symbolRegex(a), ambiguous: false }));
    return list;
  }

  // Find gene occurrences in one text fragment. Ambiguous symbols need gene context or the full name nearby.
  function findGene(text, matchers, itemText, rules) {
    const c = C(rules);
    const out = [];
    for (const m of matchers) {
      m.re.lastIndex = 0;
      let hit;
      while ((hit = m.re.exec(text))) {
        const start = hit.index + hit[1].length;
        if (m.ambiguous) {
          const w = rules.ambiguousContextWindow;
          const around = text.slice(Math.max(0, start - w), start + hit[2].length + w);
          const nameNearby = matchers.some(x => x.kind === 'name' && (x.re.lastIndex = 0, x.re.test(itemText)));
          const cPrefix = /[cv]-$/i.test(text.slice(Math.max(0, start - 2), start));
          // written next to another gene symbol ("KRAS and MET", "EGFR/MET", "ALK, MET") = biology context
          const before = text.slice(Math.max(0, start - 30), start), after = text.slice(start + hit[2].length, start + hit[2].length + 30);
          const neighbour = /\b[A-Z][A-Z0-9-]*\d[A-Z0-9-]*\s*(?:,|\/|and|or|&)\s*$|\b[A-Z]{3,}\d*\s*(?:,|\/|and|or|&)\s*$/.test(before) ||
                            /^\s*(?:,|\/|and|or|&)\s*(?:[A-Z][A-Z0-9-]*\d|[A-Z]{3,})/.test(after);
          if (!(c.ctx.test(around) || nameNearby || cPrefix || neighbour)) continue;
        }
        out.push({ label: m.label, kind: m.kind, index: start, len: hit[2].length });
      }
    }
    return out;
  }

  function cancerMatcher(code) {
    const cfg = CANCERS[code];
    if (!cfg) throw new Error('Unknown cancer code: ' + code);
    const res = cfg.synonyms.map(s => ({ s, re: phraseRegex(s) }));
    const codeRe = cfg.codeSafe ? new RegExp('(^|[^A-Za-z0-9])(' + escRe(code) + ')(?![A-Za-z0-9])') : null;
    return text => {
      for (const { s, re } of res) { re.lastIndex = 0; if (re.test(text)) return s; }
      if (codeRe && codeRe.test(text)) return code;
      return null;
    };
  }

  // Split a snippet into sentence-like fragments ("…" separates Scholar excerpts).
  function fragments(snippet) {
    return String(snippet || '')
      .split(/\s*(?:…|\.\.\.)\s*|(?<=[a-z0-9)\]%])\.\s+(?=[A-Z(])|;\s+|\s*\[(?:Conclusions?|Results?|Methods?|Background|Objectives?|Purpose|Aims?)\]\s*/i)
      .map(s => s.trim()).filter(s => s.length > 0);
  }

  // Is this fragment a list / table context for the gene?  Returns {rule, why} or null.
  function listContext(text, matchers, rules) {
    const c = C(rules);
    for (const re of c.table) { const m = text.match(re); if (m) return { rule: 'M2_TABLE', why: `table/supplementary context ("${m[0]}")` }; }
    for (const re of c.list) { const m = text.match(re); if (m) return { rule: 'M1_LIST', why: `list context ("${m[0]}")` }; }
    const own = new Set(matchers.map(m => m.label.toUpperCase()));
    const others = new Set();
    (text.match(c.geneLike) || []).forEach(tok => {
      const u = tok.toUpperCase();
      if (!own.has(u) && !c.nonGene.has(u) && !CANCERS[u]) others.add(tok);
    });
    if (others.size >= rules.listMinOtherGenes) {
      return { rule: 'M1_LIST', why: `listed with ${others.size} other genes (${[...others].slice(0, 4).join(', ')}${others.size > 4 ? ', …' : ''})` };
    }
    return null;
  }

  const RANK = { RESEARCH: 4, AMBIGUOUS: 3, OTHER: 2, MENTION: 1, HIDDEN: 0 };

  // Judge ONE Scholar result for this gene x cancer.
  function classifyItem(item, matchers, cancerOf, rules) {
    rules = rules || DEFAULT_RULES;
    const c = C(rules);
    const title = item.t || '', snip = item.s || '';
    const itemText = title + ' \n ' + snip;
    const cancerTerm = cancerOf(itemText);
    const titleFinding = (title.match(c.finding) || [])[0] || null;
    const frs = [{ where: 'title', text: title }, ...fragments(snip).map(text => ({ where: 'snippet', text }))];

    let best = { kind: 'HIDDEN', why: 'gene not visible in title or snippet (matched only in the full text)' };
    for (const fr of frs) {
      const occ = findGene(fr.text, matchers, itemText, rules);
      if (!occ.length) continue;
      const list = listContext(fr.text, matchers, rules);
      let finding = (fr.text.match(c.finding) || [])[0] || null;
      if (!finding && fr.where === 'title' && rules.titleImpliesFinding) finding = '(gene named in the title)';
      if (!finding && fr.where === 'snippet' && rules.titleFindingCountsForSnippet && titleFinding) finding = titleFinding + ' (title)';

      let j;
      if (list) j = { kind: 'MENTION', rule: list.rule, why: list.why };
      else if (!cancerTerm) j = { kind: 'OTHER', rule: 'U2_CANCER_NOT_VISIBLE', why: 'gene discussed, but this cancer is not visible in title/snippet' };
      else if (finding) j = { kind: 'RESEARCH', rule: fr.where === 'title' ? 'R1_TITLE' : 'R2_SNIPPET_FINDING',
                              why: `${occ[0].label} + "${cancerTerm}" + finding "${finding}" in the ${fr.where}` };
      else if (!rules.requireFindingTerm) j = { kind: 'RESEARCH', rule: fr.where === 'title' ? 'R1_TITLE' : 'R2_SNIPPET_FINDING',
                              why: `${occ[0].label} + "${cancerTerm}" together in the ${fr.where} (not in a list)` };
      else j = { kind: 'AMBIGUOUS', rule: 'U1_NO_FINDING', why: 'gene and cancer visible, but no finding term in the snippet' };
      Object.assign(j, { where: fr.where, fragment: fr.text.slice(0, 300), matched: occ[0].label, matchedKind: occ[0].kind,
                         finding: finding || null, cancerTerm: cancerTerm || null });
      if (RANK[j.kind] > RANK[best.kind]) best = j;
      if (best.kind === 'RESEARCH') break;
    }
    return best;
  }

  const itemKey = it => (it.url || '').replace(/[#?].*$/, '').toLowerCase() || (it.t || '').toLowerCase().replace(/\W+/g, ' ').trim();

  // Combine all queries of one combination into a final class.
  // queries: [{ q, kind, status:'ok'|'error'|'blocked', count, items:[{t,s,y,url}], inferred? }]
  function classifyCombo(gene, code, info, queries, rules) {
    rules = rules || DEFAULT_RULES;
    const matchers = geneMatchers(gene, info, rules);
    const cancerOf = cancerMatcher(code);

    const seen = new Set(), items = [];
    queries.forEach(q => (q.items || []).slice(0, rules.topN).forEach(it => {
      const k = itemKey(it);
      if (k && !seen.has(k)) { seen.add(k); items.push({ ...it, q: q.q }); }
    }));
    const judged = items.map(it => ({ it, j: classifyItem(it, matchers, cancerOf, rules) }));
    const by = kind => judged.filter(x => x.j.kind === kind);
    const ev = arr => arr.slice(0, 5).map(({ it, j }) => ({
      t: it.t, s: it.s, y: it.y || '', url: it.url || '', q: it.q,
      kind: j.kind, rule: j.rule || null, why: j.why, where: j.where || null, fragment: j.fragment || null,
      matched: j.matched || null, finding: j.finding || null, cancerTerm: j.cancerTerm || null
    }));
    const failed = queries.filter(q => q.status !== 'ok');
    const counts = queries.map(q => ({ q: q.q, kind: q.kind, status: q.status, count: q.count, inferred: q.inferred || null, error: q.error || null }));
    const out = (cls, rule, reason, evidence) => ({
      gene, cancer: code, cls, rule, reason, evidence: evidence || [], queries: counts,
      stats: { results: items.length, research: by('RESEARCH').length, mention: by('MENTION').length,
               unclear: by('AMBIGUOUS').length + by('OTHER').length, hidden: by('HIDDEN').length }
    });
    // apply a configurable outcome; rule id follows the class actually given
    const pick = (setting, rules2, reason, evidence) => {
      const cls = CLASSES.includes(setting) ? setting : 'UNCLEAR';
      return out(cls, rules2[cls] || rules2.UNCLEAR, reason, evidence);
    };
    const HID = { UNCLEAR: 'U3_HIDDEN_MATCH', NO_RELEVANT: 'N3_NOT_IN_TITLE_SNIPPET', MENTION_ONLY: 'M3_HIDDEN_MATCH' };
    const OTH = { UNCLEAR: 'U2_CANCER_NOT_VISIBLE', NO_RELEVANT: 'N4_OTHER_CONTEXT', MENTION_ONLY: 'M4_OTHER_CONTEXT' };

    const research = by('RESEARCH');
    if (research.length) return out('RESEARCH_FOUND', research[0].j.rule, research[0].j.why, ev(research.concat(by('MENTION'))));

    if (failed.length) {
      return out('UNCLEAR', 'U0_SEARCH_INCOMPLETE',
        `search not completed (${failed.map(f => f.status + (f.error ? ': ' + f.error : '')).join('; ')}) — never treated as "no research"`,
        ev(judged.filter(x => x.j.kind !== 'HIDDEN')));
    }
    const total = queries.reduce((n, q) => n + (q.count || 0), 0);
    if (total === 0) {
      const inferred = queries.find(q => q.inferred);
      return out('NO_RELEVANT', inferred ? 'N2_GENE_ZERO' : 'N1_ZERO_RESULTS',
        inferred ? inferred.inferred : `all ${queries.length} Scholar search(es) for this gene + cancer returned 0 results`, []);
    }
    if (!items.length) return out('UNCLEAR', 'U4_UNPARSED', 'Scholar reported results but none could be read', []);

    const amb = by('AMBIGUOUS'), oth = by('OTHER'), men = by('MENTION'), hid = by('HIDDEN');
    if (amb.length) return out('UNCLEAR', 'U1_NO_FINDING', amb[0].j.why, ev(amb.concat(oth, men)));
    // strict mode: "gene discussed, cancer not visible" stays undecided even if lists exist elsewhere
    if (oth.length && rules.geneWithoutCancerAs === 'UNCLEAR') {
      return pick('UNCLEAR', OTH, oth[0].j.why, ev(oth.concat(men)));
    }
    if (men.length) {
      const note = hid.length ? ` (${hid.length} other result(s) do not show the gene in title/snippet)` : '';
      if (!hid.length || rules.hiddenWithMentionAs === 'MENTION_ONLY') {
        return out('MENTION_ONLY', men[0].j.rule, men[0].j.why + note, ev(men.concat(oth)));
      }
      return pick(rules.hiddenWithMentionAs, HID, men[0].j.why + note, ev(men));
    }
    if (oth.length) {
      return pick(rules.geneWithoutCancerAs, OTH,
        `gene appears in title/snippet, but not together with this cancer (${oth[0].j.why})`, ev(oth));
    }
    return pick(rules.hiddenOnlyAs, HID,
      `${hid.length} Scholar result(s) found, but none shows the gene with this cancer in its title or snippet`, ev(hid));
  }

  // distinct gene-like symbols in a text (HGNC symbol set when loaded, otherwise a shape heuristic)
  function countGenes(text, matchers, rules, hgncSet) {
    const c = C(rules || DEFAULT_RULES);
    const own = new Set(matchers.map(m => m.label.toUpperCase()));
    const found = new Set();
    const toks = hgncSet ? (String(text).match(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\b/g) || []) : (String(text).match(c.geneLike) || []);
    toks.forEach(t => {
      const u = t.toUpperCase();
      if (own.has(u) || c.nonGene.has(u) || CANCERS[u]) return;
      if (hgncSet && !hgncSet.has(t)) return;
      found.add(t);
    });
    return found.size + 1;   // + the target gene itself
  }

  const API = { CLASSES, symbolRegex, phraseRegex, usableAliases, geneMatchers, cancerMatcher, fragments,
                listContext, classifyItem, classifyCombo, findGene: (t, m, it, r) => findGene(t, m, it, r || DEFAULT_RULES), countGenes };
  if (isNode) module.exports = API;
  else root.GPC_CLASSIFY = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
