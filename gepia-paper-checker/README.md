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
