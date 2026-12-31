/* NoteBook 前端｜工具栏快捷键 / 拖文件导入
 * 原 app.js 第 5370–5827 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  工具栏与快捷键
 * ================================================================ */

/* 「＋」弹出菜单已取消：所有内容块按钮都平铺在顶栏第二行，这里保留空实现给旧调用点 */
function closeInsertMenu() {}


/* 真正执行插入：工具栏按钮和「＋」菜单共用 */
function runInsert(kind, ev) {
  if (kind === 'image') { el.fileInput.click(); return; }
  if (kind === 'emoji') { openDrawer('emoji'); return; }
  if (kind === 'bold') { wrapSelection('**', '**', '加粗文字'); return; }
  if (kind === 'italic') { wrapSelection('*', '*', '斜体文字'); return; }
  if (kind === 'code') { wrapSelection('`', '`', '代码'); return; }
  if (kind === 'sup') { wrapSelection('^', '^', '2'); return; }
  if (kind === 'sub') { wrapSelection('~', '~', '2'); return; }
  if (kind === 'link') { insertLink(); return; }
  if (kind === 'strike') { wrapSelection('~~', '~~', '删除线文字'); return; }
  if (kind === 'mark') { wrapSelection('==', '==', '高亮文字'); return; }
  if (kind === 'ul') { applyListPrefix('ul'); return; }
  if (kind === 'ol') { applyListPrefix('ol'); return; }
  if (kind === 'checklist') { applyListPrefix('task'); return; }
  if (kind === 'date') { insertDateTime(!!(ev && ev.shiftKey)); return; }
  if (kind === 'symbols') { toggleSymbolPanel(); return; }
  if (kind === 'mermaid') {
    const list = MERMAID_TEMPLATES;
    insertSnippet(list[mermaidSeq % list.length]);
    mermaidSeq += 1;
    toast('流程图 / 时序图 / 甘特图 / 思维导图 轮换插入');
    return;
  }
  const snippet = SNIPPETS[kind];
  if (snippet) insertSnippet(snippet);
}

/* ================================================================
 *  顶栏第二行格式条：行内格式 + 全部内容块按钮都常驻这一行
 * ================================================================ */

const fmtRow = document.getElementById('fmt-row');

if (fmtRow) {
  // mousedown 拦掉，按钮点下去不夺焦，编辑器里的选区还在（行内包裹全靠这个）
  fmtRow.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-insert]')) event.preventDefault();
  });
  fmtRow.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-insert]');
    if (!btn) return;
    runInsert(btn.dataset.insert, event);
  });
  // 按钮多到放不下时，右端渐隐提示还能横滚（内容够宽时什么都不会出现）
  const syncRowFade = () => {
    const can = fmtRow.scrollWidth > fmtRow.clientWidth + 1;
    fmtRow.classList.toggle('is-scrollable', can);
    fmtRow.classList.toggle('at-start', fmtRow.scrollLeft <= 1);
    fmtRow.classList.toggle('at-end', fmtRow.scrollLeft + fmtRow.clientWidth >= fmtRow.scrollWidth - 1);
  };
  syncRowFade();
  fmtRow.addEventListener('scroll', syncRowFade, { passive: true });
  window.addEventListener('resize', syncRowFade);
}


el.fileInput.addEventListener('change', async () => {
  const file = el.fileInput.files && el.fileInput.files[0];
  el.fileInput.value = '';
  if (file) await insertImage(file);
});

/* 缺失附件占位卡上的「重新指定文件」：选本地文件 → 上传 → 把正文里旧引用整条换成新路径 */
el.preview.addEventListener('click', (event) => {
  const pick = event.target.closest('.missing-pick');
  if (!pick) return;
  const src = pick.dataset.src || '';
  if (!assetRefName(src)) return;
  missPendingSrc = src;
  el.missPicker.value = '';
  el.missPicker.click();
});

el.missPicker.addEventListener('change', async () => {
  const file = el.missPicker.files && el.missPicker.files[0];
  el.missPicker.value = '';
  const src = missPendingSrc;
  missPendingSrc = null;
  if (!file || !src) return;
  const kind = assetKind(file);
  if (!kind) { toast('不支持的文件类型', true); return; }
  const data = await uploadAssetFile(file);
  if (!data || !data.path) return;
  const { text, count } = replaceMissingRef(
    el.editor.value, src, data.path, kind, assetAlt(file, kind),
  );
  if (!count) {
    toast('文件已传进 assets，但正文里没找到这条引用（可能刚改过），请手动替换', true);
    return;
  }
  applyText(text, el.editor.selectionStart || 0, { force: true });
  toast(`已重新指定为 ${data.path}，替换了 ${count} 处引用`);
});

el.editor.addEventListener('input', markEdited);

if (el.btnClean) el.btnClean.addEventListener('click', cleanHtmlInNote);

/* ---------- 编辑器输入增强：表格 Tab / 智能续行 / 快捷包格式 ---------- */

function lineBoundsAt(pos) {
  const value = el.editor.value;
  const start = value.lastIndexOf('\n', pos - 1) + 1;
  let end = value.indexOf('\n', pos);
  if (end < 0) end = value.length;
  return { value, start, end };
}

/** 表格行里 Tab 跳单元格；返回 true 表示已处理 */
function tableMove(shift) {
  const pos = el.editor.selectionStart;
  const { value, start, end } = lineBoundsAt(pos);
  const line = value.slice(start, end);
  if (!/^\s*\|/.test(line.trim())) return false;

  const pipes = [];
  for (let i = 0; i < line.length; i += 1) if (line[i] === '|') pipes.push(i);
  if (pipes.length < 2) return false;

  const rel = pos - start;
  let idx = -1;
  if (shift) {
    for (let i = pipes.length - 1; i >= 0; i -= 1) {
      if (pipes[i] < rel) { idx = i; break; }
    }
    if (idx < 1) return false;      // 已经在第一格
    idx -= 1;
  } else {
    if (rel <= pipes[0]) idx = 0;   // 光标停在行首的 | 之前：直接进第一格
    else {
      for (let i = 0; i < pipes.length; i += 1) {
        if (pipes[i] > rel) { idx = i; break; }
      }
    }
    if (idx < 0) return false;      // 已经在最后一格
    // 命中的是收尾的那个 |（行末）：说明已经走到最后一格了，交给调用方补新行
    if (idx === pipes.length - 1) return false;
  }

  let target = pipes[idx] + 1;
  while (target < line.length && line[target] === ' ') target += 1;
  el.editor.setSelectionRange(start + target, start + target);
  return true;
}

/** 在当前表格行后面补一行等列数的空单元格（表头则插到分隔行之后）；返回 true 表示已处理 */
function insertTableRowAfterCaret() {
  const s = el.editor.selectionStart;
  const e = el.editor.selectionEnd;
  if (s !== e) return false;
  const { value, start, end } = lineBoundsAt(s);
  // 用整行判断而不是「行首到光标」：在单元格末尾（最后一个 | 之前）按回车/ Tab 时，
  // 光标前的片段并不以 | 结尾，按片段判断会漏掉，于是回车直接换成普通换行、把表格拆散
  const line = value.slice(start, end);
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return false;
  const cols = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').length;
  if (cols < 1) return false;
  let insertAt = end;
  // 当前行是表头时，下一行是分隔行（| --- |），新行要插在分隔行之后，否则表格结构会被破坏
  if (end < value.length) {
    const nextEnd = value.indexOf('\n', end + 1);
    const nextLine = value.slice(end + 1, nextEnd < 0 ? value.length : nextEnd);
    if (/^\s*\|[-:|\s]+\|\s*$/.test(nextLine)) insertAt = nextEnd < 0 ? value.length : nextEnd;
  }
  const filler = '\n|' + '   |'.repeat(cols);
  applyText(value.slice(0, insertAt) + filler + value.slice(insertAt), insertAt + 2);
  return true;
}

/** 光标是否在管道表格的行里 */
function inTableLine(pos) {
  const { value, start } = lineBoundsAt(typeof pos === 'number' ? pos : el.editor.selectionStart);
  return /^\s*\|/.test(value.slice(start, value.indexOf('\n', start) < 0 ? value.length : value.indexOf('\n', start)).trim());
}

/** Enter 智能续行：列表 / 任务 / 引用 / 表格；返回 true 表示已处理 */
function smartEnter() {
  const s = el.editor.selectionStart;
  const e = el.editor.selectionEnd;
  if (s !== e) return false;
  // 代码块里一律不续行：否则 ``` 里的 | a | b | 会被塞进一行空单元格、`- x` 会被加上列表前缀
  if (caretInFence(s)) return false;

  const { value, start } = lineBoundsAt(s);
  const line = value.slice(start, s);

  // 表格：补一行等列数的空单元格（整行判断，光标不必停在最后一个 | 之后）
  if (inTableLine(s)) return insertTableRowAfterCaret();

  // 列表 / 任务
  const m = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/.exec(line);
  if (m) {
    const [, indent, marker, , body] = m;
    const task = /^\[([ xX])\]\s*(.*)$/.exec(body);
    const contentPart = task ? task[2] : body;
    if (!contentPart.trim()) {   // 空项（含空的 - [ ]）：回车直接结束列表
      applyText(value.slice(0, start) + value.slice(s), start);
      return true;
    }
    let cont = marker;
    const num = /^(\d+)([.)])$/.exec(marker);
    if (num) cont = `${Number(num[1]) + 1}${num[2]}`;
    const insert = `\n${indent}${cont} ${task ? '[ ] ' : ''}`;
    applyText(value.slice(0, s) + insert + value.slice(e), s + insert.length);
    return true;
  }

  // 引用
  const q = /^(\s*)(>+)\s?(.*)$/.exec(line);
  if (q) {
    if (!q[3].trim()) {           // 空引用：回车退出引用
      applyText(value.slice(0, start) + value.slice(s), start);
      return true;
    }
    const insert = `\n${q[1]}${q[2]} `;
    applyText(value.slice(0, s) + insert + value.slice(e), s + insert.length);
    return true;
  }

  return false;
}

/** 用标记包住选中文本（没有选中就插入占位词并选中它） */
/* ---------- 列表前缀：无序 / 有序 / 任务（支持多行选区与再次点击取消） ---------- */

