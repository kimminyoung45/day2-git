// 팝업은 구글 로그인 창이 뜨면 닫혀 버리기 때문에, 실제 입력은 여기(백그라운드)에서 합니다.
// 진행 상황은 chrome.storage.local 의 "lastRun" 에 적고, 팝업이 그것을 읽어 보여 줍니다.
importScripts('forms-api.js');

function setStatus(status) {
  return chrome.storage.local.set({ lastRun: Object.assign({ at: Date.now() }, status) });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'fill-form') return false;
  sendResponse({ accepted: true });
  run(msg);
  return false;
});

async function run({ tabId, formId, survey, options, fileName }) {
  await setStatus({ state: 'running', formId, fileName });
  try {
    const result = await FormsApi.fillForm(formId, survey, options);
    await setStatus({ state: 'done', formId, fileName, ...result });
    if (tabId) chrome.tabs.reload(tabId); // 새 문항이 보이도록 폼 화면을 새로 고침
  } catch (e) {
    await setStatus({ state: 'error', formId, fileName, message: e.message || String(e) });
  }
}
