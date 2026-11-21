# GEPIA Paper Checker v4 — Gene × Cancer research verification

প্রতিটা **gene × cancer** জোড়ার জন্য tool বলে দেয়: **এই gene নিয়ে এই cancer-এ সত্যিই research হয়েছে, নাকি শুধু নাম উল্লেখ আছে।** প্রতিটা সিদ্ধান্তের সাথে প্রমাণও দেখায়।

## দুইটা mode (Dashboard → Settings → What to check)
### ১. Pan-cancer mode (ডিফল্ট)
প্রতি gene-এ **একটা** Google Scholar search হয়: `"X" ("pan-cancer" OR "pancancer" OR "pan cancer")`

| পাওয়া গেলে | ফল |
|---|---|
| Pan-cancer paper-এর **title-এ X** আছে | ✅ X-এর pan-cancer analysis হয়েছে, তাই **X বাদ** |
| Title-এ pan-cancer, আর snippet বা abstract-এ **X-এর নিজের ফলাফল** আছে | ✅ **X বাদ** |
| **Gene family**-র pan-cancer paper (যেমন "ARMCX genes", যেখানে X = ARMCX7P) | ❌ research হয়নি, **X রাখো** |
| **অন্য gene-এর** pan-cancer paper, X শুধু লিস্টে | ❌ research হয়নি, **X রাখো** |
| কোনো pan-cancer result নেই | ❌ research হয়নি, **X রাখো** |
| Search fail বা CAPTCHA | ⚠️ (কখনো ❌ ধরা হয় না) |

Family বা লিস্টকে research হিসেবে গুনতে চাইলে `lib/rules.js` → `pancancer.familyCountsAsResearch` / `listCountsAsResearch` = `true` করো।
Matrix-এ এই mode-এর ফলাফল **PAN** কলামে দেখায়।

### ২. Gene × cancer mode
আগের নিয়ম: নির্দিষ্ট একটা cancer-এ (যেমন COAD) gene নিয়ে research হয়েছে কিনা। নিচের অংশগুলো এই mode-এর জন্য।

## Install / Update
1. `chrome://extensions` খোলো → **Developer mode** চালু করো।
2. আগে থেকে install করা থাকলে কার্ডে **↻ reload** চাপো। না থাকলে **Load unpacked** চাপো, তারপর এই ফোল্ডারটা দাও।
3. Toolbar-এর icon চাপলে **Dashboard** খুলবে।

## তথ্যের উৎস: দুইটা option (Dashboard → Settings → Sources)
| Option | কী ব্যবহার হয় | কখন বেছে নেবে |
|---|---|---|
| **Google Scholar only** (ডিফল্ট) | শুধু Scholar-এর title, ~২ লাইনের snippet, সাল আর link | তুমি শুধু Scholar দিয়ে যাচাই করতে চাইলে |
| **Scholar + verify** | উপরেরগুলোর সাথে PubMed (পুরো abstract, MeSH, keyword, retraction, NCBI Gene link) আর journal-এর পেজ (meta tag থেকে) | আরও শক্ত প্রমাণ (High confidence) চাইলে। চালু করলে Chrome একবার permission চাইবে। |

Verify mode-এ ৩টা নিয়ম মেনে চলা হয়:
- **robots.txt মানা হয়।**
- **Paywall বা block থাকলে সেই পেজ বাদ দেওয়া হয়,** এড়িয়ে যাওয়ার কোনো চেষ্টা হয় না।
- **Sci-Hub-এর মতো কোনো উৎস কখনো ব্যবহার হয় না।**

