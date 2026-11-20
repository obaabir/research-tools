// Saved mock data — no live Scholar / NCBI / journal requests in the tests.
const art = ({ pmid, title, abstract, mesh = [], keywords = [], pubTypes = ['Journal Article'], retracted = false, doi = '', year = '2020', suppl = [] }) => `
<PubmedArticle><MedlineCitation><PMID Version="1">${pmid}</PMID><Article><Journal><Title>Test Journal</Title><JournalIssue><PubDate><Year>${year}</Year></PubDate></JournalIssue></Journal>
<ArticleTitle>${title}</ArticleTitle><Abstract><AbstractText>${abstract}</AbstractText></Abstract>
<PublicationTypeList>${pubTypes.concat(retracted ? ['Retracted Publication'] : []).map(t => `<PublicationType UI="D1">${t}</PublicationType>`).join('')}</PublicationTypeList></Article>
<MeshHeadingList>${mesh.map(m => `<MeshHeading><DescriptorName UI="D2" MajorTopicYN="N">${m}</DescriptorName></MeshHeading>`).join('')}</MeshHeadingList>
<SupplMeshList>${suppl.map(s => `<SupplMeshName Type="Protein" UI="C1">${s}</SupplMeshName>`).join('')}</SupplMeshList>
<KeywordList Owner="NOTNLM">${keywords.map(k => `<Keyword MajorTopicYN="N">${k}</Keyword>`).join('')}</KeywordList></MedlineCitation>
<PubmedData><ArticleIdList><ArticleId IdType="pubmed">${pmid}</ArticleId>${doi ? `<ArticleId IdType="doi">${doi}</ArticleId>` : ''}</ArticleIdList></PubmedData></PubmedArticle>`;
const xml = (...a) => `<?xml version="1.0"?><PubmedArticleSet>${a.join('')}</PubmedArticleSet>`;

const GENES50 = 'CDK1, CCNB1, BUB1, CCNA2, MAD2L1, TOP2A, KIF20A, PRC1, AURKA, AURKB, CENPF, NUSAP1, TTK, PLK1, CDC20, BIRC5, RRM2, ZWINT, MELK, NEK2, DLGAP5, KIF2C, KIF4A, KIF11, KIF14, KIF15, KIF18A, KIF23, NCAPG, NDC80, CENPE, CENPA, BUB1B, CCNB2, CDKN3, ASPM, HMMR, PBK, TPX2, UBE2C, ECT2, FOXM1, MKI67, CHEK1, EZH2, E2F8, GINS2, MCM2, MCM4, IGF2';

