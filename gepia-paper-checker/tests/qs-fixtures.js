// REAL data read from the GEPIA2 General page on 2026-11-21 (NPTX2, EIF5AP4), stored compactly and expanded to the
// exact shape the page gives: profile SVG <text> labels (fill colour, x) + "T (n=…)"/"N (n=…)" texts, bar-plot script text.
const CODES = ['ACC', 'BLCA', 'BRCA', 'CESC', 'CHOL', 'COAD', 'DLBC', 'ESCA', 'GBM', 'HNSC', 'KICH', 'KIRC', 'KIRP', 'LAML', 'LGG', 'LIHC', 'LUAD',
  'LUSC', 'MESO', 'OV', 'PAAD', 'PCPG', 'PRAD', 'READ', 'SARC', 'SKCM', 'STAD', 'TGCT', 'THCA', 'THYM', 'UCEC', 'UCS', 'UVM'];
const N = { ACC: [77, 128], BLCA: [404, 28], BRCA: [1085, 291], CESC: [306, 13], CHOL: [36, 9], COAD: [275, 349], DLBC: [47, 337], ESCA: [182, 286], GBM: [163, 207],
  HNSC: [519, 44], KICH: [66, 53], KIRC: [523, 100], KIRP: [286, 60], LAML: [173, 70], LGG: [518, 207], LIHC: [369, 160], LUAD: [483, 347], LUSC: [486, 338], MESO: [87, null],
  OV: [426, 88], PAAD: [179, 171], PCPG: [182, 3], PRAD: [492, 152], READ: [92, 318], SARC: [262, 2], SKCM: [461, 558], STAD: [408, 211], TGCT: [137, 165], THCA: [512, 337],
  THYM: [118, 339], UCEC: [174, 91], UCS: [57, 78], UVM: [79, null] };
const BLACK = ['CHOL', 'MESO', 'PCPG', 'SARC', 'UVM'];       // the page writes "black" for these, "#000000" for the others without a mark
const X = { MESO: 636.8, UVM: 960.8 };
function profile(up, down) {
  const out = []; let k = 0, shift = 0;                     // after MESO the page shifts the columns by 12 px
  CODES.forEach(c => {
    if (c === 'MESO') shift = 12;
    const x = X[c] || +(209.6 + 24 * k + shift).toFixed(1); if (!X[c]) k++;
    const fill = up.includes(c) ? '#FF6666' : down.includes(c) ? '#00B140' : BLACK.includes(c) ? 'black' : '#000000';
    out.push({ text: c, fill, x: String(x), size: '13' });
    if (X[c]) out.push({ text: `T (n=${N[c][0]})`, fill: 'black', x: String(+(x + 0.7).toFixed(1)), size: '8' });
    else { out.push({ text: `T (n=${N[c][0]})`, fill: 'black', x: String(+(x - 4.1).toFixed(1)), size: '8' }); out.push({ text: `N (n=${N[c][1]})`, fill: 'black', x: String(+(x + 7.9).toFixed(1)), size: '8' }); }
  });
  return out;
}
const TYPES = CODES.filter(c => c !== 'MESO' && c !== 'UVM');
const bar = (g, t, n) => `var gene='${g}';var t=${JSON.stringify(t)}\nvar n=${JSON.stringify(n)}\nvar types=${JSON.stringify(TYPES)};`;
module.exports = {
  NPTX2: {
    info: { ensembl: 'ENSG00000106236.3', description: 'neuronal pentraxin II', alias: 'NARP, NP-II, NP2', summary: 'This gene encodes a member of the family of neuronal petraxins, synaptic proteins that are related to C-reactive protein' },
    barText: bar('NPTX2', [450.88, 1.13, 0.71, 0.74, 2.04, 1.47, 0.11, 0.65, 8.28, 0.89, 0.23, 26.97, 0.2, 0.11, 5.47, 0.19, 0.86, 1.08, 3.56, 5.62, 12.97, 1.2, 1.15, 2.46, 0.81, 0.6, 14.98, 0.55, 0.46, 2.46, 26.92],
      [24.13, 2.63, 0.97, 6.11, 0.63, 5.64, 0.02, 2.23, 20.7, 0.43, 0.25, 0.21, 0.19, 0.02, 20.7, 0.36, 0.43, 0.44, 2.89, 5.06, 15.01, 3.65, 6.74, 0.69, 5.08, 2, 43.35, 2.01, 0.02, 3.24, 4.12]),
    profileTexts: profile(['ACC', 'KIRC', 'UCS'], ['CESC', 'COAD', 'GBM', 'LGG', 'PRAD', 'READ', 'SKCM', 'TGCT'])
  },
  EIF5AP4: {
    info: { ensembl: 'ENSG00000234743.1', description: 'eukaryotic translation initiation factor 5A pseudogene 4', alias: 'EIF5AL3', summary: '-' },
    barText: bar('EIF5AP4', [4.9, 8.03, 10.16, 8.57, 8.43, 10.04, 7.09, 0.19, 0.4, 14.29, 2.63, 7.04, 6.51, 3.28, 5.61, 3.95, 6.78, 9.96, 0.1, 4.97, 4.06, 6.8, 8.6, 6.77, 11.88, 0.24, 8.11, 5.54, 5.98, 6.78, 6.49],
      [0.18, 3.5, 0.48, 0.2, 4.17, 0.08, 0.02, 0.17, 0, 11.99, 0.3, 6.29, 3.72, 0.64, 0, 0.16, 0.23, 0.22, 0.06, 0, 5.96, 0.28, 0.03, 2.03, 0.2, 0.03, 3.21, 0.22, 0.02, 0.13, 0.08]),
    profileTexts: profile(['ACC', 'BLCA', 'BRCA', 'CESC', 'COAD', 'DLBC', 'LAML', 'LGG', 'LIHC', 'LUAD', 'LUSC', 'PAAD', 'PRAD', 'READ', 'SKCM', 'TGCT', 'THCA', 'THYM', 'UCEC', 'UCS'], [])
  },
  NOTFOUND: { info: { ensembl: '', description: '-', alias: '-', summary: '-' }, barText: '', profileTexts: [] }
};
