// 팝업은 구글 로그인 창이나 다운로드 저장 창이 뜨면 닫혀 버립니다.
// 그래서 폼 입력과 엑셀 양식 다운로드는 여기(백그라운드)에서 합니다.
// 폼 입력 진행 상황은 chrome.storage.local 의 "lastRun" 에 적고, 팝업이 그것을 읽어 보여 줍니다.
importScripts('forms-api.js', 'parser.js', 'xlsx.js', 'excel-survey.js');

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function setStatus(status) {
  return chrome.storage.local.set({ lastRun: Object.assign({ at: Date.now() }, status) });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === 'fill-form') {
    sendResponse({ accepted: true });
    run(msg);
    return false;
  }
  if (msg.type === 'download-template') {
    downloadTemplate(!!msg.withSample).then(
      fileName => sendResponse({ ok: true, fileName }),
      e => sendResponse({ ok: false, message: e.message || String(e) })
    );
    return true; // 답을 나중에 보냄
  }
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

async function downloadTemplate(withSample) {
  let sample = null;
  if (withSample) {
    const res = await fetch(chrome.runtime.getURL('sample/survey-example.md'));
    if (!res.ok) throw new Error('예시 파일(sample/survey-example.md)을 찾지 못했어요.');
    sample = parseSurveyMarkdown(await res.text());
  }
  const bytes = ExcelSurvey.buildTemplate(sample);
  const fileName = withSample ? '설문지-예시-양식.xlsx' : '설문지-양식.xlsx';
  // 백그라운드에서는 blob 주소를 만들 수 없어서 data 주소로 내려받습니다.
  await chrome.downloads.download({
    url: `data:${XLSX_TYPE};base64,${toBase64(bytes)}`,
    filename: fileName,
    conflictAction: 'uniquify'
  });
  return fileName;
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
