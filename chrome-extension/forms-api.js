/**
 * 구글 Forms API 연결
 *
 * - getFormIdFromUrl : 열려 있는 탭 주소에서 폼 ID를 꺼냅니다.
 * - buildRequests    : 해석한 설문을 Forms API batchUpdate 요청 목록으로 바꿉니다.
 * - fillForm         : 로그인 → 폼 읽기 → 요청 보내기를 한 번에 합니다. (background.js에서 씁니다)
 */
(function (global) {
  'use strict';

  const API = 'https://forms.googleapis.com/v1/forms/';

  // 수정 화면 주소: https://docs.google.com/forms/d/<폼ID>/edit
  // (응답용 주소 /forms/d/e/... 는 다른 ID라서 쓸 수 없어요.)
  function getFormIdFromUrl(url) {
    const m = String(url || '').match(/^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?!e\/)([\w-]{20,})/);
    return m ? m[1] : null;
  }

  /**
   * @param survey   parseSurveyMarkdown() 결과
   * @param options  { startIndex, existingCount, replaceExisting, updateInfo, splitPages }
   */
  function buildRequests(survey, options) {
    const opt = Object.assign({ startIndex: 0, existingCount: 0, replaceExisting: false, updateInfo: true, splitPages: false }, options);
    const requests = [];

    if (opt.updateInfo && survey.title) {
      requests.push({
        updateFormInfo: {
          info: { title: survey.title, description: survey.description || '' },
          updateMask: 'title,description'
        }
      });
    }

    // 뒤에서부터 지워야 번호가 밀리지 않아요.
    let index = opt.startIndex;
    if (opt.replaceExisting) {
      for (let i = opt.existingCount - 1; i >= 0; i--) {
        requests.push({ deleteItem: { location: { index: i } } });
      }
      index = 0;
    }

    let firstSection = true;
    for (const it of survey.items) {
      const item = toApiItem(it, opt, firstSection);
      if (it.kind === 'section') firstSection = false;
      if (!item) continue;
      requests.push({ createItem: { item, location: { index: index++ } } });
    }
    return requests;
  }

  function toApiItem(it, opt, firstSection) {
    if (it.kind === 'section') {
      // 첫 구분은 폼 맨 앞이라 페이지를 나눌 필요가 없어요.
      if (opt.splitPages && !firstSection) return { title: it.title, pageBreakItem: {} };
      return { title: it.title, textItem: {} };
    }

    const item = { title: it.title };
    const help = [it.helpText, it.max ? `최대 ${it.max}개까지 골라 주세요.` : ''].filter(Boolean).join(' ');
    if (help) item.description = help;

    if (it.type === 'paragraph' || it.type === 'short') {
      item.questionItem = { question: { required: !!it.required, textQuestion: { paragraph: it.type === 'paragraph' } } };
      return item;
    }

    const options = it.options.map(value => ({ value }));
    if (it.other) options.push({ isOther: true });
    item.questionItem = {
      question: {
        required: !!it.required,
        choiceQuestion: { type: it.type === 'multi' ? 'CHECKBOX' : 'RADIO', options }
      }
    };
    return item;
  }

  // ---- 네트워크 ---------------------------------------------------------

  function getToken(interactive) {
    return new Promise((resolve, reject) => {
      chrome.identity.getAuthToken({ interactive }, result => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(friendlyAuthError(err.message)));
        const token = typeof result === 'string' ? result : result && result.token;
        if (!token) return reject(new Error('구글 로그인 토큰을 받지 못했어요.'));
        resolve(token);
      });
    });
  }

  function dropToken(token) {
    return new Promise(resolve => chrome.identity.removeCachedAuthToken({ token }, resolve));
  }

  function friendlyAuthError(msg) {
    if (/did not approve|canceled|cancelled/i.test(msg)) return '구글 로그인 창에서 허용하지 않았어요.';
    if (/bad client id|invalid_client|OAuth2 client/i.test(msg)) {
      return 'manifest.json의 client_id가 올바르지 않아요. README의 "Google Cloud 설정"을 확인해 주세요.';
    }
    return '구글 로그인 실패: ' + msg;
  }

  async function call(token, method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(friendlyApiError(res.status, data));
      e.status = res.status;
      throw e;
    }
    return data;
  }

  function friendlyApiError(status, data) {
    const msg = (data.error && data.error.message) || '';
    if (status === 401) return '로그인이 만료되었어요. 다시 시도해 주세요.';
    if (status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(data))) {
      return 'Google Cloud 프로젝트에서 "Google Forms API"가 꺼져 있어요. README의 설정 2번을 확인해 주세요.';
    }
    if (status === 403) return '이 폼을 수정할 권한이 없어요. 폼을 만든 계정으로 로그인했는지 확인해 주세요.';
    if (status === 404) return '폼을 찾지 못했어요. 폼 "수정" 화면에서 다시 시도해 주세요.';
    return `Forms API 오류 (${status}) ${msg}`;
  }

  async function withAuth(fn) {
    let token = await getToken(true);
    try {
      return await fn(token);
    } catch (e) {
      if (e.status !== 401) throw e;
      await dropToken(token);
      token = await getToken(true);
      return fn(token);
    }
  }

  async function fillForm(formId, survey, options) {
    return withAuth(async token => {
      const form = await call(token, 'GET', encodeURIComponent(formId));
      const existingCount = (form.items || []).length;
      const requests = buildRequests(survey, Object.assign({}, options, { startIndex: existingCount, existingCount }));
      if (!requests.length) throw new Error('넣을 내용이 없어요.');
      await call(token, 'POST', encodeURIComponent(formId) + ':batchUpdate', { includeFormInResponse: false, requests });
      return {
        created: requests.filter(r => r.createItem).length,
        deleted: requests.filter(r => r.deleteItem).length
      };
    });
  }

  global.FormsApi = { getFormIdFromUrl, buildRequests, fillForm };
})(typeof window !== 'undefined' ? window : globalThis);
