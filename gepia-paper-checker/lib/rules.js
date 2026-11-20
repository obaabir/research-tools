// ============================================================================
//  ALL classification rules and search settings live here (one place).
//  Edit this file to tune the tool; nothing else needs to change.
//  Loaded by the dashboard, the GEPIA page and the offline tests.
// ============================================================================
(function (root) {
  const RULES = {
    version: 5,

    // ================= MODE =================
    // 'pancancer' (default): one Scholar search per gene:  "X" ("pan-cancer" OR "pancancer" OR "pan cancer")
    //    ✅ = a pan-cancer analysis OF gene X exists  -> gene X is excluded
    //    ❌ = no X-specific pan-cancer paper           -> gene X is new (keep it)
    // 'cancer': the older gene × specific-cancer check (e.g. X in COAD).
    mode: 'pancancer',
    pancancer: {
      // Your rule: these two kinds of papers do NOT count as research on X (they go to ❌ No research).
      familyCountsAsResearch: false,   // "Pan-cancer analysis of ARMCX genes" when X = ARMCX7P
      listCountsAsResearch: false      // pan-cancer paper about another gene, X only inside a list
    },

    // ================= SOURCES =================
    // Default: Google Scholar ONLY (title + snippet + year + link).
    // Optional verification (Dashboard → Settings → "Also verify with PubMed / journal pages"):
    //   NCBI E-utilities (abstract, MeSH, keywords, publication type, retraction, Gene↔PubMed links)
    //   and public journal landing pages (citation_abstract / citation_keywords meta tags).
    verify: {
      enabled: false,            // false = Google Scholar only
      ncbi: true,                // PubMed abstracts / MeSH / keywords / retractions (when verify.enabled)
      journalPages: true,        // read the paper's own page when it is not in PubMed (when verify.enabled)
      crossCheck: true,          // PubMed search "SYMBOL[tiab] AND cancer" to catch papers Scholar missed
      crossCheckFirst: true,     // run the cheap PubMed cross-check BEFORE Scholar; verified DIRECT => skip Scholar
      crossCheckMax: 20,         // PubMed results examined per combination
      geneLinks: true,           // NCBI Gene -> PubMed links (once per gene, reused for all 33 cancers)
      apiKey: '',                // optional NCBI API key (10 req/s instead of 3)
      email: '',                 // optional, sent to NCBI as recommended by their usage policy
      tool: 'gepia_paper_checker',
      enrichMaxPerCombo: 12,     // Scholar results resolved/enriched per combination
      journalDelayMinSec: 2,     // per host
      journalDelayMaxSec: 5,
      journalTimeoutSec: 20,
      respectRobots: true
    },

    // ================= PAPER-LEVEL classification (DIRECT / SUPPORTING / MENTION / NOT_RELEVANT / UNDETERMINED) =================
    paper: {
      // Definite DIRECT if any of these holds (see lib/paper.js):
      //   gene in title + cancer; gene in keywords/MeSH + cancer; NCBI Gene-linked + gene in abstract + cancer;
      //   gene >= 2 times in abstract with a gene-centric pattern; variant notation tied to the gene.
      minAbstractMentionsForPattern: 2,
      // additive points (score) for papers that are not definite DIRECT
      weights: { objectiveOrConclusion: 2, resultFinding: 2, fewGenes: 1, geneCentricOnce: 2, geneLinked: 1 },
      directScore: 6,            // score >= this => DIRECT (6 = impossible without a gene-centric pattern or NCBI link)
      supportingScore: 2,        // score >= this (and gene has its own finding) => SUPPORTING
      fewGenesMax: 3,            // <= this many distinct gene symbols in the abstract = "few genes"
      mentionGeneCount: 8,       // >= this many distinct genes in the abstract + gene only in list context => MENTION
      // {G} = the gene (symbol / alias / full name). Case-insensitive except the gene itself.
      geneCentricPatterns: [
        '{G}[\\s-]*(?:gene\\s+)?(?:knockdown|knock-down|silencing|overexpression|over-expression|expression|mutations?|amplification|deletion|loss|fusions?|methylation|polymorphisms?|inhibitors?|inhibition|positive|negative|positivity|mutant|mutated|deficien\\w*|depletion|levels?|protein|mRNA|status|variants?|copy number)\\b',
        '\\b(?:knockdown|silencing|overexpression|over-expression|depletion|inhibition|loss|deletion|ablation|upregulation|up-regulation|downregulation|down-regulation|expression|activation|suppression) of {G}',
        '\\b(?:role|function|roles|functions|effects?|mechanisms?) of {G}',
        '{G} (?:is|was|as|may serve as|could serve as|serves as|acts as|functions as|might be|may be|is a|represents) (?:a |an )?(?:novel |potential |independent |promising |key |critical |important )?(?:prognostic|diagnostic|predictive|therapeutic|oncogen\\w*|tumou?r[- ]suppressor|biomarker|target|marker|driver|regulator)',
        '\\b(?:we|this study|here,? we) (?:investigated|examined|explored|evaluated|found|show(?:ed)?|demonstrated?|identified|report(?:ed)?|characteri[sz]ed)(?: that| the)?(?: role of| expression of| function of| effect of)? {G}',
        '\\b(?:siRNA|shRNA|sgRNA|CRISPR|antibod(?:y|ies)|immunohistochemi\\w*|IHC|western blot\\w*|qRT-PCR|RT-qPCR)[^.;]{0,50}{G}',
        '{G}[-\\s](?:siRNA|shRNA|knockout|KO|deficient|null|overexpressing|transfected)'
      ],
      variantPatterns: [
        '{G}[\\s-]*(?:p\\.)?[ACDEFGHIKLMNPQRSTVWY]\\d{1,4}(?:[ACDEFGHIKLMNPQRSTVWY]|fs|\\*|del)\\b',
        '{G}[^.;]{0,25}\\b(?:c\\.\\d+[ACGT_>+-]|p\\.[A-Z][a-z]{2}\\d+)'
      ],
      findingVerbs: 'associat|correlat|predict|promot|suppress|inhibit|regulat|increas|decreas|elevat|reduc|enhanc|drive|induc|overexpress|upregulat|downregulat|mutat|amplif|prognos|survival|biomarker|target',
      // MENTION phrases (in addition to listPatterns / tablePatterns below)
      mentionPhrases: ['pan-cancer', 'GWAS loci', 'top-ranked genes', 'sequencing panel', 'gene panel', 'screen(?:ing)? (?:identified|revealed)', 'hub genes', 'gene signature', 'DEGs'],
      humanMesh: ['Humans'],
      animalMesh: ['Animals', 'Mice', 'Rats', 'Mice, Nude', 'Mice, Knockout', 'Zebrafish', 'Disease Models, Animal']
    },

    // ================= CELL-LEVEL (Gene x Cancer) =================
    cell: {
      mediumMinSupporting: 2,    // >= this many SUPPORTING papers => RESEARCH FOUND (Medium)
      undeterminedShareUnclear: 0.5  // > this share of examined papers UNDETERMINED (and nothing decisive) => UNCLEAR
    },

    // ---------------- search ----------------
    topN: 10,                    // results read per Scholar query (Scholar shows 10 per page)
    maxQueriesPerCombo: 3,       // symbol+cancer, full name+cancer, aliases+cancer
    useFullNameQuery: true,      // needs the HGNC file (gene full names)
    useAliasQuery: true,         // needs the HGNC file (aliases / previous symbols)
    maxAliasesInQuery: 3,
    minAliasLength: 4,           // shorter aliases are too ambiguous to search
    geneLevelPrecheck: true,     // one "SYMBOL" query per gene; 0 results => symbol+cancer is 0 for every cancer
    cancerSynonymsInQuery: 3,    // how many cancer names go into the OR group of a query
    delayMinSec: 10,             // pause between two Scholar requests (random in [min, max])
    delayMaxSec: 30,
    resultTimeoutSec: 60,        // no answer from the Scholar tab after this -> error (or block, if the tab shows one)
    retriesOnError: 2,           // only for ordinary errors (timeouts); a CAPTCHA/block always stops the run

    // ---------------- snippet-level policy (used when only Scholar's title + snippet is available) ----------------
    // simpleMode true  = "gene not visible in any title/snippet" counts as ❌ No relevant research (fewer ⚠️, less exact)
    // simpleMode false = such cases are ⚠️ Unclear (never forces uncertainty into a label) — recommended for accuracy
    simpleMode: false,
    requireFindingTerm: true,    // snippet-only: a finding term is needed next to the gene
    // Gene named in a paper TITLE (not as part of a list) + cancer visible => the paper is about the gene.
    titleImpliesFinding: true,
    // A finding term in the title also counts for a gene that appears in the snippet.
    titleFindingCountsForSnippet: true,
    // Results exist, but the gene is not visible in any title/snippet (matched only in full text).
    hiddenOnlyAs: 'UNCLEAR',
    // Some results show the gene only in lists/tables, other results hide the gene in full text.
    hiddenWithMentionAs: 'MENTION_ONLY',
    // Gene discussed (not in a list) but this cancer is not visible in title/snippet (e.g. research in another cancer).
    geneWithoutCancerAs: 'UNCLEAR',
    // A snippet fragment naming the gene plus at least this many OTHER gene-like names = a list.
    listMinOtherGenes: 3,
    // For ambiguous symbols: a gene-context word must be within this many characters.
    ambiguousContextWindow: 40,

    // ---------------- vocabularies (regex fragments, case-insensitive) ----------------
    findingTerms: [
      'express', 'overexpress', 'over-express', 'upregulat', 'up-regulat', 'downregulat', 'down-regulat',
      'mutat', 'mutant', 'alteration', 'amplif', 'deletion', 'copy[- ]number', 'knockdown', 'knock-down',
      'knockout', 'silenc', 'depletion', 'prognos', 'survival', 'biomarker', 'marker', 'therapeutic target',
      'target', 'pathway', 'signal', 'resistan', 'sensitiv', 'promot', 'suppress', 'inhibit', 'regulat',
      'associat', 'correlat', 'oncogen', 'tumou?r suppressor', 'proliferat', 'invasi', 'migrat', 'metasta',
      'methylat', 'diagnos', 'risk', 'role', 'function', 'implicat', 'driv', 'activat', 'apoptosis',
      'growth', 'progression', 'infiltrat', 'elevated', 'increased', 'decreased', 'reduced', 'high', 'low',
      'poor', 'favou?rable', 'hazard', 'fusion', 'rearrange', 'polymorphism', 'variant'
    ],
    // phrases that show the gene is one of many (=> MENTION ONLY, rule M1)
    listPatterns: [
      '\\bgenes?,?\\s+(?:such as|including|like|e\\.g\\.)',
      '\\bsuch as\\b', '\\bincluding\\b', '\\be\\.g\\.', '\\bamong (?:them|which|these)\\b',
      '\\bsignatures?\\b', '\\bpanels?\\b', '\\bgene sets?\\b', '\\bhub genes?\\b', '\\bkey genes\\b',
      '\\bcandidate genes\\b', '\\bDEGs\\b', '\\bdifferentially expressed genes\\b', '\\b\\d+-gene\\b',
      '\\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d+)\\s+(?:hub |key |candidate |prognostic |core |differentially expressed )?genes\\b',
      '\\b(?:screen|screening) (?:identified|revealed)\\b'
    ],
    // table / supplementary context (=> MENTION ONLY, rule M2)
    tablePatterns: [
      '\\bTable\\s*S?\\d', '\\bSupplementa', '\\bSuppl\\.', '\\bFig(?:ure)?\\.?\\s*S\\d', '\\bAppendix\\b',
      '\\bAdditional file\\b', '\\bsupporting information\\b'
    ],
    // words that show an ambiguous symbol (MET, SET, KIT …) really means the gene
    geneContextWords: [
      'gene', 'genes', 'expression', 'expressed', 'overexpression', 'protein', 'mRNA', 'mutation', 'mutations',
      'mutant', 'amplification', 'amplified', 'receptor', 'knockdown', 'inhibitor', 'inhibitors', 'signaling',
      'signalling', 'pathway', 'kinase', 'oncogene', 'proto-oncogene', 'fusion', 'exon', 'transcript', 'locus'
    ],
    // symbols that are also ordinary words/abbreviations => need gene context or the full gene name
    ambiguousSymbols: [
      'MET', 'SET', 'KIT', 'REST', 'CAT', 'MAX', 'ATM', 'CAD', 'CAP', 'CAR', 'FAT', 'FAST', 'IMPACT', 'MAL',
      'SHE', 'SPIN', 'STAR', 'TANK', 'TOP', 'WAS', 'NOT', 'ACE', 'AGO', 'ARC', 'BAD', 'BID', 'CLOCK', 'COIL',
      'DOCK', 'GAL', 'GC', 'HR', 'JUN', 'MARS', 'NET', 'PAH', 'PC', 'POLE', 'RAN', 'REG', 'RET', 'SDS', 'SON',
      'TEC', 'TH', 'VIP', 'WARS', 'CA', 'CS', 'AR', 'ER', 'PR', 'TG', 'PI', 'SI', 'CP', 'APP', 'CAMP', 'HP',
      'GAN', 'MAF', 'MAP', 'PAK', 'PIGS', 'SAFE', 'SET', 'SMS', 'SOS', 'TAP', 'TIP', 'TOR', 'WISP', 'CELL',
      'CLIP', 'DAZ', 'EAR', 'GAS', 'HAND', 'KEY', 'LIMA', 'MASS', 'MICE', 'NHS', 'PEAK', 'POMP', 'RAGE',
      'RIP', 'SAGE', 'SPAM', 'STAT', 'TAU', 'TRAP', 'WNT'
    ],
    // upper-case tokens that are NOT gene names (used when counting genes in a list)
    nonGeneTokens: [
      'DNA', 'RNA', 'MRNA', 'MIRNA', 'LNCRNA', 'CIRCRNA', 'TCGA', 'GEO', 'GTEX', 'GEPIA', 'KEGG', 'GSEA',
      'PPI', 'ROC', 'AUC', 'DFS', 'PFS', 'RFS', 'DSS', 'CRISPR', 'SIRNA', 'SHRNA', 'IHC', 'PCR', 'QPCR', 'QRT',
      'HCC', 'ESCC', 'NSCLC', 'SCLC', 'CRC', 'AML', 'ALL', 'CLL', 'CML', 'TNBC', 'PDAC', 'GBM', 'LGG', 'RCC',
      'CCRCC', 'HNSCC', 'OSCC', 'NPC', 'CNV', 'SNV', 'SNP', 'TMB', 'MSI', 'EMT', 'TME', 'ICB', 'FDA', 'WHO',
      'USA', 'BMI', 'MRI', 'PET', 'CT', 'HIGH', 'LOW', 'AND', 'THE', 'FOR', 'WITH', 'NOT', 'RESULTS', 'METHODS',
      'CONCLUSION', 'BACKGROUND', 'OBJECTIVE', 'PURPOSE', 'TPM', 'FPKM', 'GSE', 'CIBERSORT', 'ESTIMATE',
      'LASSO', 'COX', 'HPA', 'CCLE', 'GDSC', 'UALCAN', 'TIMER', 'CPTAC', 'ICGC', 'SEER', 'GWAS', 'WGCNA',
      'MRNAS', 'GENES', 'DEGS', 'III', 'IV', 'VI', 'II'
    ]
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = RULES;
  else root.GPC_RULES = RULES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
