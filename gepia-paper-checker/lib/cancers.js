// ============================================================================
//  The 33 TCGA cancer types used by GEPIA2 (same codes as GEPIA's "Dataset" list).
//  Synonyms: curated by hand from the TCGA study names + common names used in papers.
//  This is a NAME MAPPING, not a research source. Edit freely.
//   synonyms[0..2]  -> used in the Scholar query (most common names first)
//   all synonyms    -> used to recognise the cancer in titles/snippets (case-insensitive)
//   mesh            -> MeSH disease headings that also count as this cancer (PubMed papers)
//   codeSafe        -> the TCGA code itself (exact upper-case, e.g. "LUAD") also counts as the cancer
// ============================================================================
(function (root) {
  const CANCERS = {
    ACC:  { name: 'Adrenocortical carcinoma', codeSafe: false, mesh: ['Adrenocortical Carcinoma', 'Adrenal Cortex Neoplasms'], // "ACC" = acetyl-CoA carboxylase, anterior cingulate cortex ...
            synonyms: ['adrenocortical carcinoma', 'adrenocortical cancer', 'adrenal cortical carcinoma', 'adrenocortical tumor', 'adrenocortical tumour'] },
    BLCA: { name: 'Bladder urothelial carcinoma', codeSafe: true, mesh: ['Urinary Bladder Neoplasms', 'Carcinoma, Transitional Cell'],
            synonyms: ['bladder cancer', 'bladder urothelial carcinoma', 'urothelial carcinoma', 'bladder carcinoma', 'urothelial bladder cancer'] },
    BRCA: { name: 'Breast invasive carcinoma', codeSafe: false, mesh: ['Breast Neoplasms', 'Carcinoma, Ductal, Breast', 'Triple Negative Breast Neoplasms'], // "BRCA" usually means BRCA1/2 mutation status
            synonyms: ['breast cancer', 'breast carcinoma', 'breast invasive carcinoma', 'breast tumor', 'breast tumour', 'mammary carcinoma'] },
    CESC: { name: 'Cervical squamous cell carcinoma and endocervical adenocarcinoma', codeSafe: true, mesh: ['Uterine Cervical Neoplasms'],
            synonyms: ['cervical cancer', 'cervical squamous cell carcinoma', 'cervical carcinoma', 'endocervical adenocarcinoma', 'uterine cervical cancer'] },
    CHOL: { name: 'Cholangiocarcinoma', codeSafe: true, mesh: ['Cholangiocarcinoma', 'Bile Duct Neoplasms'],
            synonyms: ['cholangiocarcinoma', 'bile duct cancer', 'biliary tract cancer', 'biliary cancer'] },
    COAD: { name: 'Colon adenocarcinoma', codeSafe: true, mesh: ['Colonic Neoplasms', 'Colorectal Neoplasms'],
            synonyms: ['colon cancer', 'colorectal cancer', 'colon adenocarcinoma', 'colorectal carcinoma', 'colon carcinoma', 'colorectal adenocarcinoma'] },
    DLBC: { name: 'Lymphoid neoplasm diffuse large B-cell lymphoma', codeSafe: true, mesh: ['Lymphoma, Large B-Cell, Diffuse'],
            synonyms: ['diffuse large B-cell lymphoma', 'DLBCL', 'diffuse large B cell lymphoma', 'large B-cell lymphoma'] },
    ESCA: { name: 'Esophageal carcinoma', codeSafe: true, mesh: ['Esophageal Neoplasms', 'Esophageal Squamous Cell Carcinoma'],
            synonyms: ['esophageal cancer', 'esophageal carcinoma', 'esophageal squamous cell carcinoma', 'oesophageal cancer', 'esophageal adenocarcinoma', 'ESCC'] },
    GBM:  { name: 'Glioblastoma multiforme', codeSafe: true, mesh: ['Glioblastoma'],
            synonyms: ['glioblastoma', 'glioblastoma multiforme', 'GBM', 'glioma'] },
    HNSC: { name: 'Head and neck squamous cell carcinoma', codeSafe: true, mesh: ['Squamous Cell Carcinoma of Head and Neck', 'Head and Neck Neoplasms'],
            synonyms: ['head and neck squamous cell carcinoma', 'head and neck cancer', 'HNSCC', 'oral squamous cell carcinoma', 'laryngeal cancer'] },
    KICH: { name: 'Kidney chromophobe', codeSafe: true, mesh: [],
            synonyms: ['chromophobe renal cell carcinoma', 'kidney chromophobe', 'chromophobe RCC'] },
    KIRC: { name: 'Kidney renal clear cell carcinoma', codeSafe: true, mesh: ['Carcinoma, Renal Cell'],
            synonyms: ['clear cell renal cell carcinoma', 'ccRCC', 'kidney renal clear cell carcinoma', 'renal clear cell carcinoma', 'renal cell carcinoma'] },
    KIRP: { name: 'Kidney renal papillary cell carcinoma', codeSafe: true, mesh: [],
            synonyms: ['papillary renal cell carcinoma', 'kidney renal papillary cell carcinoma', 'pRCC'] },
    LAML: { name: 'Acute myeloid leukemia', codeSafe: true, mesh: ['Leukemia, Myeloid, Acute'],
            synonyms: ['acute myeloid leukemia', 'AML', 'acute myeloid leukaemia'] },
    LGG:  { name: 'Brain lower grade glioma', codeSafe: true, mesh: ['Glioma'],
            synonyms: ['lower grade glioma', 'low-grade glioma', 'lower-grade glioma', 'low grade glioma', 'LGG', 'glioma'] },
    LIHC: { name: 'Liver hepatocellular carcinoma', codeSafe: true, mesh: ['Carcinoma, Hepatocellular']   /* not 'Liver Neoplasms' (would include hepatoblastoma) */,
            synonyms: ['hepatocellular carcinoma', 'liver cancer', 'HCC', 'liver hepatocellular carcinoma', 'hepatoma'] },
    LUAD: { name: 'Lung adenocarcinoma', codeSafe: true, mesh: ['Adenocarcinoma of Lung', 'Carcinoma, Non-Small-Cell Lung'],
            synonyms: ['lung adenocarcinoma', 'LUAD', 'non-small cell lung cancer', 'NSCLC'] },
    LUSC: { name: 'Lung squamous cell carcinoma', codeSafe: true, mesh: ['Carcinoma, Non-Small-Cell Lung'],
            synonyms: ['lung squamous cell carcinoma', 'squamous cell lung cancer', 'LUSC', 'non-small cell lung cancer', 'NSCLC'] },
    MESO: { name: 'Mesothelioma', codeSafe: true, mesh: ['Mesothelioma', 'Mesothelioma, Malignant'],
            synonyms: ['mesothelioma', 'malignant pleural mesothelioma', 'pleural mesothelioma'] },
    OV:   { name: 'Ovarian serous cystadenocarcinoma', codeSafe: false, mesh: ['Ovarian Neoplasms', 'Carcinoma, Ovarian Epithelial'],
            synonyms: ['ovarian cancer', 'ovarian carcinoma', 'serous ovarian cancer', 'ovarian serous cystadenocarcinoma', 'high-grade serous ovarian'] },
    PAAD: { name: 'Pancreatic adenocarcinoma', codeSafe: true, mesh: ['Pancreatic Neoplasms', 'Carcinoma, Pancreatic Ductal'],
            synonyms: ['pancreatic cancer', 'pancreatic adenocarcinoma', 'pancreatic ductal adenocarcinoma', 'PDAC', 'pancreatic carcinoma'] },
    PCPG: { name: 'Pheochromocytoma and paraganglioma', codeSafe: true, mesh: ['Pheochromocytoma', 'Paraganglioma'],
            synonyms: ['pheochromocytoma', 'paraganglioma', 'pheochromocytoma and paraganglioma', 'phaeochromocytoma'] },
    PRAD: { name: 'Prostate adenocarcinoma', codeSafe: true, mesh: ['Prostatic Neoplasms'],
            synonyms: ['prostate cancer', 'prostate adenocarcinoma', 'prostate carcinoma'] },
    READ: { name: 'Rectum adenocarcinoma', codeSafe: true, mesh: ['Rectal Neoplasms', 'Colorectal Neoplasms'],
            synonyms: ['rectal cancer', 'rectal adenocarcinoma', 'colorectal cancer', 'rectum adenocarcinoma', 'colorectal carcinoma'] },
    SARC: { name: 'Sarcoma', codeSafe: true, mesh: ['Sarcoma'],
            synonyms: ['sarcoma', 'soft tissue sarcoma', 'sarcomas'] },
    SKCM: { name: 'Skin cutaneous melanoma', codeSafe: true, mesh: ['Melanoma, Cutaneous Malignant']   /* not 'Skin Neoplasms' (non-melanoma skin cancer) */,
            synonyms: ['melanoma', 'cutaneous melanoma', 'skin cutaneous melanoma', 'skin melanoma'] },
    STAD: { name: 'Stomach adenocarcinoma', codeSafe: true, mesh: ['Stomach Neoplasms'],
            synonyms: ['gastric cancer', 'stomach adenocarcinoma', 'gastric adenocarcinoma', 'stomach cancer', 'gastric carcinoma'] },
    TGCT: { name: 'Testicular germ cell tumors', codeSafe: true, mesh: ['Testicular Neoplasms', 'Seminoma', 'Neoplasms, Germ Cell and Embryonal'],
            synonyms: ['testicular germ cell tumor', 'testicular cancer', 'testicular germ cell tumors', 'seminoma', 'germ cell tumor'] },
    THCA: { name: 'Thyroid carcinoma', codeSafe: true, mesh: ['Thyroid Neoplasms', 'Thyroid Cancer, Papillary'],
            synonyms: ['thyroid cancer', 'thyroid carcinoma', 'papillary thyroid carcinoma', 'papillary thyroid cancer'] },
    THYM: { name: 'Thymoma', codeSafe: true, mesh: ['Thymoma', 'Thymus Neoplasms'],
            synonyms: ['thymoma', 'thymic carcinoma', 'thymic epithelial tumor'] },
    UCEC: { name: 'Uterine corpus endometrial carcinoma', codeSafe: true, mesh: ['Endometrial Neoplasms'],
            synonyms: ['endometrial cancer', 'endometrial carcinoma', 'uterine corpus endometrial carcinoma', 'uterine endometrial cancer'] },
    UCS:  { name: 'Uterine carcinosarcoma', codeSafe: true, mesh: ['Carcinosarcoma'],
            synonyms: ['uterine carcinosarcoma', 'carcinosarcoma', 'malignant mixed Mullerian tumor'] },
    UVM:  { name: 'Uveal melanoma', codeSafe: true, mesh: ['Uveal Neoplasms'],
            synonyms: ['uveal melanoma', 'ocular melanoma', 'choroidal melanoma'] },
    // Not a TCGA cancer: the "pan-cancer" pseudo-column used by Pan-cancer mode.
    // "X" + one of these terms = a pan-cancer analysis of gene X.
    PAN:  { name: 'Pan-cancer analysis', codeSafe: false, mesh: [], pseudo: true,
            synonyms: ['pan-cancer', 'pancancer', 'pan cancer', 'pan-cancers', 'across cancer types', 'across 33 cancer types', 'multiple cancer types', 'human cancers'] }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CANCERS;
  else root.GPC_CANCERS = CANCERS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
