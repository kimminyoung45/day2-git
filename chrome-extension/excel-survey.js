/**
 * 엑셀 설문 양식 ↔ 설문 데이터 변환
 *
 * 양식(.xlsx)에는 시트가 3개 있습니다.
 *   문항      : 한 줄에 질문 하나 (구분 | 질문 | 유형 | 필수 | 기타 칸 | 최대 선택 | 설명 | 선택지1 …)
 *   폼 정보   : 폼 제목, 폼 설명
 *   작성 방법 : 안내문 (읽을 때는 쓰지 않음)
 *
 * 설문 데이터 모양은 parser.js(마크다운 해석기)의 결과와 같습니다.
 */
(function (global) {
  'use strict';

  const TYPES = { single: '하나 고르기', multi: '여러 개 고르기', paragraph: '주관식(장문)', short: '주관식(단답)' };
  const CHOICE_COUNT = 12;
  const LAST_ROW = 200; // 드롭다운을 걸어 둘 마지막 줄
  const HEAD = ['구분 (1부, 2부…)', '질문', '유형', '필수', '기타 칸', '최대 선택', '설명 (질문 아래 작은 글씨)'];
  const HEADERS = HEAD.concat(Array.from({ length: CHOICE_COUNT }, (_, i) => `선택지${i + 1}`));

  const GUIDE = [
    ['작성 방법'],
    ['1. "문항" 시트에 질문을 한 줄에 하나씩 적습니다. 빈 줄은 건너뜁니다.'],
    ['2. 구분: "1부. 기본 정보"처럼 묶음 제목을 적으면 그 줄부터 새 묶음이 시작됩니다. 같은 묶음이면 비워 두세요.'],
    ['3. 유형: 하나 고르기 / 여러 개 고르기 / 주관식(장문) / 주관식(단답) 중에서 고릅니다. (칸을 누르면 목록이 나와요)'],
    ['4. 필수: 예 / 아니오. 비워 두면 고르는 문항은 "예", 주관식은 "아니오"가 됩니다.'],
    ['5. 기타 칸: "예"로 하면 응답자가 직접 적는 "기타:" 칸이 붙습니다. (고르는 문항만)'],
    ['6. 최대 선택: 여러 개 고르기에서 최대 몇 개까지인지 숫자로 적습니다. 폼에서는 질문 설명에 안내로 들어갑니다.'],
    ['7. 선택지1, 선택지2 … 칸에 보기를 하나씩 적습니다. 최대 12개까지 넣을 수 있습니다.'],
    ['8. "폼 정보" 시트에 폼 제목과 설명을 적습니다. 비워 두면 폼의 제목·설명을 바꾸지 않습니다.'],
    ['9. 다 적었으면 저장하고, 확장 프로그램 창에 이 파일을 올리세요.'],
    [''],
    ['※ 시트 이름("문항", "폼 정보")과 첫 줄의 머리글 이름은 바꾸지 마세요.']
  ];

  // ---- 설문 → 엑셀 --------------------------------------------------------

  /** survey 가 없으면 빈 양식을 만듭니다. */
  function buildTemplate(survey) {
    const rows = [HEADERS];
    if (survey) {
      let section = '';
      for (const it of survey.items) {
        if (it.kind === 'section') { section = it.title; continue; }
        const row = [section, it.title, TYPES[it.type] || TYPES.single, it.required ? '예' : '아니오',
          it.type === 'single' || it.type === 'multi' ? (it.other ? '예' : '아니오') : '',
          it.max || '', it.helpText || ''];
        rows.push(row.concat(it.options || []));
        section = '';
      }
    }

    const yesNo = ['예', '아니오'];
    const items = {
      name: '문항',
      rows,
      headerRows: 1,
      wrap: true,
      widths: [18, 46, 15, 8, 8, 10, 30].concat(Array(CHOICE_COUNT).fill(22)),
      lists: [
        { col: 2, from: 1, to: LAST_ROW, values: Object.values(TYPES) },
        { col: 3, from: 1, to: LAST_ROW, values: yesNo },
        { col: 4, from: 1, to: LAST_ROW, values: yesNo }
      ]
    };
    const info = {
      name: '폼 정보',
      rows: [
        ['항목', '내용'],
        ['폼 제목', survey ? survey.title : ''],
        ['폼 설명', survey ? survey.description : ''],
        [],
        ['', '폼 설명은 한 칸 안에서 Alt+Enter로 줄을 바꿀 수 있어요.']
      ],
      headerRows: 1,
      wrap: true,
      noteRows: [4],
      widths: [14, 80]
    };
    const guide = { name: '작성 방법', rows: GUIDE, headerRows: 1, widths: [110] };
    return Xlsx.writeXlsx([items, info, guide]);
  }

  // ---- 엑셀 → 설문 --------------------------------------------------------

  const clean = v => (v === undefined || v === null ? '' : String(v)).trim();

  function parseType(text, hasChoices) {
    const t = clean(text).replace(/\s+/g, '');
    if (!t) return hasChoices ? 'single' : 'paragraph';
    if (/여러|복수|체크/.test(t)) return 'multi';
    if (/단답/.test(t)) return 'short';
    if (/장문|주관/.test(t)) return 'paragraph';
    if (/하나|객관|단일|라디오/.test(t)) return 'single';
    return null;
  }

  function parseYesNo(v, fallback) {
    if (v === true || v === false) return v;
    const t = clean(v).toLowerCase();
    if (!t) return fallback;
    if (/^(예|네|o|y|yes|true|필수|1|○|v|✓|✔)$/.test(t)) return true;
    if (/^(아니오|아니요|아니|x|n|no|false|선택|0|×)$/.test(t)) return false;
    return null;
  }

  function findSheet(book, name) {
    const key = Object.keys(book).find(k => k.replace(/\s/g, '') === name.replace(/\s/g, ''));
    return key ? book[key] : null;
  }

  function workbookToSurvey(book) {
    const warnings = [];
    const sheet = findSheet(book, '문항') || book[Object.keys(book)[0]] || [];

    // 머리글 줄 찾기 ("질문" 칸이 있는 줄)
    let headRow = -1;
    for (let r = 0; r < Math.min(sheet.length, 10); r++) {
      if ((sheet[r] || []).some(v => clean(v) === '질문')) { headRow = r; break; }
    }
    if (headRow < 0) {
      return { title: '', description: '', items: [], warnings: ['"문항" 시트에서 "질문" 머리글을 찾지 못했어요. 확장 프로그램에서 받은 양식을 써 주세요.'] };
    }

    const head = sheet[headRow].map(clean);
    const col = prefix => head.findIndex(h => h.startsWith(prefix));
    const C = { section: col('구분'), question: col('질문'), type: col('유형'), required: col('필수'), other: col('기타'), max: col('최대'), help: col('설명') };
    const choiceCols = head.map((h, i) => (/^선택지\s*\d+/.test(h) ? i : -1)).filter(i => i >= 0);
    const get = (row, i) => (i >= 0 ? row[i] : '');

    const items = [];
    let section = '';
    for (let r = headRow + 1; r < sheet.length; r++) {
      const row = sheet[r] || [];
      const at = `${r + 1}행`;
      const sec = clean(get(row, C.section));
      const title = clean(get(row, C.question));
      if (sec && sec !== section) {
        items.push({ kind: 'section', title: sec });
        section = sec;
      }
      if (!title) {
        const leftovers = choiceCols.some(i => clean(row[i])) || clean(get(row, C.type));
        if (leftovers) warnings.push(`${at}: 질문 칸이 비어 있어서 건너뛰었어요.`);
        continue;
      }

      const options = [];
      for (const i of choiceCols) {
        const v = clean(row[i]);
        if (!v) continue;
        if (options.includes(v)) warnings.push(`${at}: 같은 선택지 "${v}"가 두 번 있어서 하나만 넣어요.`);
        else options.push(v);
      }

      let type = parseType(get(row, C.type), options.length > 0);
      if (!type) {
        warnings.push(`${at}: 유형 "${clean(get(row, C.type))}"을 알 수 없어서 "${TYPES.single}"로 넣어요.`);
        type = 'single';
      }
      const isChoice = type === 'single' || type === 'multi';

      let other = isChoice ? parseYesNo(get(row, C.other), false) : false;
      if (other === null) { warnings.push(`${at}: 기타 칸은 "예" 또는 "아니오"로 적어 주세요. "아니오"로 넣어요.`); other = false; }
      if (!isChoice && options.length) warnings.push(`${at}: 주관식이라 선택지는 넣지 않아요.`);
      if (isChoice && !options.length && !other) {
        warnings.push(`${at}: 고르는 문항인데 선택지가 없어서 건너뛰었어요.`);
        continue;
      }

      let required = parseYesNo(get(row, C.required), isChoice);
      if (required === null) { warnings.push(`${at}: 필수는 "예" 또는 "아니오"로 적어 주세요. "${isChoice ? '예' : '아니오'}"로 넣어요.`); required = isChoice; }

      const q = { kind: 'question', title, type, required, other, options: isChoice ? options : [], helpText: clean(get(row, C.help)) };
      const maxText = clean(get(row, C.max));
      if (maxText) {
        const max = Number(maxText.replace(/[^0-9]/g, ''));
        if (type !== 'multi') warnings.push(`${at}: 최대 선택은 "여러 개 고르기"에서만 써요.`);
        else if (!max) warnings.push(`${at}: 최대 선택은 숫자로 적어 주세요.`);
        else {
          q.max = max;
          if (max > options.length + (other ? 1 : 0)) warnings.push(`${at}: 최대 선택(${max})이 선택지 수보다 많아요.`);
        }
      }
      items.push(q);
    }

    // 질문이 하나도 없는 구분 제목은 뺍니다.
    const tidy = items.filter((it, i) => it.kind !== 'section' || (items[i + 1] && items[i + 1].kind === 'question'));

    let title = '';
    let description = '';
    const info = findSheet(book, '폼 정보');
    if (info) {
      for (const row of info) {
        const key = clean(row && row[0]).replace(/\s/g, '');
        if (key === '폼제목') title = clean(row[1]);
        if (key === '폼설명') description = clean(row[1]);
      }
    }
    if (!title) warnings.push('"폼 정보" 시트에 폼 제목이 없어서 폼 제목·설명은 바꾸지 않아요.');
    if (!tidy.some(it => it.kind === 'question')) warnings.push('넣을 질문이 하나도 없어요.');

    return { title, description, items: tidy, warnings };
  }

  async function readSurveyWorkbook(buffer) {
    return workbookToSurvey(await Xlsx.readXlsx(buffer));
  }

  global.ExcelSurvey = { buildTemplate, readSurveyWorkbook, workbookToSurvey, TYPES };
})(typeof window !== 'undefined' ? window : globalThis);