## Paper-level label (প্রতিটা paper আলাদা)
| Label | মানে |
|---|---|
| **DIRECT** | Paper-টা এই gene নিয়ে। নিচের যেকোনো একটা থাকলেই DIRECT: <br>• title-এ gene আর cancer আছে <br>• keyword বা MeSH-এ gene আর cancer আছে <br>• NCBI Gene-এর তালিকায় paper-টা আছে, আর abstract-এ gene আর cancer আছে <br>• abstract-এ gene ≥২ বার আছে, gene-কেন্দ্রিক বাক্যে ("knockdown of X", "X expression", "role of X") <br>• variant লেখা আছে, যেমন BRAF V600E |
| **SUPPORTING** | Gene-এর নিজের একটা ফলাফল আছে, তবে কয়েকটা gene-এর একটা হিসেবে |
| **MENTION** | Gene শুধু লম্বা লিস্টে (৮টা বা তার বেশি gene, DEG, hub gene, signature, panel), টেবিল বা supplementary-তে আছে, অথবা শুধু paper-এর ভেতরের লেখায় |
| **NOT_RELEVANT** | Paper অন্য cancer নিয়ে, অথবা symbol-টা সাধারণ শব্দ হিসেবে এসেছে (যেমন "MET hours") |
| **UNDETERMINED** | যতটুকু লেখা পাওয়া গেছে তা দিয়ে বিচার করা যায় না |

Retracted paper আলাদা করে দেখানো হয়, কিন্তু কোনো হিসাবে গোনা হয় না।

## Cell-level ফলাফল (gene × cancer)
| ফলাফল | কখন |
|---|---|
| ✅ Research found — **High** | কমপক্ষে ১টা DIRECT paper, যেটা abstract, keyword বা NCBI দিয়ে যাচাই করা (verify mode) |
| ✅ Research found — **Medium** | কমপক্ষে ২টা SUPPORTING paper, অথবা DIRECT paper যেটা শুধু Scholar-এর snippet থেকে পাওয়া |
| ◐ Mention only | শুধু MENTION paper আছে |
| ❌ No relevant research | সব search শেষ হয়েছে, আর gene + cancer একসাথে কোথাও নেই |
| ⚠️ Unclear | যথেষ্ট প্রমাণ নেই, অথবা কোনো search শেষ হয়নি। **Fail হওয়া search কখনো ❌ হয় না।** |

প্রতিটা ঘরে confidence (High/Medium/Low) দেখায়। পাশাপাশি কোন ধরনের paper কয়টা পাওয়া গেছে (direct/supporting/mention), সেই সংখ্যা থাকে। কোন নিয়মে সিদ্ধান্ত হয়েছে (rule), সেটাও থাকে, আর "Why this label?" অংশে পুরো যুক্তি ধাপে ধাপে দেখা যায়।

## নিয়ম বদলানো — `lib/rules.js` (version 4)
| Setting | কী নিয়ন্ত্রণ করে |
|---|---|
| `verify.*` | উৎস কোনগুলো, cross-check, cross-check আগে চালানো, journal পেজ, NCBI key |
| `paper.geneCentricPatterns`, `paper.variantPatterns` | DIRECT ধরার বাক্যের ধরন |
| `paper.mentionGeneCount` (৮), `paper.fewGenesMax` (৩), `paper.weights`, `paper.directScore`, `paper.supportingScore` | কয়টা gene থাকলে লিস্ট ধরা হবে, আর paper-এর পয়েন্ট কিভাবে গোনা হবে |
| `cell.mediumMinSupporting` | Medium confidence-এর জন্য কয়টা SUPPORTING paper লাগবে |
| `listPatterns`, `tablePatterns`, `findingTerms`, `ambiguousSymbols` | শব্দের তালিকা |
| `simpleMode` | চালু করলে "snippet-এ gene দেখা যায়নি" এমন ক্ষেত্রকে ⚠️-এর বদলে ❌ ধরা হয় |
| `delayMinSec` / `delayMaxSec` | প্রতিটা search-এর মাঝে বিরতি (ডিফল্ট ১০–৩০ সেকেন্ড) |