module.exports = {
  xml: xml(
    art({ pmid: '1001', title: 'IGF2 overexpression drives tumour growth in adrenocortical carcinoma', abstract: 'Adrenocortical carcinoma is rare. IGF2 is overexpressed in most tumours and promotes proliferation.', mesh: ['Humans', 'Adrenocortical Carcinoma'], doi: '10.1000/igf2acc' }),
    art({ pmid: '1002', title: 'Neuronal pentraxin pathways in adrenal tumours', abstract: 'We investigated the role of NPTX2 in adrenocortical carcinoma. Knockdown of NPTX2 suppressed proliferation and invasion of adrenocortical carcinoma cells. High NPTX2 expression correlated with poor survival.', mesh: ['Humans'] }),
    art({ pmid: '1003', title: 'A long noncoding RNA in liver cancer progression', abstract: 'This lncRNA was upregulated in hepatocellular carcinoma and promoted metastasis.', keywords: ['LINC00473', 'hepatocellular carcinoma', 'metastasis'], mesh: ['Humans', 'Carcinoma, Hepatocellular'] }),
    art({ pmid: '1004', title: 'Integrated bioinformatics of hepatocellular carcinoma', abstract: `A total of 50 differentially expressed genes (DEGs) were identified in hepatocellular carcinoma, including ${GENES50}. Functional enrichment showed cell cycle pathways.`, mesh: ['Humans', 'Carcinoma, Hepatocellular'] }),
    art({ pmid: '1005', title: 'Physical activity after diagnosis and breast cancer survival', abstract: 'Women reporting at least 9 MET hours per week of walking had lower breast cancer mortality than inactive women.', mesh: ['Humans', 'Breast Neoplasms', 'Exercise'] }),
    art({ pmid: '1006', title: 'IGF2 expression in triple-negative breast cancer', abstract: 'IGF2 expression was associated with poor survival in breast cancer patients.', mesh: ['Humans', 'Breast Neoplasms'] }),
    art({ pmid: '1007', title: 'IGF2 promotes adrenocortical carcinoma metastasis', abstract: 'IGF2 promoted metastasis of adrenocortical carcinoma cells.', mesh: ['Humans', 'Adrenocortical Carcinoma'], retracted: true }),
    art({ pmid: '1008', title: 'MET amplification confers resistance in lung adenocarcinoma', abstract: 'MET amplification was detected in 20% of EGFR inhibitor resistant lung adenocarcinoma patients.', mesh: ['Humans', 'Adenocarcinoma of Lung'] })
  ),
  scholar: {
    hubList: { t: 'Identification of hub genes in hepatocellular carcinoma by integrated bioinformatics', s: '… ten hub genes including CDK1, CCNB1, TOP2A, BUB1, CCNA2 and MAD2L1 were identified … these genes may serve as …', y: '2020', url: 'https://example.org/hub-hcc' },
    table: { t: 'Transcriptomic landscape of adrenocortical carcinoma', s: '… Supplementary Table S4 lists RPL41P2 among transcripts detected in adrenocortical carcinoma samples …', y: '2022', url: 'https://example.org/acc-transcriptome' },
    eif1: { t: 'Differential expression gene screening and prognostic biomarkers of skin cutaneous melanoma based on GEPIA database', s: '… of EIF5AP4, UBE2S, and SERPINE2 were significantly associated with clinical prognosis. Specifically, high EIF5AP4 ex… [Conclusion] This study suggests that UBE2S and EIF5AP4 may …', y: '2025', url: 'https://mrhk.cc/mrhk/article/view/67' },
    eif2: { t: 'GEPIA-Based Identification of Differentially Expressed Genes and Prognostic Biomarkers in Skin Cutaneous Melanoma', s: '… of EIF5AP4, UBE2S, and SERPINE2 were significantly associated with clinical prognosis. Specifically, high EIF5AP4 … [Conclusion] This study suggests that UBE2S and EIF5AP4 may …', y: '2025', url: 'https://www.airitilibrary.com/Article/Detail/x' },
    hidden: { t: 'Promising diagnostic and prognostic value of six genes in human adrenocortical carcinoma', s: 'Adrenocortical carcinoma is a rare cancer. Ample data have been reported …', y: '2020', url: 'https://example.org/six-genes' },
    igf2Title: { t: 'IGF2 overexpression drives tumour growth in adrenocortical carcinoma', s: 'Adrenocortical carcinoma is rare. IGF2 is overexpressed in most tumours …', y: '2020', url: 'https://doi.org/10.1000/igf2acc' }
  },
  journalHtml: `<html><head><meta name="citation_title" content="Neuronal pentraxin 2 in adrenal cancer">
    <meta name="citation_abstract" content="We investigated the role of NPTX2 in adrenocortical carcinoma. Knockdown of NPTX2 suppressed proliferation of adrenocortical carcinoma cells and high NPTX2 expression predicted poor survival in our cohort of patients.">
    <meta name="citation_keywords" content="NPTX2; adrenocortical carcinoma; prognosis"><meta name="citation_doi" content="10.2000/nptx2">
    <meta name="citation_publication_date" content="2021/03/01"></head><body>…</body></html>`,
  robots: 'User-agent: *\nDisallow: /search\nAllow: /search/public\n\nUser-agent: Googlebot\nDisallow: /'
};
