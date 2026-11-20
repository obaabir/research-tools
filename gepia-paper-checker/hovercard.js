// Shared UI: status vocabulary, evidence rendering and the hover popup.
// Popup: appears after ~150 ms, flips at viewport edges, stays open while the pointer is inside,
// click (or Space/Enter on a focused cell) pins it, Esc closes it, focusable for keyboard users.
(function (root) {
  const I = (n, s) => root.GX_ICON ? root.GX_ICON(n, s) : '';
  const LABEL = {
    RESEARCH_FOUND: 'Research found',
    MENTION_ONLY: 'Mention only',
    NO_RELEVANT: 'No relevant research',
    UNCLEAR: 'Unclear — needs review'
  };
  const LETTER = { RESEARCH_FOUND: 'R', MENTION_ONLY: 'M', NO_RELEVANT: 'N', UNCLEAR: 'U' };
  const FROM_LETTER = { R: 'RESEARCH_FOUND', M: 'MENTION_ONLY', N: 'NO_RELEVANT', U: 'UNCLEAR' };
  const ICON_NAME = { R: 'found', M: 'mention', N: 'none', U: 'unclear', Q: 'queued' };
  const RULE_TEXT = {
    C1_DIRECT_VERIFIED: '≥1 DIRECT paper verified with abstract / keywords / NCBI evidence',
    C2_SUPPORTING: '≥2 SUPPORTING papers',
    C3_DIRECT_SNIPPET: 'DIRECT paper seen in the Scholar title/snippet only',
    C4_MENTION: 'only MENTION papers',
    C5_NO_RESULTS: 'all searches completed with 0 results',
    C6_ALL_NOT_RELEVANT: 'every paper is about another cancer or a look-alike word',
    C7_UNDETERMINED: 'papers could not be judged from the available text',
    C8_SEARCH_INCOMPLETE: 'a search failed or was blocked',
    C9_SINGLE_SUPPORTING: 'only one SUPPORTING paper',
    C10_SIMPLE_MODE: 'simple mode: gene + cancer not shown together'
  };
  const PAPER_LABEL = { DIRECT: 'Direct', SUPPORTING: 'Supporting', MENTION: 'Mention', NOT_RELEVANT: 'Not relevant', UNDETERMINED: 'Undetermined' };
  const CONF = { High: 'H', Medium: 'M', Low: 'L' };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const effective = res => (res && res.override && res.override.cls) || (res && res.cls);
  const scholarSearchUrl = q => 'https://scholar.google.com/scholar?hl=en&as_sdt=0%2C5&q=' + encodeURIComponent(q);
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

  // idx value = class letter + confidence letter + '*' if overridden, e.g. "RH", "UL*"
  const idxValue = res => LETTER[effective(res)] + (CONF[res.confidence] || '-') + (res.override ? '*' : '');
  const parseIdx = v => ({ letter: v[0], conf: v[1] && v[1] !== '*' && v[1] !== '-' ? v[1] : '', over: v.includes('*') });

  function confHTML(c) { return c ? `<span class="gx-conf" data-c="${c}" title="Confidence: ${{ H: 'High', M: 'Medium', L: 'Low' }[c]}"><i></i><i></i><i></i></span>` : ''; }
  function badge(letter, conf, over) {
    if (letter === 'Q') return `<span class="gx-badge">${I('queued', 13)}Queued</span>`;
    return `<span class="gx-badge gx-st-${letter}">${I(ICON_NAME[letter], 13)}${esc(LABEL[FROM_LETTER[letter]])}${confHTML(conf)}${over ? ' ✎' : ''}</span>`;
  }

  function mark(text, words) {
    let t = esc(text);
    (words || []).filter(Boolean).forEach(w => {
      const e = esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp('(^|[^A-Za-z0-9-])(' + e + ')(?![A-Za-z0-9])', 'g'), '$1<mark class="gx-hl">$2</mark>');
    });
    return t;
  }
  const chipClass = s => /Gene in title|In keywords|In MeSH|Gene-linked|Gene-centric|Variant|Finding/.test(s) ? 'good'
    : /List context|Full text only|Snippet only/.test(s) ? 'warn' : /Retracted|Wrong cancer|Ambiguous|Animal/.test(s) ? 'bad' : '';

  function paperHTML(p, gene, opts) {
    const links = [];
    const src = p.scholarUrl || p.url;
    if (safeUrl(src) && !/pubmed\.ncbi\.nlm\.nih\.gov/.test(src)) links.push(`<a href="${esc(src)}" target="_blank" rel="noopener">Paper ${I('external', 12)}</a>`);
    if (p.pmid) links.push(`<a href="https://pubmed.ncbi.nlm.nih.gov/${esc(p.pmid)}/" target="_blank" rel="noopener">PubMed ${I('external', 12)}</a>`);
    if (p.doi) links.push(`<a href="https://doi.org/${esc(p.doi)}" target="_blank" rel="noopener">DOI ${I('external', 12)}</a>`);
    links.push(`<a href="${esc(scholarSearchUrl('"' + (p.title || '').slice(0, 200) + '"'))}" target="_blank" rel="noopener">Scholar ${I('external', 12)}</a>`);
    const text = p.excerpt || p.snippet || '';
    const chips = (p.signals || []).filter(s => !/^Cancer:/.test(s)).slice(0, opts && opts.full ? 12 : 5)
      .map(s => `<span class="gx-chip ${chipClass(s)}">${esc(s)}</span>`).join('');
    return `<li class="gxp">
      <div class="gxp-t">${mark(p.title, [gene])}</div>
      <div class="gxp-meta">${esc([p.year, p.journal && p.journal.slice(0, 60)].filter(Boolean).join(' · '))}${p.level ? ` · <span title="evidence used">${p.level === 'abstract' ? 'PubMed abstract' : p.level === 'journal' ? 'journal page' : 'Scholar snippet'}</span>` : ''}${p.excluded ? ' · <b class="gx-bad">retracted — not counted</b>' : ''}</div>
      ${text ? `<div class="gxp-s${opts && opts.full ? '' : ' clamp'}">${mark(text, [gene])}</div>` : ''}
      ${chips ? `<div class="gxp-chips">${chips}</div>` : ''}
      <div class="gxp-why">${esc(PAPER_LABEL[p.label] || p.label)} — ${esc(p.why || '')}</div>
      <div class="gxp-links">${links.join('')}</div></li>`;
  }

  function resultHTML(res, opts) {
    opts = opts || {};
    const max = opts.max || 5;
    const eff = effective(res);
    const L = LETTER[eff];
    const conf = CONF[res.confidence] || '';
    let h = `<div class="gxc-h"><span class="gxc-title"><b class="gx-mono">${esc(res.gene)}</b> × <b>${esc(res.cancer)}</b></span>${badge(L, conf, !!res.override)}</div>`;
    if (res.override) h += `<div class="gxc-ov">✎ Your decision — automatic result was “${esc(LABEL[res.cls])}”${res.override.note ? ': ' + esc(res.override.note) : ''}</div>`;
    const c = res.counts;
    if (c) h += `<div class="gxc-counts"><span><b>${c.direct}</b> direct</span><span><b>${c.supporting}</b> supporting</span><span><b>${c.mention}</b> mention</span><span><b>${c.undetermined}</b> undetermined</span><span><b>${c.examined}</b> examined</span></div>`;
    h += `<div class="gxc-why">${esc(res.reason || '')}</div>`;

    if (res.papers) {
      const counted = res.papers.filter(p => !p.excluded);
      const direct = counted.filter(p => p.label === 'DIRECT' || p.label === 'SUPPORTING');
      const mention = counted.filter(p => p.label === 'MENTION');
      const other = res.papers.filter(p => p.excluded || p.label === 'UNDETERMINED' || p.label === 'NOT_RELEVANT');
      const sec = (title, list, empty) => `<div class="gxc-sec"><div class="gxc-sec-h">${title} <span>${list.length}</span></div>` +
        (list.length ? `<ol class="gxc-list">${list.slice(0, max).map(p => paperHTML(p, res.gene, opts)).join('')}</ol>` +
          (list.length > max ? `<div class="gxc-more">+ ${list.length - max} more in the detail panel</div>` : '') : `<div class="gxc-empty">${empty}</div>`) + '</div>';
      if (L === 'N' && !counted.length) {
        h += `<div class="gxc-sec"><div class="gxc-sec-h">Proof the search happened</div><div class="gxc-empty">${(res.queries || []).length} search(es) run, ${res.papers.length} result(s) examined.</div></div>`;
      } else {
        h += sec('Direct research papers', direct, 'No direct research paper found.');
        h += sec('Mention-only papers', mention, 'No mention-only paper.');
        if (opts.full && other.length) h += sec('Not relevant / undetermined / retracted', other, '');
        else if (other.length) h += `<div class="gxc-more">${other.length} other paper(s) not relevant or undetermined — open the detail panel.</div>`;
      }
    } else if (res.evidence) {                                    // results saved by version 3
      h += `<ol class="gxc-list">${res.evidence.slice(0, max).map(e => paperHTML({ title: e.t, year: e.y, url: e.url, excerpt: e.s, label: e.kind, why: e.why }, res.gene, opts)).join('')}</ol>`;
    }
    h += `<div class="gxc-q"><div class="gxc-sec-h">Searches</div>` + (res.queries || []).map(q =>
      `<div><a href="${esc(q.kind === 'pubmed' ? 'https://pubmed.ncbi.nlm.nih.gov/?term=' + encodeURIComponent(q.q) : scholarSearchUrl(q.q))}" target="_blank" rel="noopener">${q.kind === 'pubmed' ? 'PubMed' : 'Scholar'}: ${esc(q.q.length > 110 ? q.q.slice(0, 110) + '…' : q.q)}</a> → ` +
      (q.status === 'ok' ? `${q.count} results${q.inferred ? ' (inferred, no request)' : ''}` : `<b>${esc(q.status)}</b>${q.error ? ' — ' + esc(q.error) : ''}`) + '</div>').join('') + '</div>';
    h += `<details class="gxc-trace"${opts.full ? ' open' : ''}><summary>Why this label?</summary><div class="gxc-rule"><b>${esc(res.rule)}</b> — ${esc(RULE_TEXT[res.rule] || '')} · confidence ${esc(res.confidence || '—')}</div>` +
         `<ol>${(res.trace || []).map(t => `<li>${esc(t)}</li>`).join('')}</ol></details>`;
    if (res.checkedAt) h += `<div class="gxc-at">Checked ${esc(res.checkedAt.slice(0, 16).replace('T', ' '))}${res.mode === 'verified' ? ' · verified with PubMed/journal pages' : ' · Google Scholar only'}</div>`;
    return h;
  }

  // ---------------- popup ----------------
  function attachHover(container, selector, getHTML) {
    let card = document.getElementById('gpch-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'gpch-card';
      card.className = 'gx-glass';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-label', 'Evidence');
      card.tabIndex = -1;
      card.hidden = true;
      document.body.appendChild(card);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !card.hidden) { card.hidden = true; card.dataset.pinned = ''; } });
      document.addEventListener('mousedown', e => { if (!card.hidden && card.dataset.pinned && !card.contains(e.target) && !e.target.closest('[data-k]')) { card.hidden = true; card.dataset.pinned = ''; } });
    }
    let showT = null, hideT = null;
    const place = el => {
      const r = el.getBoundingClientRect();
      const w = Math.min(500, window.innerWidth - 24);
      card.style.width = w + 'px';
      card.style.maxHeight = Math.min(560, window.innerHeight - 24) + 'px';
      let left = r.left;
      if (left + w > window.innerWidth - 12) left = Math.max(12, r.right - w);       // flip horizontally
      let top = r.bottom + 8;
      const ch = card.offsetHeight;
      if (top + ch > window.innerHeight - 12) top = Math.max(12, r.top - ch - 8);   // flip above
      card.style.left = left + 'px';
      card.style.top = top + 'px';
    };
    const open = async (el, pin) => {
      const html = await getHTML(el);
      if (!html) return;
      card.innerHTML = (pin ? `<button class="gxc-close" aria-label="Close">${I('x', 14)}</button>` : '') + html;
      card.hidden = false;
      card.dataset.pinned = pin ? '1' : '';
      card.dataset.for = el.dataset.k || '';
      const theme = document.documentElement.dataset.theme || (document.body && document.body.dataset.theme) || '';
      if (theme) card.dataset.theme = theme;
      place(el);
      const btn = card.querySelector('.gxc-close');
      if (btn) btn.onclick = () => { card.hidden = true; card.dataset.pinned = ''; };
    };
    const hide = () => { if (card.dataset.pinned) return; hideT = setTimeout(() => { card.hidden = true; }, 220); };
    card.addEventListener('mouseenter', () => clearTimeout(hideT));
    card.addEventListener('mouseleave', hide);
    container.addEventListener('mouseover', e => {
      const el = e.target.closest(selector);
      if (!el || !container.contains(el) || card.dataset.pinned) return;
      clearTimeout(hideT); clearTimeout(showT);
      if (!card.hidden && card.dataset.for === el.dataset.k) return;
      showT = setTimeout(() => open(el, false), 150);
    });
    container.addEventListener('mouseout', e => {
      const el = e.target.closest(selector);
      if (!el) return;
      if (e.relatedTarget && (el.contains(e.relatedTarget) || card.contains(e.relatedTarget))) return;
      clearTimeout(showT);
      hide();
    });
    return {
      pin: el => { clearTimeout(showT); return open(el, true).then(() => card.focus({ preventScroll: true })); },
      hide: () => { card.hidden = true; card.dataset.pinned = ''; },
      card
    };
  }

  root.GPC_UI = { LABEL, LETTER, FROM_LETTER, ICON_NAME, RULE_TEXT, esc, effective, resultHTML, paperHTML, attachHover,
                  scholarSearchUrl, badge, confHTML, idxValue, parseIdx, mark };
})(typeof globalThis !== 'undefined' ? globalThis : this);