নিয়ম বদলানোর পর Dashboard → Settings → **Re-classify from cache** চাপো। Save থাকা ডেটা থেকেই সব আবার হিসাব হবে, **নতুন কোনো request যাবে না।**

## Dashboard
- **উপরের বার:** চলার অবস্থা (Running / Paused / CAPTCHA), Review, Export CSV, আর light/dark বদলানোর বাটন।
- **বাম পাশ:**
  - **Batch:** Start / Pause / Resume, কতটা শেষ হয়েছে আর কত সময় বাকি, এখন কোন gene × cancer চলছে, কয়টা request আর কয়টা cache থেকে এসেছে।
  - **Filter:** ফলাফল অনুযায়ী chip (প্রতিটার পাশে সংখ্যা), confidence, Needs review, তোমার বদলানোগুলো, আর gene খোঁজা।
  - **Add genes, Settings আর Legend।**
- **Matrix (gene × ৩৩ cancer):**
  - Gene কলাম আর cancer-এর নাম scroll করলেও জায়গায় থাকে।
  - ৬০০টা gene থাকলেও শুধু চোখের সামনের row গুলো আঁকা হয়, তাই ধীর হয় না।
  - **Hover** করলে প্রমাণ দেখায়। **Click** করলে popup আটকে থাকে, **Esc** দিলে বন্ধ হয়। **Enter** বা double-click দিলে পুরো বিবরণ (drawer) খোলে।
  - **Arrow key** দিয়ে ঘর থেকে ঘরে যাওয়া যায়।
- **Popup:** দুইটা ভাগে দেখায়: "Direct research papers" আর "Mention-only papers"। প্রতিটা paper-এর সাথে থাকে কোন সংকেত মিলেছে, সারাংশে gene হাইলাইট করা অংশ, আর Scholar / PubMed / DOI link। ❌ ঘরে দেখায় কোন search চালানো হয়েছিল আর কয়টা result দেখা হয়েছিল।
- **Review:** "Needs review" (⚠️ বা Low confidence) আর "Spot-check sample" (প্রতিটা ফলাফল থেকে random ৩০টা)। প্রতিটায় Approve, Change আর Open বাটন আছে।
- **Override:** তোমার সিদ্ধান্ত ✎ চিহ্নে আলাদা দেখায়। নতুন করে check বা re-classify করলেও মুছে যায় না।

## GEPIA পেজ
**⚡ Auto-select** (Log2FC > 2, adjp < 0.05, ডট-ওয়ালা gene বাদ) → **▶ Check on Scholar** চাপলে GEPIA-তে বাছাই করা cancer-এর জন্য gene গুলো Dashboard-এর queue-তে যায়। টেবিলে প্রতিটা gene-এর পাশে badge আসে, mouse রাখলে প্রমাণ দেখায়।

## সময়ের হিসাব (১৬,৫০০টা combination)
- **Scholar only, শুধু symbol দিয়ে:** ~১৭,০০০টা request × ~২৪ সেকেন্ড ≈ **~৫ দিন একটানা**।
- **HGNC file দিয়ে পুরো নাম আর alias-ও খুঁজলে:** প্রায় দ্বিগুণ।
- **Verify mode, cross-check আগে চালালে:** যেসব combination PubMed-এই নিশ্চিত হয়ে যায়, সেগুলোর জন্য Scholar-এ যেতে হয় না, তাই Scholar request অনেক কমে যায়। NCBI চলে সেকেন্ডে ৩টা হারে (API key দিলে ১০টা)।
- **CAPTCHA:** এলে tool সাথে সাথে থেমে যায়, progress save থাকে, তারপর তুমি নিজে solve করে **Resume** চাপো। বাস্তবে পুরো কাজ শেষ হতে কয়েক সপ্তাহ লাগতে পারে।

## Test
```
node tests/run-tests.js
```
অফলাইন test, আসল Scholar বা NCBI-তে কোনো request যায় না।

