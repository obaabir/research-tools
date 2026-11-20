# Dry run — 20 Gene × Cancer combinations

Scholar pages captured live 2026-11-20, one at a time (≥10 s apart, no CAPTCHA). Mode B also used live NCBI E-utilities and journal pages (robots.txt respected; 0 NCBI + 0 journal requests this run, rest from cache).

## Distribution

| Label | A: Scholar only (default) | B: Scholar + PubMed/journal verify |
|---|---|---|
| Mention only | 1 | 2 |
| No relevant research | 2 | 2 |
| Research found (High) | 0 | 11 |
| Research found (Medium) | 11 | 0 |
| Unclear | 6 | 5 |

## Per combination

| Gene | Cancer | A: label (conf) · rule · d/s/m/u | B: label (conf) · rule · d/s/m/u |
|---|---|---|---|
| IGF2 | ACC | Research found (Medium) · C3_DIRECT_SNIPPET · 7/0/0/3 | Research found (High) · C1_DIRECT_VERIFIED · 6/4/10/0 |
| IGF2 | LIHC | Research found (Medium) · C3_DIRECT_SNIPPET · 9/0/0/1 | Research found (High) · C1_DIRECT_VERIFIED · 7/2/8/3 |
| CEACAM6 | PAAD | Research found (Medium) · C3_DIRECT_SNIPPET · 10/0/0/0 | Research found (High) · C1_DIRECT_VERIFIED · 14/2/1/3 |
| CEACAM6 | ACC | Unclear (Low) · C9_SINGLE_SUPPORTING · 0/1/0/9 | Unclear (Low) · C9_SINGLE_SUPPORTING · 0/1/0/7 |
| MMP7 | LUAD | Research found (Medium) · C3_DIRECT_SNIPPET · 6/0/0/4 | Research found (High) · C1_DIRECT_VERIFIED · 3/3/14/0 |
| LCN2 | BRCA | Research found (Medium) · C3_DIRECT_SNIPPET · 4/1/0/5 | Research found (High) · C1_DIRECT_VERIFIED · 9/1/7/3 |
| DPEP1 | COAD | Research found (Medium) · C3_DIRECT_SNIPPET · 9/1/0/0 | Research found (High) · C1_DIRECT_VERIFIED · 9/3/8/0 |
| EIF5AP4 | SKCM | Research found (Medium) · C2_SUPPORTING · 0/2/0/0 | Research found (High) · C1_DIRECT_VERIFIED · 2/0/0/0 |
| EIF5AP4 | ACC | No relevant research (High) · C5_NO_RESULTS · 0/0/0/0 | No relevant research (High) · C5_NO_RESULTS · 0/0/0/0 |
| ARMCX7P | KIRP | Research found (Medium) · C3_DIRECT_SNIPPET · 1/0/0/0 | Research found (High) · C1_DIRECT_VERIFIED · 1/0/0/0 |
| ARMCX7P | ACC | Unclear (Low) · C7_UNDETERMINED · 0/0/0/2 | Unclear (Low) · C7_UNDETERMINED · 0/0/0/1 |
| HNRNPCP2 | ACC | Unclear (Low) · C7_UNDETERMINED · 0/0/0/1 | Unclear (Low) · C7_UNDETERMINED · 0/0/0/1 |
| RPS2P55 | ACC | No relevant research (High) · C5_NO_RESULTS · 0/0/0/0 | No relevant research (High) · C5_NO_RESULTS · 0/0/0/0 |
| MET | LUAD | Research found (Medium) · C3_DIRECT_SNIPPET · 6/0/0/2 | Research found (High) · C1_DIRECT_VERIFIED · 15/0/3/1 |
| MET | THYM | Mention only (Low) · C4_MENTION · 0/0/1/8 | Mention only (Medium) · C4_MENTION · 0/0/3/4 |
| KIT | TGCT | Research found (Medium) · C3_DIRECT_SNIPPET · 6/0/0/4 | Research found (High) · C1_DIRECT_VERIFIED · 2/2/7/0 |
| SET | ACC | Unclear (Low) · C7_UNDETERMINED · 0/0/0/10 | Unclear (Low) · C7_UNDETERMINED · 0/0/0/7 |
| NPTX2 | ACC | Unclear (Low) · C7_UNDETERMINED · 0/0/0/10 | Mention only (Medium) · C4_MENTION · 0/0/3/7 |
| S100P | PAAD | Research found (Medium) · C3_DIRECT_SNIPPET · 8/0/1/1 | Research found (High) · C1_DIRECT_VERIFIED · 14/1/5/0 |
| HSPB1P1 | ACC | Unclear (Low) · C7_UNDETERMINED · 0/0/0/6 | Unclear (Low) · C7_UNDETERMINED · 0/0/0/5 |