const LIST_PREFIX_RE = /^(\s*)(?:([-*+])\s+\[[ xX]\]\s+|([-*+])\s+|(\d+)\.\s+)/;

/** 拆出一行的缩进、列表类型、正文 */
function splitListPrefix(line) {
  const m = LIST_PREFIX_RE.exec(line);
  if (!m) {
    // 普通行也把行首空白当成缩进，加前缀时不能把它挤到前缀后面（嵌套子项靠这个）
    const ind = /^\s*/.exec(line)[0];
    return { indent: ind, kind: 'none', body: line.slice(ind.length) };
  }
  const kind = m[2] ? 'task' : (m[3] ? 'ul' : 'ol');
  return { indent: m[1] || '', kind, body: line.slice(m[0].length) };
}

/**
 * 给选中的每一行套上列表前缀；全部已经是同一类型时再点一次则去掉。
 * 有序列表按行序自动 1. 2. 3.，已有缩进保留（嵌套列表不会被拍平）。
 */
function applyListPrefix(style) {
  const ed = el.editor;
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  if (caretInFence(s)) { toast('代码块里不改列表前缀', true); return; }
  const value = ed.value;
  const from = value.lastIndexOf('\n', s - 1) + 1;
  let to = value.indexOf('\n', e);
  if (to < 0) to = value.length;
  const block = value.slice(from, to);
  const lines = block.split('\n');
  const allSame = lines.every((line) => splitListPrefix(line).kind === style);
  const out = lines.map((line, i) => {
    const p = splitListPrefix(line);
    if (allSame) return p.indent + p.body;
    if (style === 'ol') return p.indent + `${i + 1}. ` + p.body;
    return p.indent + (style === 'task' ? '- [ ] ' : '- ') + p.body;
  });
  const next = out.join('\n');
  if (next === block) return;
  applyText(value.slice(0, from) + next + value.slice(to), [from, from + next.length]);
  ed.focus();
}

/* ---------- 特殊符号面板：箭头 / 数学 / 单位 / 希腊字母 ---------- */

const SYMBOL_GROUPS = [
  { name: '箭头', list: ['→', '←', '↑', '↓', '↔', '⇒', '⇐', '⇔', '↗', '↘', '↖', '↙', '⟶', '⟵'] },
  { name: '比较 / 数学', list: ['≠', '≈', '≤', '≥', '≡', '±', '∓', '×', '÷', '∞', '√', '∑', '∫', '∂', '∇', '∈', '∉', '⊂', '⊃', '∪', '∩', '∴', '∵', '∝'] },
  { name: '单位 / 物理', list: ['°', '℃', '℉', '‰', '′', '″', 'μm', 'mm', 'cm', 'km', 'Ω', 'Δ', 'Hz', 'kHz', 'dB', 'ms', 'GB'] },
  { name: '希腊字母', list: ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ', 'μ', 'ν', 'ξ', 'π', 'ρ', 'σ', 'τ', 'υ', 'φ', 'χ', 'ψ', 'ω', 'Δ', 'Σ', 'Φ', 'Ψ', 'Ω'] },
  { name: '常用', list: ['·', '…', '—', '–', '§', '¶', '※', '☆', '★', '✓', '✗', '•', '①', '②', '③', '④', '%'] },
];

const symMenu = document.getElementById('sym-menu');
const symBody = document.getElementById('sym-body');
const symBtn = document.querySelector('#fmt-row [data-insert="symbols"]');

function buildSymbolPanel() {
  if (!symBody || symBody.dataset.built === '1') return;
  const frag = document.createDocumentFragment();
  for (const group of SYMBOL_GROUPS) {
    const head = document.createElement('div');
    head.className = 'sym-group';
    head.textContent = group.name;
    frag.appendChild(head);
    const grid = document.createElement('div');
    grid.className = 'sym-grid';
    for (const ch of group.list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sym-cell';
      b.dataset.sym = ch;
      b.textContent = ch;
      grid.appendChild(b);
    }
    frag.appendChild(grid);
  }
  symBody.appendChild(frag);
  symBody.dataset.built = '1';
}

/** 面板挂在 body 上、用 fixed 定位：格式条是横向滚动容器，absolute 会被裁掉 */
function placeSymbolPanel() {
  if (!symMenu || !symBtn) return;
  const r = symBtn.getBoundingClientRect();
  const mw = symMenu.offsetWidth;
  const mh = symMenu.offsetHeight;
  let left = r.left;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (left < 8) left = 8;
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  symMenu.style.left = `${Math.round(left)}px`;
  symMenu.style.top = `${Math.round(top)}px`;
}

function closeSymbolPanel() {
  if (!symMenu || symMenu.hidden) return;
  symMenu.hidden = true;
  if (symBtn) symBtn.setAttribute('aria-expanded', 'false');
}

function toggleSymbolPanel() {
  if (!symMenu) return;
  buildSymbolPanel();
  if (!symMenu.hidden) { closeSymbolPanel(); return; }
  symMenu.hidden = false;
  if (symBtn) symBtn.setAttribute('aria-expanded', 'true');
  placeSymbolPanel();
}

/** 插入一个符号：不包任何 markdown，就按字面插到光标处（面板保持打开，方便连着点几个） */
function insertSymbol(ch) {
  const ed = el.editor;
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  const value = ed.value;
  applyText(value.slice(0, s) + ch + value.slice(e), s + ch.length);
  ed.focus();
}

if (symMenu && symBody) {
  // 面板里的按钮按下时拦掉默认行为：否则焦点一跳，编辑器里的选区就没了
  symMenu.addEventListener('mousedown', (event) => {
    if (event.target.closest('.sym-cell')) event.preventDefault();
  });
  symMenu.addEventListener('click', (event) => {
    const cell = event.target.closest('.sym-cell');
    if (!cell) return;
    insertSymbol(cell.dataset.sym);
    placeSymbolPanel();
  });
  document.addEventListener('click', (event) => {
    if (symMenu.hidden) return;
    if (event.target.closest('#sym-menu') || event.target.closest('[data-insert="symbols"]')) return;
    closeSymbolPanel();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !symMenu.hidden) { closeSymbolPanel(); el.editor.focus(); }
  });
  window.addEventListener('resize', () => { if (!symMenu.hidden) placeSymbolPanel(); });
}

function wrapSelection(before, after, placeholder) {
  const value = el.editor.value;
  const s = el.editor.selectionStart;
  const e = el.editor.selectionEnd;
  const sel = value.slice(s, e) || placeholder;
  const next = value.slice(0, s) + before + sel + after + value.slice(e);
  const innerStart = s + before.length;
  const innerEnd = innerStart + sel.length;
  applyText(next, [innerStart, innerEnd]);
  el.editor.focus();
}

function insertLink() {
  const value = el.editor.value;
  const s = el.editor.selectionStart;
  const e = el.editor.selectionEnd;
  const text = value.slice(s, e) || '链接文字';
  const next = `${value.slice(0, s)}[${text}](url)${value.slice(e)}`;
  const urlStart = s + text.length + 3;   // [ + text + ](
  applyText(next, [urlStart, urlStart + 3]);
  el.editor.focus();
}

/* ---------- Ctrl+1~6 标题 / Ctrl+0 正文 ---------- */