```
node tests/dry-run.js <combos.json> <scholar_capture.jsonl> <out-dir>
```
আসল ডেটা দিয়ে dry run।

## সীমাবদ্ধতা
- **শুধু Scholar mode-এ** কোনো abstract দেখা যায় না, তাই confidence কখনো Medium-এর বেশি হয় না। Gene শুধু paper-এর ভেতরের লেখায় থাকলে ফলাফল ⚠️ Unclear হয়।
- **Journal পেজ:** অনেক সাইট bot block করে বা paywall দেয়। সেগুলো বাদ দিয়ে "restricted" হিসেবে লিখে রাখা হয়।
- **একই synonym একাধিক cancer-এ আছে:** যেমন "colorectal cancer" ধরা হয় COAD আর READ দুটোতেই, "NSCLC" ধরা হয় LUAD আর LUSC দুটোতেই।
- **Font:** Inter বা JetBrains Mono তোমার কম্পিউটারে install করা থাকলে সেগুলোই ব্যবহার হয়। না থাকলে Segoe UI আর Cascadia Mono দিয়ে চলে। Font ফাইল extension-এর সাথে দেওয়া হয়নি।
- **১০০% নির্ভুল না:** সন্দেহ থাকলে নিজে দেখে নাও।

---

# Expression tab (Expression Impact) — tumor vs normal, GEPIA2 থেকে

Dashboard-এর উপরে **Research | Expression** ট্যাব। Expression ট্যাব gene list নিয়ে GEPIA2-এর **নিজস্ব** হিসাব পড়ে দেখায়: কোন cancer-এ gene-এর expression tumor-এ বেশি (▲) বা কম (▼), আর কতটা।

## ডেটা কোথা থেকে আসে
- **GEPIA2 "Differential Genes" টেবিল** (`differential_genes.php`, প্রতি cancer-এ একবার, মোট ৩১টা): tumor median, normal median, log2FC, q-value। এগুলো GEPIA2-এর নিজের ANOVA বা LIMMA হিসাব। একবার নামানোর পর cache-এ থাকে।
- **GEPIA2 bar plot ডেটা** (`barplot.php`, প্রতি gene-এ একবার): ৩১টা cancer-এ tumor আর normal-এর median TPM।
- **GEPIA2 gene lookup** (`call_gene_info.php`): শুধু যে symbol কোনো টেবিলে নেই, তার জন্য। Alias থেকে আসল নাম বের করে (যেমন HER2 → ERBB2), অচেনা নাম হলে "not found" দেখায়।
- **ছবি পড়া হয় না:** chart-এর ছবি বা OCR থেকে কোনো সংখ্যা নেওয়া হয় না। দুইটা request-এর মাঝে ১.৫–৩ সেকেন্ড বিরতি থাকে। GEPIA2 request ফিরিয়ে দিলে (403/429) tool থেমে যায়।
- **হিসাব:** log2FC = log2(tumor median+1) − log2(normal median+1)। Normal হলো TCGA normal + GTEx normal, GEPIA2-র মতোই।

## Default নিয়ম (GEPIA2-এর default-এর মতো)
- **Significant:** |log2FC| ≥ 1 এবং q ≤ 0.01, method ANOVA।
- **|log2FC| < 1 হলে q নেই:** GEPIA2-এর server এমন gene-এর q-value দেয় না। তাই cutoff 1-এর নিচে নামানো যায় না, আর এসব cell "Not significant" দেখায়।
- **MESO, UVM:** normal sample নেই, তাই তুলনা হয় না (×)।
- **সতর্কবার্তা:** প্রতিটা cancer-এ normal ১০টার কম, শুধু GTEx normal, বা অন্য tissue (THYM ও DLBC-তে blood) হলে warning দেখায়, আর confidence কমে যায়।

