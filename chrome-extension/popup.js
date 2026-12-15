(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const TYPE_NAME = { single: '하나 고르기', multi: '여러 개', paragraph: '장문', short: '단답' };
  const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const hasChrome = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;

  let tab = null;
  let formId = null;
  let survey = null;
  let fileName = '';
  let configured = true;

  init();

  async function init() {
    showVersion();
    $('dlBlank').addEventListener('click', () => downloadTemplate(false));
    $('dlSample').addEventListener('click', () => downloadTemplate(true));

    if (hasChrome) {
      const clientId = ((chrome.runtime.getManifest().oauth2 || {}).client_id) || '';
      configured = /\.apps\.googleusercontent\.com$/.test(clientId) && !clientId.startsWith('여기에');
      $('setupBox').hidden = configured;

      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      formId = FormsApi.getFormIdFromUrl(tab && tab.url);
    }
    showFormState();

    $('file').addEventListener('change', e => e.target.files[0] && loadFile(e.target.files[0]));
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => e.dataTransfer.files[0] && loadFile(e.dataTransfer.files[0]));

    $('optReplace').addEventListener('change', updateButton);
    $('go').addEventListener('click', start);

    if (hasChrome) {
      const { lastRun } = await chrome.storage.local.get('lastRun');
      if (lastRun && lastRun.formId === formId) showStatus(lastRun);
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.lastRun) showStatus(changes.lastRun.newValue);
      });
    }
    updateButton();
  }

  function showFormState() {
    const el = $('formState');
    if (formId) {
      el.className = 'state ok';
      el.textContent = (tab.title || '구글 폼').replace(/ - Google (Forms|설문지)$/, '') + ' (수정 화면)';
    } else {
      el.className = 'state bad';
      el.textContent = '구글 폼 "수정" 화면(docs.google.com/forms/d/…/edit)을 열어 둔 채로 눌러 주세요.';
    }
  }

  async function showVersion() {
    let version = '';
    if (hasChrome) version = chrome.runtime.getManifest().version;
    else version = await fetch('manifest.json').then(r => r.json()).then(m => m.version).catch(() => '');
    $('version').textContent = version ? 'v' + version : '';
  }

  async function downloadTemplate(withSample) {
    if (hasChrome) {
      // 다운로드가 시작되면 팝업이 닫힐 수 있어서 백그라운드에 맡깁니다.
      showStatus({ state: 'running', message: '양식을 만드는 중이에요…' });
      try {
        const res = await chrome.runtime.sendMessage({ type: 'download-template', withSample });
        if (!res || !res.ok) throw new Error((res && res.message) || '백그라운드에서 답이 없어요.');
        showStatus({ state: 'done', message: `"${res.fileName}"을(를) 다운로드 폴더에 저장했어요. 엑셀로 열어 적어 주세요.` });
      } catch (e) {
        showStatus({ state: 'error', message: '양식을 만들지 못했어요. ' + e.message });
      }
      return;
    }
    // 확장 프로그램 밖(미리보기)에서 열었을 때
    try {
      let sample = null;
      if (withSample) {
        const md = await fetch('sample/survey-example.md').then(r => {
          if (!r.ok) throw new Error('예시 파일을 찾지 못했어요.');
          return r.text();
        });
        sample = parseSurveyMarkdown(md);
      }
      const bytes = ExcelSurvey.buildTemplate(sample);
      const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_TYPE }));
      const a = Object.assign(document.createElement('a'), {
        href: url,
        download: withSample ? '설문지-예시-양식.xlsx' : '설문지-양식.xlsx'
      });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      showStatus({ state: 'error', message: '양식을 만들지 못했어요. ' + e.message });
    }
  }

  async function loadFile(file) {
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith('.xls')) {
        throw new Error('옛날 엑셀 형식(.xls)은 읽을 수 없어요. 엑셀에서 "다른 이름으로 저장" → "Excel 통합 문서(.xlsx)"로 저장해 주세요.');
      }
      survey = name.endsWith('.xlsx')
        ? await ExcelSurvey.readSurveyWorkbook(await file.arrayBuffer())
        : parseSurveyMarkdown(await file.text());
    } catch (e) {
      survey = null;
      $('previewBox').hidden = true;
      $('optionBox').hidden = true;
      updateButton();
      showStatus({ state: 'error', message: e.message || '파일을 읽지 못했어요.' });
      return;
    }
    fileName = file.name;
    $('status').hidden = true;
    $('dropText').innerHTML = '';
    $('dropText').append('📄 ', Object.assign(document.createElement('b'), { textContent: file.name }), document.createElement('br'), '다른 파일을 고르려면 다시 누르세요');
    renderPreview();
    updateButton();
  }

  function renderPreview() {
    const questions = survey.items.filter(it => it.kind === 'question');
    const sections = survey.items.length - questions.length;
    $('summary').textContent = `${survey.title || '(제목 없음)'} · 문항 ${questions.length}개` + (sections ? ` · 구분 ${sections}개` : '');

    const list = $('items');
    list.innerHTML = '';
    for (const it of survey.items) {
      const li = document.createElement('li');
      if (it.kind === 'section') {
        li.className = 'section';
        li.textContent = it.title;
      } else {
        const badge = document.createElement('span');
        badge.className = 'badge ' + it.type;
        badge.textContent = TYPE_NAME[it.type];
        const meta = document.createElement('div');
        meta.className = 'meta';
        const bits = [];
        if (it.options.length) bits.push(`선택지 ${it.options.length}개`);
        if (it.other) bits.push('기타 칸');
        if (it.max) bits.push(`최대 ${it.max}개`);
        bits.push(it.required ? '필수' : '선택');
        meta.textContent = bits.join(' · ');
        li.append(badge, it.title, meta);
      }
      list.append(li);
    }

    const warn = $('warnings');
    warn.innerHTML = '';
    for (const w of survey.warnings) warn.append(Object.assign(document.createElement('li'), { textContent: w }));

    $('previewBox').hidden = false;
    $('optionBox').hidden = false;
  }

  function updateButton() {
    const btn = $('go');
    const replace = $('optReplace').checked;
    btn.textContent = replace ? '기존 문항 지우고 입력하기' : '폼에 입력하기';
    btn.classList.toggle('danger', replace);
    const ready = !!survey && survey.items.some(it => it.kind === 'question');
    btn.disabled = !(hasChrome && configured && formId && ready);

    // 왜 막혔는지 알려 주기 (먼저 해야 할 것부터)
    let why = '';
    if (!hasChrome) why = '확장 프로그램으로 연 창이 아니에요. 크롬 툴바의 아이콘을 눌러 열어 주세요.';
    else if (!configured) why = 'manifest.json 에 client_id 가 아직 없어요. README.md 의 "처음 한 번 하는 설정"을 마친 뒤 확장 프로그램을 새로고침해 주세요.';
    else if (!formId) why = '지금 탭이 구글 폼 "수정" 화면이 아니에요. 폼 수정 화면(docs.google.com/forms/d/…/edit)을 연 채로 아이콘을 다시 눌러 주세요.';
    else if (!survey) why = '설문 파일(엑셀 양식)을 먼저 올려 주세요.';
    else if (!ready) why = '올린 파일에서 질문을 찾지 못했어요. 위의 빨간 안내를 확인해 주세요.';
    const whyEl = $('why');
    whyEl.textContent = why;
    whyEl.hidden = !why;
  }

  async function start() {
    const options = {
      updateInfo: $('optInfo').checked,
      splitPages: $('optPages').checked,
      replaceExisting: $('optReplace').checked
    };
    $('go').disabled = true;
    showStatus({ state: 'running' });
    await chrome.runtime.sendMessage({ type: 'fill-form', tabId: tab.id, formId, survey, options, fileName });
  }

  function showStatus(s) {
    if (!s) return;
    const el = $('status');
    el.hidden = false;
    el.className = 'status ' + s.state;
    if (s.message && s.state !== 'error') {
      el.textContent = s.message;
    } else if (s.state === 'running') {
      el.textContent = '폼에 넣는 중이에요… 구글 로그인 창이 뜨면 허용해 주세요. 이 창이 닫혀도 계속 진행돼요.';
    } else if (s.state === 'done') {
      el.textContent = `완료! 문항과 구분 제목 ${s.created}개를 넣었어요` + (s.deleted ? ` (기존 ${s.deleted}개 삭제)` : '') +
        '. 폼 화면을 새로 고쳤어요.';
      updateButton();
    } else {
      el.textContent = '실패: ' + (s.message || '알 수 없는 오류');
      updateButton();
    }
  }
})();