/** 按当前行前缀切换标题级别；同级再按一次取消。只改光标所在那一行，光标随前缀平移 */
function toggleHeading(level) {
  const ed = el.editor;
  const s = ed.selectionStart;
  if (caretInFence(s)) return;          // 代码块里的 # 是注释，不能当标题
  if (inTableLine(s)) return;           // 表格行加 # 会把表拆散
  const { value, start, end } = lineBoundsAt(s);
  const line = value.slice(start, end);
  const m = /^(#{1,6})(?=\s|$)(\s*)/.exec(line);
  const cur = m ? m[1].length : 0;
  const next = level === 0 || cur === level ? '' : `${'#'.repeat(level)} `;
  const body = line.slice(m ? m[0].length : 0);
  const newLine = next + body;
  if (newLine === line) return;
  const rel = Math.max(0, s - start - (m ? m[0].length : 0));
  const caret = start + Math.min(newLine.length, next.length + rel);
  replaceEditorText(newLine, start, end, caret, caret);
  markEdited();
}

/* ---------- 行首 Backspace：退列表 / 引用 / 缩进层级 ---------- */

/** 光标在行首缩进或列表 / 引用 / 任务前缀里时，退一级而不是删一个字。返回 true 表示已处理 */
function outdentLinePrefix() {
  const ed = el.editor;
  const s = ed.selectionStart;
  if (s !== ed.selectionEnd) return false;
  if (caretInFence(s)) return false;    // 代码块里 "- " 是代码，不是列表
  const { value, start, end } = lineBoundsAt(s);
  const line = value.slice(start, end);
  const rel = s - start;

  const m = /^(\s*)(?:(?:>\s?)|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/.exec(line);
  if (!m) return false;
  const indentLen = m[1].length;
  const markerEnd = m[0].length;

  let delLen = 0;
  if (rel <= 0) {
    // 行首：有缩进先退缩进（一次一级），否则摘掉列表 / 引用标记
    delLen = indentLen > 0 ? Math.min(2, indentLen) : markerEnd;
  } else if (rel <= indentLen) {
    delLen = rel;                     // 光标在缩进里：把它前面的空白删掉
  } else if (rel <= markerEnd) {
    delLen = markerEnd;               // 光标在标记里：整个标记摘掉，正文保留
  } else {
    return false;                     // 已经在正文里，正常删一个字符
  }
  if (!delLen) return false;
  replaceEditorText('', start, start + delLen, start, start);
  markEdited();
  return true;
}

/* ---------- 表格竖线对齐 ---------- */

const TABLE_SEP_RE = /^:?-+:?$/;

/** 全角 / 宽字符按 2 个显示宽度算，否则对齐后会歪 */
function dispWidth(str) {
  let w = 0;
  for (const ch of String(str)) {
    w += /[\u1100-\u115F\u2E80-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1;
  }
  return w;
}

/** 按未转义的 | 拆单元格（首尾管道不算内容，`\|` 保留原样） */
function splitPipeCells(line) {
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') { cur += '\\|'; i += 1; continue; }
    if (ch === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function isSepCells(cells) {
  return !!cells && cells.length > 0
    && cells.every((c) => TABLE_SEP_RE.test(c.replace(/\s/g, '')))
    && cells.some((c) => c.includes('-'));
}

/** 收集光标所在的整张管道表（上下连成一片的 | 行）；不在表里返回 null */
function collectTableBlock(pos) {
  const value = el.editor.value;
  const lineTextAt = (i) => {
    const e = value.indexOf('\n', i);
    return value.slice(i, e < 0 ? value.length : e);
  };
  const isRowAt = (i) => i >= 0 && i <= value.length && /^\s*\|/.test(lineTextAt(i));

  let cur = value.lastIndexOf('\n', pos - 1) + 1;
  if (!isRowAt(cur)) return null;

  let top = cur;
  while (top > 0) {
    const prevEnd = top - 1;                       // 上一行的 '\n'
    if (prevEnd < 0) break;
    const prevStart = value.lastIndexOf('\n', prevEnd - 1) + 1;
    if (!isRowAt(prevStart)) break;
    top = prevStart;
  }

  const rows = [];
  let i = top;
  for (;;) {
    const e = value.indexOf('\n', i);
    const end = e < 0 ? value.length : e;
    const text = value.slice(i, end);
    if (rows.length && !/^\s*\|/.test(text)) break;
    rows.push({ start: i, end, text });
    if (e < 0) break;
    i = e + 1;
  }
  return { top, bottom: rows[rows.length - 1].end, rows, value };
}

/** 把整张表重排成等宽；extra = { index, cells } 表示在第 index 行之后再插一行 */
function buildAlignedTable(rowCells, extra) {
  const colCount = Math.max(...rowCells.map((c) => c.length), extra ? extra.cells.length : 0);
  if (!colCount) return null;
  const sepIdx = rowCells.findIndex(isSepCells);
  const widths = new Array(colCount).fill(3);
  rowCells.forEach((cells, ri) => {
    if (ri === sepIdx) return;
    for (let ci = 0; ci < colCount; ci += 1) {
      widths[ci] = Math.max(widths[ci] || 3, 3, dispWidth(cells[ci] || ''));
    }
  });
  if (extra) {
    for (let ci = 0; ci < colCount; ci += 1) {
      widths[ci] = Math.max(widths[ci] || 3, 3, dispWidth(extra.cells[ci] || ''));
    }
  }

  const pad = (text, w) => text + ' '.repeat(Math.max(0, w - dispWidth(text)));
  const renderRow = (cells) => `| ${Array.from({ length: colCount }, (_, ci) => pad(cells[ci] || '', widths[ci])).join(' | ')} |`;
  const renderSep = (cells) => {
    const parts = [];
    for (let ci = 0; ci < colCount; ci += 1) {
      const c = (cells[ci] || '---').replace(/\s/g, '');
      const left = c.startsWith(':');
      const right = c.endsWith(':') && c.length > 1;
      const w = widths[ci];
      if (left && right) parts.push(`:${'-'.repeat(Math.max(1, w - 2))}:`);
      else if (left) parts.push(`:${'-'.repeat(Math.max(2, w - 1))}`);
      else if (right) parts.push(`${'-'.repeat(Math.max(2, w - 1))}:`);
      else parts.push('-'.repeat(w));
    }
    return `| ${parts.join(' | ')} |`;
  };

  const lines = [];
  let extraLine = -1;
  rowCells.forEach((cells, ri) => {
    if (extra && ri === extra.index + 1) { extraLine = lines.length; lines.push(renderRow(extra.cells)); }
    lines.push(ri === sepIdx ? renderSep(cells) : renderRow(cells));
  });
  if (extra && extraLine < 0) { extraLine = lines.length; lines.push(renderRow(extra.cells)); }
  return { lines, text: lines.join('\n'), extraLine };
}

/** 光标落在第几个 | 之后（用于对齐后还原光标位置） */
function caretAfterPipe(line, pipeCount) {
  if (pipeCount <= 0) return 0;
  let n = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\') { i += 1; continue; }
    if (ch === '|') {
      n += 1;
      if (n === pipeCount) {
        let p = i + 1;
        while (line[p] === ' ') p += 1;
        return p;
      }
    }
  }
  return line.length;
}

function countPipes(text) {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') { i += 1; continue; }
    if (text[i] === '|') n += 1;
  }
  return n;
}

/** 对齐光标所在的整张表；返回是否改动过 */
function alignTableAt(pos) {
  const at = typeof pos === 'number' ? pos : el.editor.selectionStart;
  const block = collectTableBlock(at);
  if (!block || block.rows.length < 2) return false;
  const rowCells = block.rows.map((r) => splitPipeCells(r.text));
  const built = buildAlignedTable(rowCells, null);
  if (!built) return false;
  const oldText = block.value.slice(block.top, block.bottom);
  if (built.text === oldText) return false;

  // 光标按「第几个管道之后」映射到新文本，尽量停在原来那一格
  const curIdx = block.rows.findIndex((r) => at >= r.start && at <= r.end);
  let newCaret = block.top;
  if (curIdx >= 0) {
    const oldLine = block.rows[curIdx].text;
    const rel = Math.max(0, Math.min(oldLine.length, at - block.rows[curIdx].start));
    const pipes = countPipes(oldLine.slice(0, rel));
    const prefixLen = built.lines.slice(0, curIdx).reduce((n, l) => n + l.length + 1, 0);
    newCaret = block.top + prefixLen + caretAfterPipe(built.lines[curIdx], pipes);
  }
  applyText(block.value.slice(0, block.top) + built.text + block.value.slice(block.bottom), newCaret);
  return true;
}

/** Tab 走到表格最后一格：对齐整张表 + 补一行，一次写入（一步撤销） */
function tableAppendRowAligned() {
  const ed = el.editor;
  const pos = ed.selectionStart;
  const block = collectTableBlock(pos);
  if (!block || !block.rows.length) return false;
  const rowCells = block.rows.map((r) => splitPipeCells(r.text));
  const curIdx = block.rows.findIndex((r) => pos >= r.start && pos <= r.end);
  if (curIdx < 0) return false;

  const colCount = Math.max(...rowCells.map((c) => c.length));
  // 当前行是表头（下一行是分隔行）→ 新行插到分隔行之后，否则表格结构被破坏
  const index = isSepCells(rowCells[curIdx + 1]) ? curIdx + 1 : curIdx;
  const built = buildAlignedTable(rowCells, { index, cells: new Array(colCount).fill('') });
  if (!built) return false;

  const prefixLen = built.lines.slice(0, built.extraLine).reduce((n, l) => n + l.length + 1, 0);
  const caret = block.top + prefixLen + 2;
  applyText(block.value.slice(0, block.top) + built.text + block.value.slice(block.bottom), caret);
  return true;
}

el.editor.addEventListener('keydown', (event) => {
  if (slashKey(event)) return;      // 斜杠菜单优先吃掉方向键 / 回车 / Esc
  const ctrl = event.ctrlKey || event.metaKey;

  if (ctrl && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'b') { event.preventDefault(); wrapSelection('**', '**', '加粗文字'); return; }
    if (key === 'i') { event.preventDefault(); wrapSelection('*', '*', '斜体文字'); return; }
    if (key === 'k') { event.preventDefault(); insertLink(); return; }
    // 无选区时 Ctrl+X 剪切整行、Ctrl+C 复制整行（有选区仍走浏览器默认）
    if ((key === 'x' || key === 'c') && !event.shiftKey && el.editor.selectionStart === el.editor.selectionEnd) {
      const done = key === 'x' ? cutCurrentLine() : copyCurrentLine();
      if (done) event.preventDefault();
      return;
    }
    if (event.code === 'Digit5' && event.shiftKey) { event.preventDefault(); wrapSelection('`', '`', '代码'); return; }
    // Ctrl+; 插当天日期（2026-12-15），Ctrl+Shift+; 插当前时间（14:32）
    if (event.code === 'Semicolon') { event.preventDefault(); insertDateTime(event.shiftKey); return; }
    // Ctrl+1~6 设标题、Ctrl+0 回正文（Shift / Alt 组合不抢）
    if (!event.shiftKey && !event.altKey && /^[0-6]$/.test(event.key)) {
      event.preventDefault();
      toggleHeading(Number(event.key));
      return;
    }
    return;
  }

  if (event.key === 'Backspace' && !event.altKey) {
    if (outdentLinePrefix()) event.preventDefault();
    return;
  }

  if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
    if (smartEnter()) event.preventDefault();
    return;
  }

  if (event.key !== 'Tab') return;
  event.preventDefault();
  if (tableMove(event.shiftKey)) return;
  // 表格里已经走到最后一格（或 Shift+Tab 在第一格）：Tab 不该给正文加缩进——
  // 以前这里会落在 indentSelection 上，行首多两个空格、再按一次就变成代码块，表格直接散架
  if (inTableLine()) {
    if (!event.shiftKey) tableAppendRowAligned();
    return;
  }
  indentSelection(event.shiftKey);
  markEdited();
});

/**
 * Tab / Shift+Tab 缩进：代码块里一格 4 空格（Python 习惯），正文里 2 空格。
 * 有选区时按「整段行首缩进」处理，绝不替换选中的内容——
 * 原来的写法是 setRangeText('  ', start, end)，选中多行按 Tab 会把选中的代码整个删掉。
 */
/**
 * 用「可撤销」的方式把编辑区的 [start, end) 换掉。
 * setRangeText 是纯 DOM API，不进浏览器原生 undo 栈（Ctrl+Z 撤不掉）；
 * execCommand('insertText') 会被当成一次用户输入，Ctrl+Z / 撤销按钮都能整步回滚。
 * selStart / selEnd 是落笔后的选区；返回是否走了可撤销路径。
 */
function replaceEditorText(text, start, end, selStart, selEnd) {
  const ed = el.editor;
  let ok = false;
  try {
    ed.focus();
    ed.setSelectionRange(start, end);
    ok = document.execCommand('insertText', false, text);
  } catch (err) {
    ok = false;
  }
  if (!ok) {
    ed.setRangeText(text, start, end, 'preserve');
    if (typeof selStart === 'number') {
      ed.setSelectionRange(selStart, typeof selEnd === 'number' ? selEnd : selStart);
    }
    return false;
  }
  if (typeof selStart === 'number') {
    ed.setSelectionRange(selStart, typeof selEnd === 'number' ? selEnd : selStart);
  }
  return true;
}

function dtPad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Ctrl+; 插日期 / Ctrl+Shift+; 插时间，按光标处覆盖写入。
 * 走 execCommand('insertText')（replaceEditorText），所以插错了 Ctrl+Z 一步就退掉。
 */
function insertDateTime(withTime) {
  const d = new Date();
  const text = withTime
    ? `${dtPad2(d.getHours())}:${dtPad2(d.getMinutes())}`
    : `${d.getFullYear()}-${dtPad2(d.getMonth() + 1)}-${dtPad2(d.getDate())}`;
  const ed = el.editor;
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  replaceEditorText(text, s, e, s + text.length, s + text.length);
  markEdited();
}

function tabUnitWidth(pos) {
  const before = el.editor.value.slice(0, pos);
  return ((before.match(/^\s*```/gm) || []).length % 2) === 1 ? 4 : 2;
}

/** 没有选区时 Ctrl+X：剪切光标所在整行（含行尾换行），走可撤销写入 */
function cutCurrentLine() {
  const ed = el.editor;
  const value = ed.value;
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  if (s !== e) return false;                       // 有选区就交给浏览器默认剪切
  const { start, end } = lineBoundsAt(s);
  let cutFrom = start;
  let cutTo = end;
  const hasBreak = end < value.length;
  if (hasBreak) cutTo = end + 1;                   // 连同行尾换行一起切
  else if (start > 0) cutFrom = start - 1;         // 最后一行没有换行：吃掉前一行的换行

  const lineText = value.slice(start, end);
  const clip = hasBreak ? `${lineText}\n` : lineText;
  const caret = Math.max(0, Math.min(cutFrom, value.length - (cutTo - cutFrom)));
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(clip).catch(() => {
      toast('写剪贴板失败，这一行已被删掉（Ctrl+Z 可撤销）', true);
    });
  } else {
    toast('这个环境不支持写剪贴板，这一行已被删掉（Ctrl+Z 可撤销）', true);
  }
  replaceEditorText('', cutFrom, cutTo, caret, caret);
  markEdited();
  return true;
}

/** 没有选区时 Ctrl+C：把光标所在整行（含换行）复制走，不动正文 */
function copyCurrentLine() {
  const ed = el.editor;
  const s = ed.selectionStart;
  if (s !== ed.selectionEnd) return false;
  const { start, end } = lineBoundsAt(s);
  const hasBreak = end < ed.value.length;
  const clip = ed.value.slice(start, end) + (hasBreak ? '\n' : '');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(clip).catch(() => toast('写剪贴板失败', true));
    return true;
  }
  toast('这个环境不支持写剪贴板', true);
  return false;
}

function indentSelection(outdent) {
  const ed = el.editor;
  const value = ed.value;
  const start = ed.selectionStart;
  const end = ed.selectionEnd;
  const unitLen = tabUnitWidth(start);
  const unit = ' '.repeat(unitLen);

  // 单点光标 + 不反缩进：直接插一格
  if (start === end && !outdent) {
    replaceEditorText(unit, start, end, start + unit.length, start + unit.length);
    return;
  }

  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  // 选区若正好停在下一行行首，不要把那一行算进来
  let blockEnd = end;
  if (blockEnd > lineStart && value[blockEnd - 1] === '\n') blockEnd -= 1;
  const nextBreak = value.indexOf('\n', blockEnd);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;

  if (lineStart === lineEnd) return;

  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const out = lines.map((line) => {
    if (!outdent) return unit + line;
    const m = /^[ \t]+/.exec(line);
    if (!m) return line;
    return line.slice(Math.min(unitLen, m[0].length));
  }).join('\n');
  if (out === block) return;

  replaceEditorText(out, lineStart, lineEnd, lineStart, lineStart + out.length);
}

/* ---------- Excel / WPS 复制出来的表格（制表符分隔）→ Markdown 表格 ---------- */

/** 逐字符解析 TSV：Excel 会用 "..." 包住含 \t / 换行的单元格，"" 表示一个引号 */
function parseTsv(text) {
  const src = String(text).replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') { quoted = true; continue; }
    if (ch === '\t') { row.push(cell); cell = ''; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const TSV_NUM_RE = /^-?[\d,]+(\.\d+)?%?$/;

/** 返回 Markdown 表格；判定不成表（单行 / 单列 / 缩进代码）时返回空串，让默认粘贴接手 */
function tsvToMarkdown(text) {
  const rows = parseTsv(text).filter((r) => r.some((c) => String(c).trim() !== ''));
  if (rows.length < 2) return '';
  // 首行自己就得带制表符：表格的表头一行必然是多个单元格，
  // 而用制表符缩进的代码，第一行（include / 函数头）通常一格都没有。
  if (rows[0].length < 2) return '';
  // 多行几乎都是「行首缩进」起头的（首格为空、后面还有内容），那是代码不是表格
  const indented = rows.filter((r) => r.length > 1 && String(r[0]).trim() === '').length;
  if (indented >= Math.max(2, rows.length * 0.3)) return '';
  const width = Math.max(...rows.map((r) => r.length));
  if (width < 2) return '';
  const cells = rows.map((r) => {
    const line = [];
    for (let i = 0; i < width; i += 1) line.push(String(r[i] == null ? '' : r[i]).trim());
    return line;
  });
  // 整列为空（Excel 多选了一列）就丢掉
  const keep = [];
  for (let c = 0; c < width; c += 1) if (cells.some((r) => r[c] !== '')) keep.push(c);
  if (keep.length < 2) return '';

  const esc = (s) => s.replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const head = cells[0];
  const body = cells.slice(1);
  const header = keep.map((c) => esc(head[c]) || ' ');
  // 整列都是数字的右对齐，其余左对齐
  const align = keep.map((c) => {
    const vals = body.map((r) => r[c]).filter((v) => v !== '');
    return vals.length && vals.every((v) => TSV_NUM_RE.test(v)) ? '---:' : '---';
  });
  const out = [`| ${header.join(' | ')} |`, `| ${align.join(' | ')} |`];
  for (const r of body) out.push(`| ${keep.map((c) => esc(r[c])).join(' | ')} |`);
  return out.join('\n');
}

/** 光标是否落在 ``` 围栏代码块里：只数它前面的围栏行，奇数即在块内 */
function caretInFence(pos) {
  const before = el.editor.value.slice(0, pos);
  return ((before.match(/^\s*```/gm) || []).length % 2) === 1;
}

el.editor.addEventListener('paste', async (event) => {
  const cd = event.clipboardData;
  const items = cd && cd.items;
  if (items) {
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        event.preventDefault();
        await insertImage(item.getAsFile());
        return;
      }
    }
  }

  // 从网页 / 公众号 / 语雀复制来的富文本：转成纯 Markdown 再插入，避免满屏 <font> 标签
  if (event.shiftKey || !cd || typeof cd.getData !== 'function') return;

  // 选中文字后直接粘网址：变成 [文字](url)。只认「纯网址」且剪贴板没带 HTML 的情况
  const selS = el.editor.selectionStart;
  const selE = el.editor.selectionEnd;
  if (selS !== selE) {
    const urlText = (cd.getData('text/plain') || '').trim();
    const htmlText = (cd.getData('text/html') || '').trim();
    const isUrl = /^(https?:\/\/|www\.)\S+$/i.test(urlText) && !/\s/.test(urlText);
    if (isUrl && !/<a\b/i.test(htmlText)) {
      event.preventDefault();
      const label = el.editor.value.slice(selS, selE).replace(/\s*\n\s*/g, ' ').trim();
      const url = /^www\./i.test(urlText) ? `https://${urlText}` : urlText;
      const md = `[${label || url}](${url})`;
      replaceEditorText(md, selS, selE, selS + md.length, selS + md.length);
      markEdited();
      toast('已把选中的文字变成链接');
      return;
    }
  }
  const plainRaw = cd.getData('text/plain') || '';
  const htmlRaw = cd.getData('text/html') || '';
  // 表格里有合并单元格（Excel / WPS / 语雀 / 飞书 / Word 都会带上）：制表符文本里被合并的区域
  // 只剩一个值和几个空格，走 TSV 会把整张表按最短行错开列。这种必须交给 HTML 通道，
  // 由 htmlToMarkdown 保留成 ```html-table 块（预览侧白名单渲染，rowspan/colspan 原样显示）。
  const mergedTable = /<t[dh]\b[^>]*\b(?:rowspan|colspan)\s*=\s*["']?(?:[2-9]|\d{2,})/i.test(htmlRaw);

  // Excel / WPS 复制时同时带 HTML 和制表符文本，HTML 那份只有样式没用，优先按 TSV 转表
  // 但代码块里粘贴要保持原样（缩进代码也带制表符），别转成表
  if (!mergedTable && plainRaw.indexOf('\t') >= 0 && !caretInFence(el.editor.selectionStart)) {
    const table = tsvToMarkdown(plainRaw);
    if (table) {
      event.preventDefault();
      const start = el.editor.selectionStart;
      replaceEditorText(table, start, el.editor.selectionEnd, start + table.length, start + table.length);
      markEdited();
      // 各行列数不一致，多半是源表里有合并单元格：纯文本里合并区域是空的，拼不回去
      const widths = parseTsv(plainRaw).filter((r) => r.some((c) => String(c).trim() !== '')).map((r) => r.length);
      const ragged = widths.length > 1 && new Set(widths).size > 1;
      toast(ragged
        ? '已转成表格，但各行列数不一致——源表可能带合并单元格，纯文本没法还原；从网页 / 语雀 / Office 文档里复制（带 HTML）才能保住合并'
        : `已把表格转成 Markdown（${table.split('\n').length - 2} 行）`);
      return;
    }
  }

  const html = htmlRaw;
  let md = '';
  let fromHtml = false;
  if (html && /<(p|div|span|font|br|table|li|h[1-6]|strong|b|em|i|a)\b/i.test(html)) {
    md = htmlToMarkdown(html);
    fromHtml = true;
  } else {
    // 纯文本里若带全 1 的有序列表，规范化序号；不含列表项则放行默认粘贴
    if (!/\d+[.)]\s+\S/.test(plainRaw)) return;
    md = plainRaw;
  }
  md = normalizeOrderedLists(md);
  if (!md.trim()) return;
  event.preventDefault();
  const start = el.editor.selectionStart;
  replaceEditorText(md, start, el.editor.selectionEnd, start + md.length, start + md.length);
  markEdited();
  if (md.indexOf('```html-table') >= 0) toast('表里有合并单元格，已按原样保留成 html-table 块（跨行 / 跨列都还在）');
  else if (fromHtml) toast('已把网页内容转成纯文本（按住 Shift 再粘贴可保留原 HTML）');
});

/* ================================================================
 *  从资源管理器拖文件进来
 * ================================================================ */

function dragHasFiles(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  return !!types && Array.from(types).indexOf('Files') >= 0;
}

const TEXT_FILE_RE = /\.(md|markdown|txt)$/i;

/** 在光标处插入一段文本（保持缩进和光标位置） */
function insertTextAtCursor(text) {
  const value = el.editor.value;
  const start = el.editor.selectionStart;
  const end = el.editor.selectionEnd;
  let prefix = '';
  if (start > 0 && value[start - 1] !== '\n') prefix = '\n\n';
  const next = value.slice(0, start) + prefix + text + value.slice(end);
  applyText(next, start + prefix.length + text.length, { force: true });
  el.editor.focus();
}

/** 纯光标处内联插入（不自动换行，用于表情等短字符） */
function insertInline(text) {
  if (!state.currentId) { toast('先打开一篇笔记再插入', true); return; }
  const value = el.editor.value;
  const start = el.editor.selectionStart;
  const end = el.editor.selectionEnd;
  const next = value.slice(0, start) + text + value.slice(end);
  applyText(next, start + text.length, { force: true });
  el.editor.focus();
}

/** 拖进编辑区：图片上传插入，md/txt 追加正文 */
async function handleDroppedIntoEditor(files) {
  if (!state.currentId) {
    toast('先打开一篇笔记，再把文件拖进编辑区', true);
    return;
  }
  const assets = files.filter((f) => assetKind(f));
  const texts = files.filter((f) => TEXT_FILE_RE.test(f.name));
  const others = files.filter((f) => !assets.includes(f) && !texts.includes(f));
  if (others.length) toast(`不支持的文件：${others.map((f) => f.name).join('、')}`, true);

  for (const file of assets) {
    await insertAsset(file);
  }
  for (const file of texts) {
    try {
      const content = await file.text();
      insertTextAtCursor(`\n\n${content}\n`);
      toast(`已插入 ${file.name}`);
    } catch (err) {
      toast(`读取 ${file.name} 失败：${err.message}`, true);
    }
  }
}

/** 拖进侧栏：md/txt 导入成新笔记，图片 / 媒体 / 附件插进当前笔记 */
async function handleDroppedIntoSidebar(files) {
  for (const file of files) {
    if (TEXT_FILE_RE.test(file.name)) {
      try {
        const content = await file.text();
        const name = file.name.replace(TEXT_FILE_RE, '');
        const folder = state.selectedFolder;
        const res = await api('/api/notes', jsonPost({ content, name: folder ? `${folder}/${name}` : name }));
        await refreshNotes();
        toast(`已导入《${res.id}》`);
        await openNote(res.id);
      } catch (err) {
        toast(`导入 ${file.name} 失败：${err.message}`, true);
      }
    } else if (assetKind(file)) {
      if (!state.currentId) { toast('先打开一篇笔记，附件才能插进去', true); continue; }
      await insertAsset(file);
    } else {
      toast(`不支持的文件：${file.name}`, true);
    }
  }
}

el.editorArea.addEventListener('dragover', (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  el.editorArea.classList.add('drop-active');
});

el.editorArea.addEventListener('dragleave', (event) => {
  if (el.editorArea.contains(event.relatedTarget)) return;
  el.editorArea.classList.remove('drop-active');
});

el.editorArea.addEventListener('drop', async (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  el.editorArea.classList.remove('drop-active');
  const files = Array.from(event.dataTransfer.files || []);
  if (!files.length) return;
  await handleDroppedIntoEditor(files);
});

el.sidebar.addEventListener('dragover', (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  el.sidebar.classList.add('drop-active');
});

el.sidebar.addEventListener('dragleave', (event) => {
  if (el.sidebar.contains(event.relatedTarget)) return;
  el.sidebar.classList.remove('drop-active');
});

el.sidebar.addEventListener('drop', async (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  el.sidebar.classList.remove('drop-active');
  const files = Array.from(event.dataTransfer.files || []);
  if (!files.length) return;
  await handleDroppedIntoSidebar(files);
});

el.noteName.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); el.noteName.blur(); }
  if (event.key === 'Escape') { setNoteName(state.currentId ? noteBase(state.currentId) : ''); el.noteName.blur(); }
});
el.noteName.addEventListener('blur', () => { renameNote(); });
// 边打边把输入框宽度撑开，别让名字被截在一段固定宽度里
el.noteName.addEventListener('input', () => fitNoteTitle());
window.addEventListener('resize', () => fitNoteTitle());

el.btnNewEmpty.addEventListener('click', () => createNote());
el.btnDelete.addEventListener('click', deleteNote);
if (el.btnStarNote) {
  el.btnStarNote.addEventListener('click', () => {
    if (!state.currentId) return;
    toggleStar(state.currentId);
    toast(isStarred(state.currentId) ? '已收藏（左侧收藏里能找到）' : '已取消收藏');
  });
}

el.btnOutline.addEventListener('click', () => toggleDrawer('outline'));
el.btnBacklink.addEventListener('click', () => toggleDrawer('backlink'));
el.btnTrash.addEventListener('click', () => toggleDrawer('trash'));
if (el.btnAssets) el.btnAssets.addEventListener('click', () => toggleDrawer('assets'));
if (el.btnRecent) el.btnRecent.addEventListener('click', () => toggleDrawer('recent'));
if (el.btnJot) el.btnJot.addEventListener('click', () => toggleDrawer('jot'));
if (el.btnStars) el.btnStars.addEventListener('click', () => toggleDrawer('stars'));
if (el.btnTags) el.btnTags.addEventListener('click', () => toggleDrawer('tags'));
if (el.btnStats) el.btnStats.addEventListener('click', () => toggleDrawer('stats'));
if (el.btnTemplates) el.btnTemplates.addEventListener('click', () => toggleDrawer('templates'));
if (el.btnRelated) el.btnRelated.addEventListener('click', () => toggleDrawer('related'));
if (el.btnGraph) el.btnGraph.addEventListener('click', () => toggleDrawer('graph'));
if (el.btnEmoji) el.btnEmoji.addEventListener('click', () => toggleDrawer('emoji'));


/* ===== 输入补全：[[ 弹出笔记名， # 弹出已有标签 ===== */
(function initAutocomplete() {
  const ta = el.editor;
  if (!ta) return;

  const pop = document.createElement('div');
  pop.className = 'ac-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'listbox');
  pop.setAttribute('aria-label', '输入补全候选');
  document.body.appendChild(pop);

  let items = [];
  let active = 0;
  let mode = '';      // 'note' | 'tag'
  let from = 0;       // 替换区间起点（'[[' 或 '#' 之后）
  let query = '';

  /** 光标在页面上的坐标（镜像 div 逻辑统一在 caretPagePoint） */
  function caretPoint() {
    return caretPagePoint(ta.selectionStart, ta);
  }

  function position() {
    const pt = caretPoint();
    pop.hidden = false;
    const w = pop.offsetWidth || 260;
    const h = pop.offsetHeight || 200;
    const left = Math.max(8, Math.min(pt.left, window.innerWidth - w - 12));
    let top = pt.top + 4;
    if (top + h > window.innerHeight - 12) top = Math.max(12, pt.top - h - 24);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function buildItems() {
    const q = query.trim().toLowerCase();
    if (mode === 'note') {
      const pool = state.notes.map((n) => ({
        name: noteBase(n.id),
        id: n.id,
        folder: noteParent(n.id) || '根目录',
        mtime: n.mtime || 0,
      }));
      const hit = pool
        .filter((n) => !q || n.name.toLowerCase().includes(q))
        .sort((a, b) => {
          const as = q && a.name.toLowerCase().startsWith(q) ? 0 : 1;
          const bs = q && b.name.toLowerCase().startsWith(q) ? 0 : 1;
          if (as !== bs) return as - bs;
          return b.mtime - a.mtime;
        })
        .slice(0, 8)
        .map((n) => ({ kind: 'note', value: n.name, sub: n.folder }));
      if (q && !hit.some((it) => it.value.toLowerCase() === q)) {
        hit.push({ kind: 'new', value: query.trim(), sub: '新建这篇' });
      }
      items = hit;
    } else {
      items = state.tags
        .filter((t) => !q || t.tag.toLowerCase().includes(q))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10)
        .map((t) => ({ kind: 'tag', value: t.tag, sub: `${t.count} 篇` }));
      // 已存在但标签云里还没刷出来的，也允许直接写
      if (q && !items.some((it) => it.value.toLowerCase() === q) && !/\s/.test(query)) {
        items.push({ kind: 'tag', value: query.trim(), sub: '新标签' });
      }
    }
  }

  function render() {
    pop.textContent = '';
    if (!items.length) return close();
    items.forEach((it, i) => {
      const row = document.createElement('div');
      row.className = 'ac-row' + (i === active ? ' active' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === active ? 'true' : 'false');
      const main = document.createElement('span');
      main.className = 'ac-main';
      main.textContent = mode === 'note' ? `[[${it.value}]]` : `#${it.value}`;
      const sub = document.createElement('span');
      sub.className = 'ac-sub';
      sub.textContent = it.sub;
      row.append(main, sub);
      row.addEventListener('mousedown', (e) => { e.preventDefault(); });
      row.addEventListener('mouseenter', () => { active = i; paintActive(); });
      row.addEventListener('click', (e) => { e.preventDefault(); accept(i); });
      pop.appendChild(row);
    });
    paintActive();
  }

  function paintActive() {
    const rows = pop.querySelectorAll('.ac-row');
    rows.forEach((r, i) => {
      r.classList.toggle('active', i === active);
      r.setAttribute('aria-selected', i === active ? 'true' : 'false');
    });
    const cur = rows[active];
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  function open() {
    buildItems();
    if (!items.length) return close();
    if (active >= items.length) active = 0;
    render();
    position();
  }

  function close() {
    pop.hidden = true;
    pop.textContent = '';
    items = [];
    active = 0;
    mode = '';
  }

  function detect() {
    if (ta.selectionStart !== ta.selectionEnd) return close();
    const pos = ta.selectionStart;
    const before = ta.value.slice(Math.max(0, pos - 60), pos);
    const mNote = before.match(/\[\[([^[\]\n]{0,20})$/);
    if (mNote) {
      // 已经敲了 `#`（`[[笔记#小节]]`）：后面的字是标题，不归补全管，直接收面板
      if (mNote[1].includes('#')) return close();
      const next = { mode: 'note', query: mNote[1] };
      const changed = next.mode !== mode || next.query !== query;
      mode = next.mode; query = next.query; from = pos - query.length;
      if (changed) active = 0;
      return open();
    }
    const mTag = before.match(/(?:^|[\s(（[>、，])#([^\s#|()[\]{}，,]{0,20})$/);
    if (mTag) {
      const next = { mode: 'tag', query: mTag[1] };
      const changed = next.mode !== mode || next.query !== query;
      mode = next.mode; query = next.query; from = pos - query.length;
      if (changed) active = 0;
      return open();
    }
    close();
  }

  function accept(i) {
    const it = items[i];
    if (!it) return;
    const pos = ta.selectionStart;
    const start = mode === 'tag' ? from - 1 : from;
    let tail = mode === 'note' ? ']]' : ' ';
    if (mode === 'note' && ta.value.slice(pos, pos + 2) === ']]') tail = '';
    const body = mode === 'note' ? it.value : `#${it.value}`;
    const ins = body + tail;
    ta.value = ta.value.slice(0, start) + ins + ta.value.slice(pos);
    const caret = start + ins.length;
    ta.setSelectionRange(caret, caret);
    close();
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function move(step) {
    if (!items.length) return;
    active = (active + step + items.length) % items.length;
    paintActive();
  }

  ta.addEventListener('keydown', (event) => {
    if (pop.hidden || event.isComposing) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); move(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); move(-1); }
    else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault(); event.stopPropagation();
      accept(active);
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      close();
    }
  }, true);

  ta.addEventListener('input', (event) => {
    if (event.isComposing) return;
    detect();
  });
  ta.addEventListener('compositionend', () => setTimeout(detect, 0));
  ta.addEventListener('scroll', () => { if (!pop.hidden) position(); }, { passive: true });
  ta.addEventListener('click', () => { if (!pop.hidden) detect(); });
  ta.addEventListener('blur', () => setTimeout(close, 120));
  window.addEventListener('resize', () => { if (!pop.hidden) position(); });
})();

/* ================================================================
 *  选区浮动工具条 / 行内颜色 / 斜杠命令 / 中文写作工具
 * ================================================================ */

let caretMirrorEl = null;

/** 用镜像 div 量出 textarea 里第 pos 个字符在页面上的坐标（含该行行底） */
function caretPagePoint(pos, ta) {
  const area = ta || el.editor;
  const cs = getComputedStyle(area);
  if (!caretMirrorEl) {
    caretMirrorEl = document.createElement('div');
    caretMirrorEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(caretMirrorEl);
  }
  const m = caretMirrorEl;
  m.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;';
  const props = [
    'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
    'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  ];
  for (const p of props) m.style[p] = cs[p];
  m.style.width = `${area.clientWidth}px`;
  const start = Math.max(0, Math.min(pos, area.value.length));
  m.textContent = area.value.slice(0, start);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  m.appendChild(marker);
  const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
  const rect = area.getBoundingClientRect();
  return {
    top: rect.top + (parseFloat(cs.borderTopWidth) || 0) + marker.offsetTop - area.scrollTop + lineH,
    left: rect.left + (parseFloat(cs.borderLeftWidth) || 0) + marker.offsetLeft - area.scrollLeft,
    lineH,
  };
}

/** 可撤销地删掉编辑区的 [a, b)（用 execCommand('delete')，能进原生 undo 栈） */
function deleteEditorRange(a, b) {
  const ed = el.editor;
  if (a >= b) return true;
  let ok = false;
  try {
    ed.focus();
    ed.setSelectionRange(a, b);
    ok = document.execCommand('delete');
  } catch (err) {
    ok = false;
  }
  if (!ok) ed.setRangeText('', a, b, 'end');
  ed.setSelectionRange(a, a);
  return ok;
}

/* ---------- 1. 选中文字后浮出的工具条 ---------- */

const fmtBar = document.createElement('div');
fmtBar.className = 'fmt-bar';
fmtBar.hidden = true;
fmtBar.setAttribute('role', 'toolbar');
fmtBar.setAttribute('aria-label', '文字格式');

const fmtColors = document.createElement('div');
fmtColors.className = 'fmt-colors';
fmtColors.hidden = true;
document.body.append(fmtBar, fmtColors);

const FMT_BUTTONS = [
  { act: 'bold', label: 'B', cls: 'fmt-b', title: '加粗 Ctrl+B' },
  { act: 'italic', label: 'I', cls: 'fmt-i', title: '斜体 Ctrl+I' },
  { act: 'strike', label: 'S', cls: 'fmt-s', title: '删除线 ~~文字~~' },
  { act: 'mark', label: 'H', cls: '', title: '高亮 ==文字==' },
  { act: 'code', label: '</>', cls: 'fmt-code', title: '行内代码' },
  { act: 'sup', label: 'x²', cls: 'fmt-sup', title: '上标 ^文字^（化学式、幂次）' },
  { act: 'sub', label: 'x₂', cls: 'fmt-sub', title: '下标 ~文字~（化学式 H~2~O）' },
  { sep: true },
  { act: 'link', label: '链接', cls: '', title: '插入链接 Ctrl+K' },
  { act: 'color', label: '颜色', cls: '', title: '文字色 / 底色' },
];

for (const item of FMT_BUTTONS) {
  if (item.sep) {
    const sep = document.createElement('span');
    sep.className = 'fmt-sep';
    fmtBar.appendChild(sep);
    continue;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.act = item.act;
  btn.className = item.cls;
  btn.title = item.title;
  btn.textContent = item.label;
  fmtBar.appendChild(btn);
}

function hideFmtBar() {
  fmtBar.hidden = true;
  fmtColors.hidden = true;
}

function updateFmtBar() {
  const ed = el.editor;
  if (document.activeElement !== ed) return hideFmtBar();
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  if (s === e || !ed.value.slice(s, e).trim()) return hideFmtBar();
  // 选区可能跨行：取首行行顶和末行行底，整块避让，而不是只按光标那一点算
  const ptS = caretPagePoint(Math.min(s, e));
  const ptE = caretPagePoint(Math.max(s, e));
  const lineH = ptE.lineH;
  const selTop = ptS.top - lineH;
  const selBottom = ptE.top;
  const cx = (ptS.left + ptE.left) / 2;

  fmtBar.hidden = false;
  const w = fmtBar.offsetWidth || 256;
  const h = fmtBar.offsetHeight || 36;
  const GAP = 8;
  const rect = ed.getBoundingClientRect();
  const cs = getComputedStyle(ed);
  const padR = parseFloat(cs.paddingRight) || 0;
  const padL = parseFloat(cs.paddingLeft) || 0;
  const textRight = rect.right - padR;
  const textLeft = rect.left + padL;

  let pos = '';
  let left = 0;
  let top = 0;

  // 编辑器限宽居中后两侧有空白（宽屏 375px 级），能塞下就贴正文右侧，
  // 完全不压正文；塞不下再退回选区上方 / 下方
  if (padR >= w + 16 && textRight + GAP + w <= window.innerWidth - 8) {
    pos = 'side';
    left = textRight + GAP;
    top = Math.max(8, Math.min(selTop + (lineH - h) / 2, window.innerHeight - h - 8));
  } else if (padL >= w + 16 && textLeft - GAP - w >= 8) {
    pos = 'side-left';
    left = textLeft - GAP - w;
    top = Math.max(8, Math.min(selTop + (lineH - h) / 2, window.innerHeight - h - 8));
  } else {
    pos = 'above';
    top = selTop - h - GAP;
    if (top < 8) {
      pos = 'below';
      top = selBottom + GAP;
      if (top > window.innerHeight - h - 8) top = Math.max(8, Math.min(selTop - h - GAP, window.innerHeight - h - 8));
    }
    left = Math.max(8, Math.min(cx - w / 2, window.innerWidth - w - 8));
  }

  fmtBar.dataset.pos = pos;
  fmtBar.style.setProperty('--arrow-x', `${Math.round(Math.max(12, Math.min(cx - left, w - 12)))}px`);
  fmtBar.style.setProperty('--arrow-y', `${Math.round(Math.max(12, Math.min(selTop + lineH / 2 - top, h - 12)))}px`);
  fmtBar.style.left = `${Math.round(left)}px`;
  fmtBar.style.top = `${Math.round(top)}px`;
  if (!fmtColors.hidden) positionColorPanel();
}

function runFmt(act) {
  const ed = el.editor;
  if (ed.selectionStart === ed.selectionEnd) return hideFmtBar();
  if (act === 'bold') wrapSelection('**', '**', '加粗文字');
  else if (act === 'italic') wrapSelection('*', '*', '斜体文字');
  else if (act === 'strike') wrapSelection('~~', '~~', '删除线');
  else if (act === 'mark') wrapSelection('==', '==', '高亮');
  else if (act === 'code') wrapSelection('`', '`', '代码');
  else if (act === 'sup') wrapSelection('^', '^', '2');
  else if (act === 'sub') wrapSelection('~', '~', '2');
  else if (act === 'link') insertLink();
  else if (act === 'color') { openColorPanel(); return; }
  hideFmtBar();
}

fmtBar.addEventListener('mousedown', (event) => {
  // 不夺焦点，否则 textarea 的选区会塌掉
  if (event.target.closest('button')) event.preventDefault();
});
fmtBar.addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (btn) runFmt(btn.dataset.act);
});

/* 颜色面板 */
function buildColorPanel() {
  fmtColors.textContent = '';
  const rows = [{ bg: false, label: '文字' }, { bg: true, label: '底色' }];
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'fc-row';
    const lab = document.createElement('span');
    lab.className = 'fc-label';
    lab.textContent = r.label;
    row.appendChild(lab);
    for (const c of TEXT_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'fc-dot' + (r.bg ? ' bg' : '');
      dot.dataset.color = c;
      dot.dataset.bg = r.bg ? '1' : '';
      dot.title = `${r.label}${TEXT_COLOR_NAMES[c]}`;
      dot.style.background = r.bg
        ? `color-mix(in srgb, var(--tc-${c}) 42%, transparent)`
        : `var(--tc-${c})`;
      row.appendChild(dot);
    }
    fmtColors.appendChild(row);
  }
  const foot = document.createElement('div');
  foot.className = 'fc-row';
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'fc-dot';
  clear.style.background = 'transparent';
  clear.title = '清除这层颜色标记';
  clear.textContent = '✕';
  clear.style.fontSize = '11px';
  clear.style.lineHeight = '1';
  clear.dataset.clear = '1';
  foot.appendChild(clear);
  fmtColors.appendChild(foot);
}

function positionColorPanel() {
  const r = fmtBar.getBoundingClientRect();
  const w = fmtColors.offsetWidth || 220;
  const h = fmtColors.offsetHeight || 70;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  fmtColors.style.left = `${Math.round(left)}px`;
  fmtColors.style.top = `${Math.round(top)}px`;
}

function openColorPanel() {
  if (fmtColors.hidden) {
    buildColorPanel();
    fmtColors.hidden = false;
  } else {
    fmtColors.hidden = true;
    return;
  }
  positionColorPanel();
}

fmtColors.addEventListener('mousedown', (event) => {
  if (event.target.closest('button')) event.preventDefault();
});
fmtColors.addEventListener('click', (event) => {
  const dot = event.target.closest('button');
  if (!dot) return;
  if (dot.dataset.clear) clearInlineColor();
  else applyInlineColor(dot.dataset.color, !!dot.dataset.bg);
});

const COLOR_NAMES_RE = () => TEXT_COLORS.join('|');

/** 给选区套 {red:…} / {bg:red:…}；外面已经套着颜色就换掉，不套娃 */
function applyInlineColor(name, isBg) {
  const ed = el.editor;
  const v = ed.value;
  let s = ed.selectionStart;
  let e = ed.selectionEnd;
  if (s === e || !v.slice(s, e).trim()) { hideFmtBar(); return; }
  const names = COLOR_NAMES_RE();
  const open = new RegExp(`\\{(?:bg:)?(?:${names}):$`).exec(v.slice(0, s));
  if (open && /^\}/.test(v.slice(e))) { s -= open[0].length; e += 1; }
  let text = v.slice(s, e);
  text = text.replace(new RegExp(`\\{(?:bg:)?(?:${names}):([^{}\\n]*)\\}`, 'g'), '$1');
  const prefix = isBg ? `{bg:${name}:` : `{${name}:`;
  const payload = `${prefix}${text}}`;
  replaceEditorText(payload, s, e, s + prefix.length, s + prefix.length + text.length);
  markEdited();
  hideFmtBar();
}

/** 去掉选区外面那一层颜色标记 */
function clearInlineColor() {
  const ed = el.editor;
  const v = ed.value;
  let s = ed.selectionStart;
  let e = ed.selectionEnd;
  if (s === e) return;
  const names = COLOR_NAMES_RE();
  const open = new RegExp(`\\{(?:bg:)?(?:${names}):$`).exec(v.slice(0, s));
  if (!open || !/^\}/.test(v.slice(e))) {
    toast('选区外面没有颜色标记');
    hideFmtBar();
    return;
  }
  s -= open[0].length;
  e += 1;
  const body = v.slice(s + open[0].length, e - 1);
  replaceEditorText(body, s, e, s, s + body.length);
  markEdited();
  hideFmtBar();
}

el.editor.addEventListener('mouseup', () => setTimeout(updateFmtBar, 0));
el.editor.addEventListener('keyup', (event) => {
  if (event.key === 'Shift' || event.key === 'Escape') return;
  updateFmtBar();
});
el.editor.addEventListener('input', hideFmtBar);
el.editor.addEventListener('scroll', () => { if (!fmtBar.hidden) updateFmtBar(); }, { passive: true });
el.editor.addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== el.editor) hideFmtBar();
}, 120));
document.addEventListener('selectionchange', () => {
  if (document.activeElement !== el.editor) return;
  if (el.editor.selectionStart === el.editor.selectionEnd) hideFmtBar();
});
document.addEventListener('mousedown', (event) => {
  if (fmtBar.contains(event.target) || fmtColors.contains(event.target)) return;
  hideFmtBar();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideFmtBar();
});
window.addEventListener('resize', hideFmtBar);