## View
- **Heatmap:** রং দিয়ে log2FC দেখায় (লাল = tumor-এ বেশি, নীল = কম)। ▲/▼ চিহ্ন মানে significant।
- **Bubble:** বৃত্তের আকার = significance, রং = দিক।
- **Gene:** GEPIA2-এর মতো bar chart, নিচে সংখ্যার টেবিল।
- **Rankings:** কত cancer-এ প্রভাব পড়েছে, প্রভাব কত বড়, আর কোন cancer-এ সবচেয়ে বেশি gene বদলেছে।
- **Compare:** কয়েকটা gene পাশাপাশি, আর দুইটা run-এর তুলনা।
- **By cancer:** একটা cancer বেছে নিলে সেখানকার gene গুলো ক্রম অনুযায়ী দেখায়।
- **Research gap:** Research tool-এ ❌ বা ◐ পাওয়া gene, কিন্তু GEPIA2-এ বড় significant পরিবর্তন আছে। এটা শুধু **hypothesis**: expression বদলানো মানেই gene-টার কোনো কাজ প্রমাণিত না।
- **Export:** SVG, PNG, CSV (Excel-এ খোলা যায়)।

## Run আর Gene set
- **Run:** প্রতিবারের analysis আলাদা "Run" হিসেবে save হয়, কোনোটা মুছে বা বদলে যায় না।
  - Rename, Duplicate করা যায়। Delete করলে Trash-এ যায়, Undo করা যায়।
  - Threshold বদলে **Save as new run** চাপলে নতুন run বানায়। এতে GEPIA2-এ নতুন কোনো request যায় না।
- **Gene set:** নাম আর tag দেওয়া gene list। বানানো, edit, split, merge, gene বাদ দেওয়া সব করা যায়।
- **Gene আনার উপায়:** paste করে, gene set থেকে, অথবা **From research** থেকে (Research tool-এর ❌/◐/⚠️/✅ ফলাফল)। Research tool-এর ফলাফল শুধু পড়া হয়, বদলানো হয় না।

## Test
```
node tests/expr-tests.js
```
অফলাইন ৫৫টা test, GEPIA2-এ কোনো request যায় না।

---

# Projects tab — প্রতিটা cancer-এর আলাদা dashboard

উপরের **Projects | Research | Expression** থেকে **Projects** খোলো। প্রতিটা cancer-এর জন্য একটা আলাদা project, অন্য cancer-এর সাথে মেশে না।

## কাজের ধাপ
1. **Gene list আনো:** GEPIA2 → Differential Genes → cancer বেছে **List** চাপো → panel-এর **📁 Send full list to Projects**। পুরো list আসে, শুধু প্রথম পাতা না। চাইলে GEPIA2-এর Download ফাইলও import করা যায়।
2. **মোট সংখ্যা মিলাও:** GEPIA2 যে মোট gene দেখায় সেটা লিখে দিলে tool মিলিয়ে দেখে। কম বা বেশি হলে import বাতিল করে, কারণসহ।
3. **কম গুরুত্বের gene চিহ্নিত হয়:** clone ID (RP11-…, AC…), lncRNA/pseudogene (HGNC file লাগবে), খুব কম expression (< 1 TPM)। এগুলো মুছে ফেলা হয় না, শুধু চিহ্ন পায় আর ডিফল্টে বাদ থাকে। "include" চেক করলে আবার যোগ হয়।
4. **Screening চালাও:** **Start** চাপলে আগে PubMed/NCBI দেখে (Tier 1)। সেখানে পরিষ্কার প্রমাণ না পেলে Google Scholar-এ খোঁজে, প্রতি gene-এ সর্বোচ্চ ৩টা search। CAPTCHA এলে থেমে যায়, progress save থাকে। আবার Start চাপলে যেখানে থেমেছিল সেখান থেকে শুরু হয়।
5. **ফলাফল দেখো:** প্রতিটা gene-এর status-এ click করলে paper, প্রমাণের লেখা, কোন search চালানো হয়েছে, কেন এই label, আর আগের সব screening-এর history দেখায়। নিজের সিদ্ধান্তও দিতে পারো, সেটাও log-এ লেখা থাকে।
6. **Excel:** ৪টা sheet:
   - README/Parameters
   - Research Candidates (◐ Mention + ❌ None)
   - Needs Review (⚠️ Unclear)
   - Complete Audit History

   ✅ Found gene candidate হিসেবে যায় না, তবে database থেকে কখনো মোছে না।
