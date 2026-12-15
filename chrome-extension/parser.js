/**
 * 설문지 마크다운 해석기
 *
 * docs/설문지.md 와 같은 형식을 읽어 폼에 넣을 항목 목록으로 바꿉니다.
 *
 *   # 제목                      → 폼 제목
 *   (제목 아래 첫 --- 까지)      → 폼 설명
 *   ## 1부. 기본 정보            → 구분 제목(섹션 머리글)
 *   ### 1. 질문 (하나만)         → 객관식 (하나 고르기)
 *   ### 4. 질문 (최대 3개)       → 체크박스 (여러 개, 최대 3개)
 *   ### 6. 질문 (모두 선택)      → 체크박스 (여러 개)
 *   - [ ] 선택지                 → 선택지
 *   - [ ] 기타: ________         → '기타' 직접 입력 칸
 *   선택지가 없는 질문           → 주관식 (장문형)
 *   질문 아래 일반 문장          → 질문 설명
 */
(function (global) {
  'use strict';

  const HINT_RE = /\(\s*(하나만|한\s*개만|모두\s*선택|복수\s*선택|여러\s*개|최대\s*(\d+)\s*개)\s*\)\s*$/;
  const CHECKBOX_RE = /^[-*+]\s+\[[ xX]?\]\s+(.+)$/;
  const OTHER_RE = /^(기타|other)\s*[:：]/i;

  function parseSurveyMarkdown(markdown) {
    const lines = String(markdown || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
    const result = { title: '', description: '', items: [], warnings: [] };
    const introLines = [];
    let phase = 'start'; // start → intro → body
    let current = null;

    const flush = () => {
      if (!current) return;
      finishQuestion(current, result.warnings);
      result.items.push(current);
      current = null;
    };

    for (const raw of lines) {
      const text = raw.trim();
      let m;

      if (!result.title && (m = text.match(/^#\s+(.+)$/))) {
        result.title = m[1].trim();
        phase = 'intro';
        continue;
      }
      if ((m = text.match(/^##\s+(.+)$/))) {
        flush();
        phase = 'body';
        result.items.push({ kind: 'section', title: m[1].trim() });
        continue;
      }
      if ((m = text.match(/^###\s+(.+)$/))) {
        flush();
        phase = 'body';
        current = { kind: 'question', title: m[1].trim(), options: [], other: false, helpLines: [] };
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(text)) {
        flush();
        if (phase === 'intro') phase = 'body';
        continue;
      }

      if (phase === 'intro') {
        introLines.push(raw.trimEnd());
        continue;
      }
      if (!current) continue;

      if ((m = text.match(CHECKBOX_RE))) {
        const label = m[1].trim();
        if (OTHER_RE.test(label)) current.other = true;
        else current.options.push(label);
        continue;
      }
      if (text.startsWith('>')) continue; // 답을 적는 빈 칸(인용문)은 건너뜀
      if (text) current.helpLines.push(text);
    }
    flush();

    result.description = tidyBlankLines(introLines).join('\n');

    if (!result.title) result.warnings.push('맨 위에 "# 제목" 줄이 없어요. 폼 제목은 바꾸지 않아요.');
    if (!result.items.some(it => it.kind === 'question')) {
      result.warnings.push('"### 1. 질문" 형식의 문항을 찾지 못했어요.');
    }
    return result;
  }

  function finishQuestion(q, warnings) {
    const hint = q.title.match(HINT_RE);
    const word = hint ? hint[1].replace(/\s+/g, ' ') : '';

    if (q.options.length === 0 && !q.other) {
      q.type = 'paragraph';
    } else if (hint && hint[2]) {
      q.type = 'multi';
      q.max = Number(hint[2]);
    } else if (/모두 선택|복수 선택|여러 개/.test(word)) {
      q.type = 'multi';
    } else {
      q.type = 'single';
    }

    q.helpText = q.helpLines.join(' ');
    delete q.helpLines;
    q.required = q.type !== 'paragraph';

    const seen = new Set();
    q.options = q.options.filter(opt => {
      if (seen.has(opt)) {
        warnings.push(`"${q.title}"에 같은 선택지 "${opt}"가 두 번 있어서 하나만 넣어요.`);
        return false;
      }
      seen.add(opt);
      return true;
    });
    if (q.type === 'multi' && q.max && q.max > q.options.length + (q.other ? 1 : 0)) {
      warnings.push(`"${q.title}"의 최대 개수(${q.max})가 선택지 수보다 많아요.`);
    }
  }

  function tidyBlankLines(lines) {
    const out = [];
    for (const line of lines) {
      if (!line.trim()) {
        if (out.length && out[out.length - 1] !== '') out.push('');
      } else {
        out.push(line);
      }
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    return out;
  }

  global.parseSurveyMarkdown = parseSurveyMarkdown;
})(typeof window !== 'undefined' ? window : globalThis);