/* ---------- 3. 斜杠命令 / 块插入 ---------- */

const slashPop = document.createElement('div');
slashPop.className = 'ac-pop';
slashPop.hidden = true;
slashPop.setAttribute('role', 'listbox');
slashPop.setAttribute('aria-label', '插入内容块');
document.body.appendChild(slashPop);

let slashItems = [];
let slashActive = 0;
let slashFrom = -1;
let slashSig = '';          // 当前列表的「签名」，一样就不重建 DOM
let slashHoverLock = 0;     // 刚重建 / 刚用键盘移动时，短暂忽略鼠标悬停

/** 当前行换掉前缀（列表 / 标题 / 引用），光标落到行尾 */
function prefixCurrentLine(prefix) {
  const ed = el.editor;
  const { value, start, end } = lineBoundsAt(ed.selectionStart);
  const line = value.slice(start, end);
  const indent = /^(\s*)/.exec(line)[1];
  const body = line.slice(indent.length).replace(/^(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s*)/, '');
  const next = indent + prefix + body;
  replaceEditorText(next, start, end, start + next.length, start + next.length);
  markEdited();
}

function insertFenceAtCaret() {
  const ed = el.editor;
  const { value, start, end } = lineBoundsAt(ed.selectionStart);
  const insert = '```js\n\n```';
  const next = value.slice(0, start) + insert + value.slice(end);
  applyText(next, start + 6, { force: true });
  markEdited();
}

