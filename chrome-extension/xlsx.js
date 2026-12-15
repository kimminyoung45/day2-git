/**
 * 아주 작은 엑셀(.xlsx) 읽기·쓰기 도구 (외부 라이브러리 없음)
 *
 * .xlsx 파일은 XML 파일 여러 개를 zip으로 묶은 것입니다.
 * - writeXlsx(sheets) : 시트 목록 → .xlsx 바이트(Uint8Array)
 * - readXlsx(buffer)  : .xlsx 바이트 → { 시트이름: [[셀, 셀, ...], ...] }
 *
 * 읽을 때 압축 풀기는 크롬에 들어 있는 DecompressionStream 을 씁니다.
 */
(function (global) {
  'use strict';

  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');

  // ---- zip ----------------------------------------------------------------

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /** files: [{ name, data: Uint8Array }] → 압축하지 않은(stored) zip */
  function zip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // 파일 이름 UTF-8
      local.setUint16(8, 0, true);      // 압축 안 함
      local.setUint32(14, crc, true);
      local.setUint32(18, f.data.length, true);
      local.setUint32(22, f.data.length, true);
      local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, f.data);

      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, f.data.length, true);
      cen.setUint32(24, f.data.length, true);
      cen.setUint16(28, name.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + f.data.length;
    }
    const cenSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true);
    end.setUint32(16, offset, true);
    return concat([...parts, ...central, new Uint8Array(end.buffer)]);
  }

  async function unzip(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('엑셀(.xlsx) 파일이 아니에요.');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const out = {};
    for (let i = 0; i < count; i++) {
      if (view.getUint32(p, true) !== 0x02014b50) throw new Error('엑셀 파일이 손상된 것 같아요.');
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const localOffset = view.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      const raw = bytes.subarray(dataStart, dataStart + size);
      if (method === 0) out[name] = raw;
      else if (method === 8) out[name] = await inflate(raw);
      else throw new Error('지원하지 않는 압축 방식이에요.');
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  async function inflate(raw) {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function concat(arrays) {
    const total = arrays.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const a of arrays) { out.set(a, o); o += a.length; }
    return out;
  }

  // ---- 쓰기 ---------------------------------------------------------------

  const esc = s => String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function colName(i) {
    let s = '';
    for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }

  // 셀 스타일 번호: 0 기본, 1 머리글, 2 줄바꿈, 3 안내(회색 글씨)
  const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="3"><font><sz val="11"/><name val="맑은 고딕"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font>' +
    '<font><sz val="10"/><color rgb="FF6B7C82"/><name val="맑은 고딕"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0E6E8C"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  /**
   * sheet = {
   *   name, rows: [[값, ...]], widths: [열 너비...],
   *   headerRows: 머리글 줄 수(맨 위 고정, 머리글 스타일), wrap: true면 줄바꿈,
   *   noteRows: [회색 안내 글씨로 보일 줄 번호(0부터)],
   *   lists: [{ col, from, to, values: ['예', '아니오'] }]   // 드롭다운
   * }
   */
  function sheetXml(sheet) {
    const header = sheet.headerRows || 0;
    const notes = new Set(sheet.noteRows || []);
    let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    xml += '<sheetViews><sheetView workbookViewId="0">' +
      (header ? `<pane ySplit="${header}" topLeftCell="A${header + 1}" activePane="bottomLeft" state="frozen"/>` : '') +
      '</sheetView></sheetViews>';
    if (sheet.widths && sheet.widths.length) {
      xml += '<cols>' + sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    }
    xml += '<sheetData>';
    sheet.rows.forEach((row, r) => {
      const style = r < header ? 1 : notes.has(r) ? 3 : sheet.wrap ? 2 : 0;
      xml += `<row r="${r + 1}"${r < header ? ' ht="30" customHeight="1"' : ''}>`;
      row.forEach((v, c) => {
        if (v === null || v === undefined || v === '') return;
        const ref = colName(c) + (r + 1);
        if (typeof v === 'number') xml += `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
        else xml += `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      });
      xml += '</row>';
    });
    xml += '</sheetData>';
    if (sheet.lists && sheet.lists.length) {
      xml += `<dataValidations count="${sheet.lists.length}">` + sheet.lists.map(l => {
        const range = `${colName(l.col)}${l.from + 1}:${colName(l.col)}${l.to + 1}`;
        return `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="목록에서 골라 주세요" ` +
          `error="${esc(l.values.join(', '))} 중에서 골라 주세요." sqref="${range}">` +
          `<formula1>${esc('"' + l.values.join(',') + '"')}</formula1></dataValidation>`;
      }).join('') + '</dataValidations>';
    }
    return xml + '</worksheet>';
  }

  function writeXlsx(sheets) {
    const files = [];
    const add = (name, text) => files.push({ name, data: enc.encode(text) });
    add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '</Types>');
    add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>');
    add('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets>' + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
    add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>');
    add('xl/styles.xml', STYLES_XML);
    sheets.forEach((s, i) => add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
    return zip(files);
  }

  // ---- 읽기 ---------------------------------------------------------------

  function parseXml(bytes) {
    const doc = new DOMParser().parseFromString(dec.decode(bytes), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('엑셀 파일 안의 내용을 읽지 못했어요.');
    return doc;
  }

  const byTag = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
  const textOf = node => byTag(node, 't').map(t => t.textContent).join('');

  function colIndex(ref) {
    const letters = ref.replace(/[0-9]/g, '');
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function resolvePath(target) {
    if (target.startsWith('/')) return target.slice(1);
    const parts = ('xl/' + target).split('/');
    const out = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
    return out.join('/');
  }

  async function readXlsx(buffer) {
    const files = await unzip(buffer);
    if (!files['xl/workbook.xml']) throw new Error('엑셀(.xlsx) 파일이 아니에요.');

    const shared = files['xl/sharedStrings.xml'] ? byTag(parseXml(files['xl/sharedStrings.xml']), 'si').map(textOf) : [];
    const rels = {};
    if (files['xl/_rels/workbook.xml.rels']) {
      for (const r of byTag(parseXml(files['xl/_rels/workbook.xml.rels']), 'Relationship')) {
        rels[r.getAttribute('Id')] = resolvePath(r.getAttribute('Target'));
      }
    }

    const result = {};
    const sheets = byTag(parseXml(files['xl/workbook.xml']), 'sheet');
    sheets.forEach((s, i) => {
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const path = rels[rid] || `xl/worksheets/sheet${i + 1}.xml`;
      if (!files[path]) return;
      const rows = [];
      for (const row of byTag(parseXml(files[path]), 'row')) {
        const r = Number(row.getAttribute('r')) - 1;
        const cells = [];
        let next = 0;
        for (const c of byTag(row, 'c')) {
          const ref = c.getAttribute('r');
          const col = ref ? colIndex(ref) : next;
          next = col + 1;
          const type = c.getAttribute('t');
          const v = byTag(c, 'v')[0];
          let value = '';
          if (type === 's') value = shared[Number(v && v.textContent)] || '';
          else if (type === 'inlineStr') value = textOf(c);
          else if (type === 'b') value = v && v.textContent === '1';
          else if (v) value = type === 'str' || type === 'e' ? v.textContent : Number(v.textContent);
          cells[col] = value;
        }
        rows[isNaN(r) ? rows.length : r] = Array.from(cells, x => (x === undefined ? '' : x));
      }
      result[s.getAttribute('name')] = Array.from(rows, x => x || []);
    });
    return result;
  }

  global.Xlsx = { writeXlsx, readXlsx };
})(typeof window !== 'undefined' ? window : globalThis);