## Spot-check sample (30 papers, mode B, spread over paper labels)

| # | Gene × Cancer | Paper label | Evidence | Title (year) | Signals | Why |
|---|---|---|---|---|---|---|
| 1 | DPEP1 × COAD | DIRECT | abstract | Distinguishing primary from secondary mucinous ovarian tumors: an algorithm using the novel marker DPEP1. (2011) | Gene in title, NCBI Gene-linked | gene in title + cancer |
| 2 | DPEP1 × COAD | SUPPORTING | abstract | Analysis of diagnostic genes and molecular mechanisms of Crohn's disease and colon cancer based on machine lea (2024) | Finding term, Few genes | gene has its own finding but is one of a few genes studied |
| 3 | LCN2 × BRCA | MENTION | abstract | Comprehensive analysis of RNA-5-methylcytosine modification in breast cancer brain metastasis. (2024) | List context | gene is 1 of 11 genes, only in list context |
| 4 | IGF2 × LIHC | UNDETERMINED | abstract | Pro-IGF2-induced hypoglycaemia associated with hepatocellular carcinoma. (2017) | Objective/conclusion sentence | gene and cancer present, but no gene-specific finding |
| 5 | KIT × TGCT | NOT_RELEVANT | abstract | Role of SCF/c-KIT axis in pericyte TNT-guided vessel branching. (2026) | Gene in title, In keywords, Wrong cancer | paper is about a different cancer / disease |
| 6 | DPEP1 × COAD | DIRECT | abstract | DPEP1, expressed in the early stages of colon carcinogenesis, affects cancer cell invasiveness. (2011) | Gene in title, NCBI Gene-linked, Gene-centric finding | gene in title + cancer |
| 7 | IGF2 × ACC | SUPPORTING | abstract | Therapeutic strategies for adrenocortical carcinoma: integrating genomic insights, molecular targeting, and im (2025) | Finding term, Few genes | gene has its own finding but is one of a few genes studied |
| 8 | IGF2 × LIHC | MENTION | abstract | Glucoregulatory factors in canine hepatocellular carcinoma and leiomyosarcoma with non-islet cell tumour hypog (2022) | Animal-only, Full text only | gene only in the full text / tables, not in title, abstract, keywords or MeSH |
| 9 | SET × ACC | UNDETERMINED | snippet | Adrenocortical carcinoma: a practical guide for clinicians (2025) | Snippet only | gene not visible in the title/snippet (Scholar shows no abstract) |
| 10 | MET × THYM | NOT_RELEVANT | abstract | Vascular Involvement in Thymic Epithelial Tumors: Surgical and Oncological Outcomes. (2021) | Ambiguous symbol | ambiguous symbol not found as the gene in title, abstract, keywords or MeSH |
| 11 | IGF2 × LIHC | DIRECT | abstract | Dicer deletion in hepatocytes promotes macrophages M1 polarization through dysregulated miR-192-3p/IGF2 in non (2022) | Gene in title, Animal-only | gene in title + cancer |
| 12 | IGF2 × ACC | SUPPORTING | abstract | Review paper: origin and molecular pathology of adrenocortical neoplasms. (2009) | Finding term, Few genes | gene has its own finding but is one of a few genes studied |
| 13 | KIT × TGCT | MENTION | abstract | Survival outcomes and molecular drivers of testicular cancer in hispanic men. (2024) | List context | gene is 1 of 9 genes, only in list context |
| 14 | NPTX2 × ACC | UNDETERMINED | snippet | Increased steroidogenic factor-1 dosage triggers adrenocortical cell proliferation and cancer (2007) | Snippet only | gene not visible in the title/snippet (Scholar shows no abstract) |
| 15 | MET × THYM | NOT_RELEVANT | snippet | Differential Diagnosis of Thymic Tumors Using a Combination of 11C-Methionine PET and FDG PET (1999) | Snippet only, Ambiguous symbol | symbol used as an ordinary word, not the gene |
| 16 | DPEP1 × COAD | DIRECT | abstract | Attenuation of natural killer cell cytotoxicity by interaction between NKp30 of NK cells and dipeptidase 1 of  (2025) | Gene-centric finding | gene 8× in abstract with a gene-centric pattern |
| 17 | IGF2 × ACC | SUPPORTING | abstract | [Childhood adrenocortical tumors: from a clinical to a molecular approach]. (2011) | Finding term | gene has its own finding but is one of a few genes studied |
| 18 | LCN2 × BRCA | MENTION | abstract | Nuclear-targeted CRISPR/Cas delivery by using aptamer-modified polymer lipid nanoparticles. (2026) | Full text only | gene only in the full text / tables, not in title, abstract, keywords or MeSH |
| 19 | NPTX2 × ACC | UNDETERMINED | snippet | The Basic Characteristics of the Pentraxin Family and Their Functions in Tumor Progression. Front. Immunol. 11 (2022) | Snippet only, Few genes | snippet too short to decide |
| 20 | SET × ACC | NOT_RELEVANT | abstract | Genetics of Primary Aldosteronism. (2022) | Ambiguous symbol | ambiguous symbol not found as the gene in title, abstract, keywords or MeSH |
| 21 | MET × LUAD | DIRECT | abstract | Unveiling the Role of HGF/c-Met Signaling in Non-Small Cell Lung Cancer Tumor Microenvironment. (2024) | In keywords, NCBI Gene-linked, Gene-centric finding | gene in author keywords + cancer |
| 22 | DPEP1 × COAD | SUPPORTING | abstract | Emerging connections between GPI-anchored proteins and their extracellular carriers in colorectal cancer. (2023) | Finding term, Few genes | gene has its own finding but is one of a few genes studied |
| 23 | NPTX2 × ACC | MENTION | journal | Uncovering p53 Mutations and Abnormal Gene Expression in Pediatric Adrenocortical Cancer (2007) | Full text only | gene only in the full text / tables, not in title, abstract, keywords or MeSH |
| 24 | MET × LUAD | UNDETERMINED | abstract | Has the Enemy "MET" Its Match? Subgroup Analysis Results from VISION Study. (2022) | Objective/conclusion sentence, Few genes | gene and cancer present, but no gene-specific finding |
| 25 | SET × ACC | NOT_RELEVANT | abstract | Beyond steroidogenesis: novel target genes for SF-1 discovered by genomics. (2013) | Ambiguous symbol | ambiguous symbol not found as the gene in title, abstract, keywords or MeSH |
| 26 | IGF2 × LIHC | DIRECT | abstract | Insulin-Like Growth Factor (IGF) System in Liver Diseases. (2018) | Gene-centric finding | gene 2× in abstract with a gene-centric pattern |
| 27 | MMP7 × LUAD | SUPPORTING | abstract | Ube2S regulates Wnt/β-catenin signaling and promotes the progression of non-small cell lung cancer. (2020) | Finding term | gene has its own finding but is one of a few genes studied |
| 28 | KIT × TGCT | MENTION | abstract | Testicular germ cell tumor genomics. (2017) | List context | gene is 1 of 9 genes, only in list context |
| 29 | CEACAM6 × PAAD | UNDETERMINED | abstract | L-DOS47 Elevates Pancreatic Cancer Tumor pH and Enhances Response to Immunotherapy. (2024) |  | gene and cancer present, but no gene-specific finding |
| 30 | MET × THYM | NOT_RELEVANT | abstract | Delayed Diagnosis and Complications of Predominantly Antibody Deficiencies in a Cohort of Australian Adults. (2018) | Ambiguous symbol | ambiguous symbol not found as the gene in title, abstract, keywords or MeSH |