/**
 * 斜杠菜单条目。g = 分组（决定落在哪一列），hk = 右侧提示的快捷键（没有就留空）。
 * 顺序即键盘 ↑↓ 的顺序，也是分组列的顺序（第一次出现的 g 决定列位置）。
 */
const SLASH_MENU = [
  { label: '标题 1', g: '标题', k: 'h1 一级标题 标题 biaoti', hk: 'Ctrl+1', act: () => toggleHeading(1) },
  { label: '标题 2', g: '标题', k: 'h2 二级标题 标题', hk: 'Ctrl+2', act: () => toggleHeading(2) },
  { label: '标题 3', g: '标题', k: 'h3 三级标题 标题', hk: 'Ctrl+3', act: () => toggleHeading(3) },
  { label: '标题 4', g: '标题', k: 'h4 四级标题 标题', hk: 'Ctrl+4', act: () => toggleHeading(4) },
  { label: '标题 5', g: '标题', k: 'h5 五级标题 标题', hk: 'Ctrl+5', act: () => toggleHeading(5) },
  { label: '标题 6', g: '标题', k: 'h6 六级标题 标题', hk: 'Ctrl+6', act: () => toggleHeading(6) },
  { label: '正文段落', g: '标题', k: 'p 正文 段落 普通 zhengwen', hk: 'Ctrl+0', act: () => toggleHeading(0) },

  { label: '无序列表', g: '列表', k: 'ul list 列表 无序 圆点', act: () => prefixCurrentLine('- ') },
  { label: '有序列表', g: '列表', k: 'ol order 数字 有序 列表', act: () => prefixCurrentLine('1. ') },
  { label: '待办清单', g: '列表', k: 'todo task 待办 任务 勾选 清单', act: () => runInsert('todo') },
  { label: '引用', g: '列表', k: 'quote 引用 yinyong', act: () => runInsert('quote') },
  { label: '代码块', g: '列表', k: 'code 代码 围栏 fence', act: () => insertFenceAtCaret() },
  { label: '表格', g: '列表', k: 'table 表格 biaoge', act: () => runInsert('table') },
  { label: '分割线', g: '列表', k: 'hr 分割线 横线', act: () => runInsert('hr') },

  { label: '公式块', g: '公式与标记', k: 'math latex 公式 数学 gongshi', act: () => runInsert('mathblock') },
  { label: '行内公式', g: '公式与标记', k: 'inline math 行内公式 公式', act: () => runInsert('math') },
  { label: '上标', g: '公式与标记', k: 'sup 上标 角标 指数 次方 化学式 x2', act: () => runInsert('sup') },
  { label: '下标', g: '公式与标记', k: 'sub 下标 角标 化学式 h2o', act: () => runInsert('sub') },
  { label: '脚注', g: '公式与标记', k: 'footnote 脚注 jiaozhu', act: () => runInsert('footnote') },
  { label: '高亮块', g: '公式与标记', k: 'callout 高亮 提示 强调 alert', act: () => runInsert('callout') },
  { label: '折叠块', g: '公式与标记', k: 'fold 折叠 收起 详情', act: () => runInsert('fold') },
  { label: '状态徽章', g: '公式与标记', k: 'badge 徽章 标签 状态', act: () => runInsert('badge') },
  { label: '进度条', g: '公式与标记', k: 'progress 进度 百分比', act: () => runInsert('progress') },

  { label: '时间线', g: '卡片与布局', k: 'timeline 时间线 时间轴', act: () => runInsert('timeline') },
  { label: '步骤条', g: '卡片与布局', k: 'steps 步骤 流程 分步', act: () => runInsert('steps') },
  { label: '分栏两列', g: '卡片与布局', k: 'cols column 分栏 两列 双栏', act: () => runInsert('cols') },
  { label: '图片并排', g: '卡片与布局', k: 'grid 并排 对比 双图 图片', act: () => runInsert('grid') },
  { label: '日历', g: '卡片与布局', k: 'calendar 日历 月历', act: () => runInsert('calendar') },
  { label: '目录', g: '卡片与布局', k: 'toc 目录 大纲 索引', act: () => runInsert('toc') },

  { label: '图片', g: '媒体与图表', k: 'image img 图片 插图 截图', act: () => runInsert('image') },
  { label: '附件', g: '媒体与图表', k: 'file attach 附件 文件 下载', act: () => runInsert('file') },
  { label: '视频 / 音频', g: '媒体与图表', k: 'video audio 视频 音频 播放', act: () => runInsert('video') },
  { label: 'PDF 内嵌', g: '媒体与图表', k: 'pdf 文档 内嵌', act: () => runInsert('pdf') },
  { label: '流程图', g: '媒体与图表', k: 'mermaid 流程图 时序图 甘特 图', act: () => runInsert('mermaid') },
  { label: '表情', g: '媒体与图表', k: 'emoji 表情 符号', hk: 'Ctrl+Shift+E', act: () => runInsert('emoji') },
];