7. **All cancers:** সব cancer-এর হিসাব এক টেবিলে।
8. **Global ranking:** সব cancer মিলিয়ে candidate-দের ক্রম। দুইটা আলাদা দিক বিচার করে:
   - **Novelty:** research কতটা হয়েছে।
   - **Biological evidence:** প্রতিটা cancer-এর ভেতরে log2FC আর adj p-এর percentile, expression floor, আর normal sample-এর মান।

   এখান থেকে Tier 1–5 ঠিক হয়, প্রতিটা ক্রমের সাথে এক লাইনে কারণ লেখা থাকে।
9. **Gene search:** gene card, বাইরের link (GeneCards, NCBI, Ensembl, HPA, cBioPortal, GEPIA2), তোমার project-গুলোতে gene-টার অবস্থা, আর ৩৩টা cancer-এ tumor বনাম normal।
10. **Report:** top candidate, পদ্ধতি আর সীমাবদ্ধতা। HTML বা PDF হিসেবে save করা যায়।

## মনে রাখো
- **Prioritization মানে প্রমাণ না:** কোনো gene-এর বিরুদ্ধে literature না থাকা মানে সেটা জৈবিকভাবে গুরুত্বপূর্ণ, এমন না।
- **নেই এমন ডেটা দেখানো হয় না:** GEPIA2 sample-level ডেটা বা survival দেয় না, তাই box plot আর survival score দেখানো হয় না। বানিয়ে দেখানোর চেয়ে বাদ রাখা হয়েছে।
- **CHOL, PCPG, SARC:** GEPIA2 এই তিনটার differential-expression table দেয়নি। তাই এগুলো **"?" (no call)** দেখায়, "not significant" না।
- **Test:** `node tests/project-tests.js` (53টা offline test)।

---

