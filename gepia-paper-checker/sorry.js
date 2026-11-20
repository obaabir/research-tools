// Runs on Google's "unusual traffic" page (google.com/sorry/...).
// Only DETECTS the block for a query the checker opened, so the batch stops at once.
// It does not touch, solve or bypass the CAPTCHA — you solve it yourself.
(() => {
  let cont = '';
  try { cont = new URL(location.href).searchParams.get('continue') || ''; } catch (e) { return; }
  let target;
  try { target = new URL(cont); } catch (e) { return; }
  if (!/(^|\.)scholar\.google\./.test(target.hostname)) return;
  if (target.searchParams.get('gpc') !== '1') return;
  const q = (target.searchParams.get('q') || '').trim().replace(/\s+/g, ' ');
  if (!q) return;
  chrome.storage.local.set({ ['sqblock:' + q]: { at: Date.now(), url: location.href } });
  try { chrome.runtime.sendMessage({ type: 'focusMe' }); } catch (e) {}
})();