/** 分组名按首次出现顺序排好，渲染时一列一组 */
const SLASH_GROUPS = SLASH_MENU.reduce((acc, it) => {
  if (!acc.includes(it.g)) acc.push(it.g);
  return acc;
}, []);

function closeSlash() {
  if (slashPop.hidden) return;
  slashPop.hidden = true;
  slashPop.textContent = '';
  slashPop.classList.remove('slash-cols');
  slashItems = [];
  slashActive = 0;
  slashFrom = -1;
  slashSig = '';
}

/**
 * 只往 DOM 上刷「哪一行是高亮」，不重建节点。
 * 以前高亮变化靠 renderSlash() 整个重建：节点一换，鼠标下面的元素也换了，
 * 浏览器会补发 mouseenter 把 active 顶回鼠标那一行——所以 ↑ 按下去像是没反应、
 * 而且 mousedown 和 mouseup 落在不同节点上，click 根本不触发（点选也废了）。
 */
function paintSlashActive() {
  const rows = slashPop.querySelectorAll('.ac-row');
  rows.forEach((row, i) => {
    const on = i === slashActive;
    row.classList.toggle('active', on);
    row.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const cur = rows[slashActive];
  if (cur) {
    // 只滚面板自己，别用 scrollIntoView——它会把整个页面也一起滚走
    const top = cur.offsetTop;
    const bottom = top + cur.offsetHeight;
    const viewTop = slashPop.scrollTop;
    const viewBottom = viewTop + slashPop.clientHeight;
    if (top < viewTop) slashPop.scrollTop = top;
    else if (bottom > viewBottom) slashPop.scrollTop = bottom - slashPop.clientHeight;
  }
}

/** 造一行；flat=true 时右侧显示分组名（筛选结果用），否则显示快捷键提示 */
function makeSlashRow(it, i, flat) {
  const row = document.createElement('div');
  row.className = 'ac-row';
  row.dataset.idx = String(i);
  row.setAttribute('role', 'option');
  const main = document.createElement('span');
  main.className = 'ac-main';
  main.textContent = it.label;
  const tail = document.createElement('span');
  if (flat) {
    tail.className = 'ac-sub';
    tail.textContent = it.g;
  } else {
    tail.className = 'ac-hint';
    tail.textContent = it.hk || '';
  }
  row.append(main, tail);
  if (!flat && it.hk) row.title = `${it.label}　${it.hk}`;
  row.addEventListener('mouseenter', () => {
    if (Date.now() < slashHoverLock) return;   // 刚重建 / 刚用键盘选过，别抢
    if (slashActive === i) return;
    slashActive = i;
    paintSlashActive();
  });
  row.addEventListener('click', () => slashAccept(i));
  return row;
}

/**
 * flat=true（有筛选词）：单列结果列表，滚动。
 * flat=false（只敲了 /）：按分组摆成多列，一屏铺完不滚动。
 */
function renderSlash(flat) {
  slashPop.textContent = '';
  slashPop.classList.toggle('slash-cols', !flat);
  if (flat) {
    slashItems.forEach((it, i) => slashPop.appendChild(makeSlashRow(it, i, true)));
  } else {
    const cols = document.createElement('div');
    cols.className = 'ac-cols';
    SLASH_GROUPS.forEach((g) => {
      const col = document.createElement('div');
      col.className = 'ac-col';
      const head = document.createElement('div');
      head.className = 'ac-col-head';
      head.textContent = g;
      col.appendChild(head);
      // 按 SLASH_MENU 的下标找，保证 data-idx 与 slashItems 一一对应
      slashItems.forEach((it, i) => {
        if (it.g === g) col.appendChild(makeSlashRow(it, i, false));
      });
      cols.appendChild(col);
    });
    slashPop.appendChild(cols);
  }
  slashHoverLock = Date.now() + 150;
  paintSlashActive();
}

function positionSlash() {
  const pt = caretPagePoint(slashFrom >= 0 ? slashFrom : el.editor.selectionStart);
  slashPop.hidden = false;
  const w = slashPop.offsetWidth || 240;
  const h = slashPop.offsetHeight || 200;
  const left = Math.max(8, Math.min(pt.left, window.innerWidth - w - 12));
  let top = pt.top + 4;
  if (top + h > window.innerHeight - 12) top = Math.max(12, pt.top - h - 24);
  slashPop.style.left = `${Math.round(left)}px`;
  slashPop.style.top = `${Math.round(top)}px`;
}

function slashDetect() {
  const ed = el.editor;
  if (document.activeElement !== ed) return closeSlash();
  if (ed.selectionStart !== ed.selectionEnd) return closeSlash();
  const pos = ed.selectionStart;
  const before = ed.value.slice(Math.max(0, pos - 26), pos);
  // 只认行首 / 空白 / 中文标点后面的 `/`，`1/2`、`http://` 不弹
  const m = /(?:^|[\s\u3000，。、；：！？（）【】])\/([^\s/\n]{0,12})$/.exec(before);
  if (!m) return closeSlash();
  const q = m[1];
  slashFrom = pos - q.length - 1;
  const term = q.trim().toLowerCase();
  const pool = term
    ? SLASH_MENU.filter((it) => (it.label + ' ' + it.k).toLowerCase().indexOf(term) >= 0)
    : SLASH_MENU;
  // 没筛选词就把全部条目一屏铺开（分组多列）；有筛选词只列前 12 条
  const next = term ? pool.slice(0, 12) : pool;
  if (!next.length) return closeSlash();
  const sig = (term ? 'F|' : 'A|') + next.map((it) => it.label).join('|');
  if (sig !== slashSig) {
    slashSig = sig;
    slashItems = next;
    slashActive = 0;
    renderSlash(!!term);
  }
  slashPop.hidden = false;
  positionSlash();
}

function slashAccept(i) {
  const it = slashItems[i];
  if (!it) return;
  const pos = el.editor.selectionStart;
  const from = slashFrom;
  closeSlash();
  if (from >= 0) deleteEditorRange(from, pos);
  markEdited();
  it.act();
}

function slashMove(step) {
  if (!slashItems.length) return;
  slashActive = (slashActive + step + slashItems.length) % slashItems.length;
  slashHoverLock = Date.now() + 400;   // 键盘刚动过，鼠标先别抢
  paintSlashActive();
}

/** 斜杠菜单打开时先把方向键 / 回车 / Esc 吃掉；返回 true 表示已处理 */
function slashKey(event) {
  if (slashPop.hidden || event.isComposing) return false;
  const key = event.key;
  if (key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); slashMove(1); return true; }
  if (key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); slashMove(-1); return true; }
  if (key === 'Enter' || (key === 'Tab' && !event.shiftKey)) {
    event.preventDefault();
    event.stopPropagation();
    slashAccept(slashActive);
    return true;
  }
  if (key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSlash(); return true; }
  return false;
}