## Research আর Saved results (২০২৬-১১-২১ fix)
- **Research শুধু select করা gene দেখায়:** GEPIA-তে যে gene select করে "Check on Scholar" চাপো, Research-এ শুধু সেগুলোই দেখায়। ক্রম GEPIA-র পুরো list-এর ক্রম (#১, #২, …), উপরে লেখা থাকে "10 of 10 genes"। Column থাকে একটাই, যে cancer নিয়ে কাজ করছ সেটার।
- **পাঠানোর পর selection খালি হয়:** তাই একই gene দুইবার যায় না। GEPIA-তে অন্য cancer বেছে নিলেও আগের selection মুছে যায়।
- **Clear:** Research খালি করে (gene, status, গণনা, অপেক্ষার queue), আর GEPIA-র selection-ও খালি করে। চেক হওয়া ফলাফল মোছে না, সেগুলো Projects → **Saved results**-এ থাকে।
- **Research → "Excel — without research":** শুধু research নেই এমন gene (◐ Mention, ❌ None, ⚠️ Unclear) নামায়। Unclear-এর পাশে "counted as without research" লেখা থাকে। ✅ Found কখনো এই ফাইলে যায় না।
- **Projects → Saved results:** Research-এ চেক করা প্রতিটা gene cancer অনুযায়ী আলাদা জমা থাকে, list-এর ক্রমে। Refresh বা restart করলেও থাকে। Checkbox বা Select all দিয়ে বেছে নিয়ে Excel নামানো যায়, তিন রকমে: All / Only with research / Only without research।
- **Projects-এর পুরো gene list:** আগের মতোই আছে, শুধু search box আর Start (screening) সরিয়ে দেওয়া হয়েছে।
- **Test:** `node tests/batch-tests.js` (12টা)।

---

## Expression → Gene notes (GEPIA2 Quick Search)
- **কী পড়ে:** GEPIA2-র General পেজে Quick Search-এ gene দিলে পেজটা যা দেখায়, সেখান থেকে সরাসরি পড়ে:
  - gene তথ্য: Ensembl ID, Description, Alias, Summary
  - bar plot-এর ভেতরের ডেটা: ৩১টা cancer-এ tumor আর normal-এর median TPM
  - profile chart-এর cancer লেবেলের রং: লাল = tumor-এ বেশি, সবুজ = কম
  - প্রতিটা cancer-এর T/N sample সংখ্যা

  ছবি দেখে কোনো সংখ্যা আন্দাজ করা হয় না। যা পড়া যায়নি সেটা "not captured" লেখা থাকে। MESO আর UVM-এর bar plot-এ ডেটা নেই।
- **কিভাবে চালাবে:** Expression → **Gene notes**-এ gene paste করো, অথবা **Import no-research genes** চাপো (Projects → Saved results থেকে, cancer আর status category হিসেবে আসে)। তারপর **Start** চাপো।
  - GEPIA2-এর General পেজ খোলে, একটা একটা করে gene পড়ে, প্রতিটার মাঝে ৫–১০ সেকেন্ড বিরতি (বদলানো যায়)।
  - Pause / Resume আছে।
  - পেজ ৪৫ সেকেন্ডে লোড না হলে tool থেমে যায় আর gene-টাকে "failed" লেখে।
- **নিজে search করলেও save হয়:** GEPIA2-তে নিজে Quick Search করলে সেই gene-ও save হয় ("Manual search" category-তে)।
- **তালিকা:** পড়ার ক্রমে, category অনুযায়ী ভাগ করা। Gene-এর নামে click করলে ৩৩টা cancer-এর পুরো note দেখায়।
- **Compare selected:** ক্রম অনুযায়ী টেবিল, Final gene আর সবচেয়ে শক্তিশালী cancer, আর একটা heatmap।
  - **Score:** GEPIA2 যে cancer-গুলোতে লাল বা সবুজ দাগ দিয়েছে, সেগুলোর |log2FC| যোগফল। log2FC = log2((tumor+1)/(normal+1))।
  - **কোন cancer গোনা হয়:** শুধু যেখানে tumor বা normal-এর median অন্তত ১ TPM।
  - **উঁচু bar বা কাঁচা TPM দিয়ে ক্রম হয় না।** এটা শুধু expression-এর পার্থক্য দেখায়, gene-টা জৈবিকভাবে গুরুত্বপূর্ণ কিনা তার প্রমাণ না।
- **Expression-এ এখন শুধু Gene notes দেখায়।** আগের Batch analysis লুকানো আছে, code মুছে ফেলা হয়নি।
- **বড় তালিকা (১০–২০০ gene):** category-র পাশের checkbox দিয়ে পুরো category একবারে select করা যায়।
  - **Compare টেবিল:** scroll হয়; #, Gene, Score বা Cancers affected-এর header-এ click করলে সেই অনুযায়ী সাজায়।
  - **Heatmap:** প্রথমে top ৩০টা gene, তারপর "Show more" (আরো ৩০টা) বা "Show all"।
  - **নতুন search হয় না:** Compare শুধু save করা ডেটা ব্যবহার করে, GEPIA2-এ নতুন কোনো search হয় না।
- **GEPIA পেজে নিশ্চিত হওয়া:** প্রতিটা gene save হলে panel-এ লেখা আসে "✓ GENE saved — N genes in Gene notes"।
- **Test:** `node tests/qsnotes-tests.js` (১৯টা, আসল NPTX2/EIF5AP4 পেজ-ডেটা দিয়ে)।
