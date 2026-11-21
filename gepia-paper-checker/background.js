// Small helper: tab focus/close for Scholar tabs, and opening the dashboard.
// (No research data is fetched here — Google Scholar is read only by scholar.js in a normal tab.)
const DASH = chrome.runtime.getURL('dashboard.html');

function focusTab(tabId) {
  if (!tabId) return;
  chrome.tabs.update(tabId, { active: true }, tab => {
    if (chrome.runtime.lastError || !tab) return;
    chrome.windows.update(tab.windowId, { focused: true });
  });
}

async function openDashboard(focus) {
  const tabs = await chrome.tabs.query({ url: DASH + '*' });
  if (tabs.length) { if (focus) focusTab(tabs[0].id); return tabs[0].id; }
  const tab = await chrome.tabs.create({ url: DASH, active: !!focus });
  return tab.id;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'focusTab') focusTab(msg.tabId);
  if (msg.type === 'focusMe' && sender.tab) focusTab(sender.tab.id);
  if (msg.type === 'closeMe' && sender.tab) chrome.tabs.remove(sender.tab.id);
  if (msg.type === 'openPage' && /^[a-z]+\.html$/.test(msg.page)) {
    const url = chrome.runtime.getURL(msg.page);
    chrome.tabs.query({ url: url + '*' }).then(tabs => {
      if (tabs.length) { focusTab(tabs[0].id); chrome.tabs.reload(tabs[0].id); } else chrome.tabs.create({ url, active: true });
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'openGepiaGeneral') {           // Expression notes: the GEPIA2 Quick Search page
    const url = 'http://gepia2.cancer-pku.cn/#general';
    chrome.tabs.query({ url: 'http://gepia2.cancer-pku.cn/*' }).then(tabs => {
      if (tabs.length) chrome.tabs.update(tabs[0].id, { url, active: true }, t => t && chrome.windows.update(t.windowId, { focused: true }));
      else chrome.tabs.create({ url, active: true });
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'openDashboard') { openDashboard(msg.focus).then(id => sendResponse({ ok: true, tabId: id })); return true; }
});

// Toolbar icon -> dashboard
chrome.action.onClicked.addListener(() => openDashboard(true));