// 整块面板都不许夺焦点：点行、点行间空隙都不会让 textarea 失焦，
// 否则 blur 定时器会把菜单关掉，mousedown / mouseup 分属两个节点时 click 也不触发
slashPop.addEventListener('mousedown', (event) => event.preventDefault());
slashPop.addEventListener('contextmenu', (event) => event.preventDefault());

el.editor.addEventListener('input', slashDetect);
el.editor.addEventListener('click', () => { if (!slashPop.hidden) slashDetect(); });
el.editor.addEventListener('scroll', () => { if (!slashPop.hidden) positionSlash(); }, { passive: true });
el.editor.addEventListener('blur', () => setTimeout(() => {
  if (document.activeElement !== el.editor) closeSlash();
}, 150));
window.addEventListener('resize', closeSlash);

/* ---------- 4. 中文写作：中英文加空格 / 标点全角 ---------- */

const CJK_RANGE = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff';
const CJK_JOIN_RE = new RegExp(`([${CJK_RANGE}])([A-Za-z0-9])`, 'g');
const ASCII_JOIN_RE = new RegExp(`([A-Za-z0-9])([${CJK_RANGE}])`, 'g');
const PUNCT_RE = /([\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])([,;:?!])(?=[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])/g;
const PUNCT_MAP = { ',': '，', ';': '；', ':': '：', '?': '？', '!': '！' };

function panguSegment(text) {
  return text.replace(CJK_JOIN_RE, '$1 $2').replace(ASCII_JOIN_RE, '$1 $2');
}

function punctSegment(text) {
  return text.replace(PUNCT_RE, (whole, a, b) => a + PUNCT_MAP[b]);
}

/** 只处理正文段，围栏 / 行内代码 / 链接目标 / 裸 URL 原样保留 */
function mapOutsideCode(src, fn) {
  const parts = src.split(/(```[\s\S]*?```|`[^`\n]*`|\]\([^)\n]*\)|https?:\/\/[^\s)）]+)/g);
  return parts.map((part, i) => (i % 2 === 1 ? part : fn(part))).join('');
}

function applyWritingTool(kind) {
  const ed = el.editor;
  const v = ed.value;
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  const scopeAll = s === e;
  const from = scopeAll ? 0 : s;
  const to = scopeAll ? v.length : e;
  const src = v.slice(from, to);
  const fn = kind === 'punct' ? punctSegment : panguSegment;
  const out = mapOutsideCode(src, fn);
  if (out === src) {
    toast(kind === 'punct' ? '没有需要改成全角的标点' : '中英文之间已经都有空格了');
    return;
  }
  const delta = out.length - src.length;
  if (scopeAll) {
    const caret = Math.max(0, Math.min(v.length + delta, ed.selectionStart + delta));
    replaceEditorText(out, from, to, caret, caret);
  } else {
    replaceEditorText(out, from, to, from, from + out.length);
  }
  markEdited();
  const n = kind === 'punct'
    ? (out.match(/[，；：？！]/g) || []).length - (src.match(/[，；：？！]/g) || []).length
    : delta;
  toast(kind === 'punct' ? `规整了 ${n} 个标点（Ctrl+Z 可撤销）` : `加了 ${n} 处空格（Ctrl+Z 可撤销）`);
}
