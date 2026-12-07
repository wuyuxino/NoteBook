/* NoteBook 前端｜预览区交互 / HTML 转文本
 * 原 app.js 第 4421–5369 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  预览区的交互（复选框 / 复制代码 / 日历）
 * ================================================================ */

el.preview.addEventListener('change', (event) => {
  const box = event.target;
  if (!box.classList || !box.classList.contains('task-check')) return;

  const lineNo = Number(box.dataset.line);
  const lines = el.editor.value.split('\n');
  if (lineNo < 0 || lineNo >= lines.length) return;

  const line = lines[lineNo];
  if (!/^(\s*[-*+]\s+)\[[ xX]\]/.test(line)) return;
  lines[lineNo] = line.replace(/\[([ xX])\]/, box.checked ? '[x]' : '[ ]');
  applyText(lines.join('\n'));
});

/* ---- 日历日程编辑浮层 ---- */
let calPopupEl = null;
let calPopupOff = null;

function closeCalPopup() {
  if (calPopupOff) { calPopupOff(); calPopupOff = null; }
  if (calPopupEl) { calPopupEl.remove(); calPopupEl = null; }
}

/* ---- 高亮块颜色 / 图标切换浮层 ---- */
let calloutPopupEl = null;
let calloutPopupOff = null;

function closeCalloutPopup() {
  if (calloutPopupOff) { calloutPopupOff(); calloutPopupOff = null; }
  if (calloutPopupEl) { calloutPopupEl.remove(); calloutPopupEl = null; }
}

/** 把开块行 `::: <type> 标题` 的类型换成 newType，保留标题与正文 */
function applyCalloutType(lineNo, newType) {
  const lines = el.editor.value.split('\n');
  if (lineNo < 0 || lineNo >= lines.length) return;
  const m = lines[lineNo].match(/^(:::\s*)(\w+)([^\S\n]+.*)?$/);
  if (!m) return;
  lines[lineNo] = m[1] + newType + (m[3] || '');
  applyText(lines.join('\n'));
}

function openCalloutTypePicker(btn) {
  closeCalloutPopup();
  const lineNo = Number(btn.dataset.line);
  const cur = btn.dataset.type;
  if (!Number.isInteger(lineNo)) return;

  const wrap = document.createElement('div');
  wrap.className = 'callout-pop';
  wrap.innerHTML = `<div class="callout-pop-title">切换颜色 / 图标</div>`
    + `<div class="callout-pop-list">`
    + Object.entries(CALLOUT_META).map(([t, m]) =>
        `<button type="button" class="callout-opt ct-${t}${t === cur ? ' active' : ''}" data-type="${t}">`
        + `<span class="co-opt-icon">${m.icon}</span><span>${m.label}</span></button>`).join('')
    + `</div>`;

  document.body.appendChild(wrap);
  calloutPopupEl = wrap;

  const r = btn.getBoundingClientRect();
  const w = wrap.offsetWidth || 190;
  const h = wrap.offsetHeight || 200;
  let left = r.left;
  let top = r.bottom + 6;
  if (left + w > window.innerWidth - 12) left = Math.max(12, window.innerWidth - w - 12);
  if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
  wrap.style.left = `${left}px`;
  wrap.style.top = `${top}px`;

  wrap.querySelectorAll('.callout-opt').forEach((opt) => {
    opt.addEventListener('click', () => {
      applyCalloutType(lineNo, opt.dataset.type);
      closeCalloutPopup();
    });
  });

  const outside = (e) => { if (!wrap.contains(e.target) && e.target !== btn) closeCalloutPopup(); };
  const onKey = (e) => { if (e.key === 'Escape') closeCalloutPopup(); };
  const timer = setTimeout(() => {
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', onKey, true);
  }, 0);
  calloutPopupOff = () => {
    clearTimeout(timer);
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', onKey, true);
  };
}

function openEventForm(opts) {
  closeCalPopup();
  const ev = opts.ev || null;
  const lineNo = Number.isInteger(opts.lineNo) ? opts.lineNo : -1;
  const blockLine = Number.isInteger(opts.blockLine) ? opts.blockLine : -1;
  const cur = ev || {
    date: opts.date || dateStr(new Date()), time: '', title: '', color: 'purple', desc: '',
  };
  const attr = (v) => escapeHtml(String(v == null ? '' : v)).replace(/"/g, '&quot;');

  const wrap = document.createElement('div');
  wrap.className = 'cal-popup';
  wrap.innerHTML =
    `<div class="cal-pop-head">`
    + `<span class="cal-pop-dot c-${cur.color}"></span>`
    + `<input class="cal-pop-title" type="text" maxlength="120" placeholder="添加日程标题" value="${attr(cur.title)}">`
    + `<button type="button" class="cal-pop-close" title="关闭">×</button>`
    + `</div>`
    + `<div class="cal-pop-row">`
    + `<span class="cal-pop-label">日期</span>`
    + `<input class="cal-pop-date" type="date" value="${attr(cur.date)}">`
    + `<input class="cal-pop-time" type="time" value="${attr(cur.time)}">`
    + `</div>`
    + `<div class="cal-pop-row">`
    + `<span class="cal-pop-label">颜色</span>`
    + `<div class="cal-pop-colors">`
    + CAL_COLORS.map((c) => `<button type="button" class="cal-color c-${c}${c === cur.color ? ' active' : ''}" data-color="${c}" title="${CAL_COLOR_NAMES[c]}"></button>`).join('')
    + `</div></div>`
    + `<textarea class="cal-pop-desc" rows="2" placeholder="添加说明（可选）">${escapeHtml(cur.desc)}</textarea>`
    + `<div class="cal-pop-foot">`
    + (ev ? `<button type="button" class="cal-pop-del">删除</button>` : '')
    + `<span class="cal-pop-gap"></span>`
    + `<button type="button" class="cal-pop-cancel">取消</button>`
    + `<button type="button" class="cal-pop-save">保存</button>`
    + `</div>`;

  document.body.appendChild(wrap);
  calPopupEl = wrap;

  const w = 322;
  const h = wrap.offsetHeight || 262;
  let left = (opts.x || 0) + 14;
  let top = (opts.y || 0) + 10;
  if (left + w > window.innerWidth - 12) left = Math.max(12, (opts.x || 0) - w - 14);
  if (top + h > window.innerHeight - 12) top = Math.max(12, window.innerHeight - h - 12);
  wrap.style.left = `${left}px`;
  wrap.style.top = `${top}px`;

  const titleEl = wrap.querySelector('.cal-pop-title');
  const dateEl = wrap.querySelector('.cal-pop-date');
  const timeEl = wrap.querySelector('.cal-pop-time');
  const descEl = wrap.querySelector('.cal-pop-desc');
  const dotEl = wrap.querySelector('.cal-pop-dot');

  setTimeout(() => titleEl.focus(), 30);

  wrap.querySelectorAll('.cal-color').forEach((btn) => {
    btn.addEventListener('click', () => {
      wrap.querySelectorAll('.cal-color').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      dotEl.className = `cal-pop-dot c-${btn.dataset.color}`;
    });
  });

  wrap.querySelector('.cal-pop-close').addEventListener('click', closeCalPopup);
  wrap.querySelector('.cal-pop-cancel').addEventListener('click', closeCalPopup);

  const save = () => {
    const title = titleEl.value.trim();
    if (!title) { titleEl.focus(); toast('先填个标题', true); return; }
    const date = dateEl.value || cur.date;
    const time = timeEl.value || '';
    const colorBtn = wrap.querySelector('.cal-color.active');
    const next = {
      date,
      time,
      title,
      color: colorBtn ? colorBtn.dataset.color : cur.color,
      desc: descEl.value.trim(),
    };

    const lines = el.editor.value.split('\n');
    if (ev && lineNo >= 0 && lineNo < lines.length) {
      lines[lineNo] = calEventLine(next);
      applyText(lines.join('\n'));
    } else {
      const end = calBlockEnd(lines, blockLine);
      let at = end;
      for (let k = blockLine + 1; k < end; k += 1) {
        const other = parseCalEvent({ no: k, text: lines[k] });
        if (other && other.date >= date) { at = k; break; }
      }
      lines.splice(at, 0, calEventLine(next));
      applyText(lines.join('\n'));
    }
    closeCalPopup();
    toast('日程已保存');
  };

  wrap.querySelector('.cal-pop-save').addEventListener('click', save);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === titleEl) { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeCalPopup(); }
  });

  const del = wrap.querySelector('.cal-pop-del');
  if (del) {
    del.addEventListener('click', () => {
      const lines = el.editor.value.split('\n');
      if (lineNo >= 0 && lineNo < lines.length) {
        lines.splice(lineNo, 1);
        applyText(lines.join('\n'));
        toast('日程已删除');
      }
      closeCalPopup();
    });
  }

  const outside = (e) => { if (!wrap.contains(e.target)) closeCalPopup(); };
  const timer = setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  calPopupOff = () => {
    clearTimeout(timer);
    document.removeEventListener('mousedown', outside, true);
  };
}

el.preview.addEventListener('click', (event) => {
  /* pointerdown 里已经处理过切换，这次 click 不用再管 */
  if (suppressPreviewClick) { suppressPreviewClick = false; return; }
  const wiki = event.target.closest('.wiki-link');
  if (wiki) {
    event.preventDefault();
    const name = wiki.dataset.note;
    const target = resolveNoteId(name);
    if (target) openNote(target);
    else createNamedNote(name);
    return;
  }

  const tagLink = event.target.closest('.tag-link');
  if (tagLink) {
    event.preventDefault();
    const tag = tagLink.dataset.tag;
    state.activeTag = state.activeTag === tag ? '' : tag;
    renderTags();
    renderList();
    return;
  }

  const tocLink = event.target.closest('.toc-item');
  if (tocLink) {
    event.preventDefault();
    const id = (tocLink.getAttribute('href') || '').replace('#', '');
    const target = id ? el.preview.querySelector(`#${id}`) : null;
    if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  }

  const pdfBtn = event.target.closest('button.pdf-btn[data-pdf]');
  if (pdfBtn) {
    event.preventDefault();
    openPdfViewer(pdfBtn.dataset.pdf, pdfBtn.dataset.pdfName || 'PDF');
    return;
  }

  const img = event.target.closest('img');
  if (img) {
    event.preventDefault();
    openLightbox(img.getAttribute('src'));
    return;
  }

  const htmlToggle = event.target.closest('.html-toggle');
  if (htmlToggle) {
    const block = htmlToggle.closest('.html-block, .html-table-block');
    const frame = block.querySelector('.html-frame');
    const tableFrame = block.querySelector('.html-table-frame');
    const src = block.querySelector('.html-src');
    const showingSrc = src ? !src.hidden : false;
    if (src) src.hidden = showingSrc;
    if (frame) frame.hidden = !showingSrc;
    if (tableFrame) tableFrame.hidden = !showingSrc;
    htmlToggle.textContent = showingSrc ? '源码' : '预览';
    if (!showingSrc && frame) fitHtmlFrame(frame);
    return;
  }

  const copyBtn = event.target.closest('.copy-btn');
  if (copyBtn) {
    const block = copyBtn.closest('.code-block');
    const src = block.querySelector('.mermaid-src') || block.querySelector('code');
    const code = src ? src.innerText : '';
    navigator.clipboard.writeText(code).then(
      () => toast('已复制到剪贴板'),
      () => toast('复制失败，请手动选择', true),
    );
    return;
  }

  const typeBtn = event.target.closest('.callout-type-btn');
  if (typeBtn && el.preview.contains(typeBtn)) {
    event.preventDefault();
    event.stopPropagation();
    openCalloutTypePicker(typeBtn);
    return;
  }

  if (handleCalendarClick(event)) return;
  if (handleBlockEdit(event)) return;
});

/* ---- 预览里就地编辑（点哪块改哪块） ---- */
let blockEditState = null;
let cellEditState = null;
let inlineEditState = null;
let suppressPreviewClick = false;

/* 编辑态下按到编辑框外面：提交当前块；若按的是另一块，直接接着编辑那一块（一次点击搞定） */
document.addEventListener('pointerdown', (event) => {
  // 表格格内编辑：点到输入框外面先提交本格
  if (cellEditState && !cellEditState.cell.contains(event.target)) {
    suppressPreviewClick = true;
    setTimeout(() => { suppressPreviewClick = false; }, 150);
    closeCellEdit(true);
  }
  // 内容块片段就地编辑：点到输入框外面先提交本片段
  if (inlineEditState && !inlineEditState.el.contains(event.target)) {
    suppressPreviewClick = true;
    setTimeout(() => { suppressPreviewClick = false; }, 150);
    closeInlineEdit(true);
  }
  if (!blockEditState) return;
  if (blockEditState.holder.contains(event.target)) return;

  suppressPreviewClick = true;
  setTimeout(() => { suppressPreviewClick = false; }, 150);

  const blk = el.preview.contains(event.target) ? event.target.closest('[data-md-start]') : null;
  const range = blk ? { start: blk.dataset.mdStart, end: blk.dataset.mdEnd } : null;

  closeBlockEdit(true);

  if (range) {
    const found = el.preview.querySelector(`[data-md-start="${range.start}"][data-md-end="${range.end}"]`);
    if (found) startBlockEdit(found);
  }
}, true);

function closeBlockEdit(save) {
  const st = blockEditState;
  if (!st) return;
  blockEditState = null;

  if (!save) { renderPreview(); return; }

  const lines = el.editor.value.split('\n');
  const before = lines.slice(st.start, st.end + 1).join('\n');
  const next = st.ta.value.replace(/\r\n/g, '\n').split('\n');
  if (next.join('\n') === before) { renderPreview(); return; }
  lines.splice(st.start, st.end - st.start + 1, ...next);
  applyText(lines.join('\n'));
}

function startBlockEdit(block) {
  const start = Number(block.dataset.mdStart);
  const end = Number(block.dataset.mdEnd);
  if (!Number.isInteger(start) || start < 0) return false;

  const lines = el.editor.value.split('\n');
  if (start >= lines.length) return false;
  const stop = Math.min(Number.isInteger(end) && end >= start ? end : start, lines.length - 1);

  const ta = document.createElement('textarea');
  ta.className = 'block-editor';
  ta.spellcheck = false;
  ta.value = lines.slice(start, stop + 1).join('\n');

  const holder = document.createElement('div');
  holder.className = 'block-edit';
  holder.dataset.mdStart = String(start);
  holder.dataset.mdEnd = String(stop);
  holder.innerHTML = '<div class="block-edit-tip">Ctrl+Enter 保存 · Esc 取消</div>';
  holder.appendChild(ta);

  block.replaceWith(holder);
  blockEditState = { start, end: stop, ta, holder };

  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + 2}px`; };
  fit();
  setTimeout(() => { ta.focus(); ta.setSelectionRange(0, 0); fit(); }, 0);
  ta.addEventListener('input', fit);

  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeBlockEdit(false); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeBlockEdit(true); }
  });
  ta.addEventListener('blur', () => { /* 点别处的收尾统一由 document pointerdown 处理，这里不再提交，避免重绘抢在 click 前面 */ });
  return true;
}

/* ---- 表格单元格所见即所得就地编辑（只改文字，不动行列结构） ---- */

function joinTableRow(cells) {
  return '| ' + cells.join(' | ') + ' |';
}

function closeCellEdit(save) {
  const st = cellEditState;
  if (!st) return;
  cellEditState = null;

  if (!save) {
    st.cell.innerHTML = st.originalHtml;
    renderPreview();
    return;
  }

  const lines = el.editor.value.split('\n');
  if (st.lineNo < 0 || st.lineNo >= lines.length) { renderPreview(); return; }
  const cells = splitRow(lines[st.lineNo]);
  const raw = st.input.value.replace(/\r?\n/g, ' ').trim();
  if ((cells[st.col] || '') === raw) {
    // 值未变：只需把当前格还原成原样，不整表重绘，避免 detach 正要切入的下一格
    st.cell.innerHTML = st.originalHtml;
    return;
  }
  cells[st.col] = raw.replace(/\|/g, '\\|');
  lines[st.lineNo] = joinTableRow(cells);
  applyText(lines.join('\n'));
}

function startCellEdit(cell) {
  if (blockEditState) closeBlockEdit(true);
  // 防重入：正在编辑同一格则只聚焦，避免双击第二下重建输入框把文本清空；换格则先提交前一格
  if (cellEditState) {
    if (cellEditState.cell === cell) { cellEditState.input.focus(); return true; }
    closeCellEdit(true);
  }
  const block = cell.closest('.table-wrap');
  const start = Number(block.dataset.mdStart);
  const row = Number(cell.dataset.cellR);
  const col = Number(cell.dataset.cellC);
  if (!Number.isInteger(start) || !Number.isInteger(col)) return false;

  const lines = el.editor.value.split('\n');
  // 行映射：表头 row=0 → start；分隔行 start+1；数据行 row>=1 → start+1+row
  const lineNo = row === 0 ? start : start + 1 + row;
  if (lineNo < 0 || lineNo >= lines.length) return false;

  const originalHtml = cell.innerHTML;
  const originalText = cell.innerText.replace(/\s+/g, ' ').trim();

  const input = document.createElement('input');
  input.className = 'cell-editor';
  input.spellcheck = false;
  input.value = originalText;
  cell.innerHTML = '';
  cell.appendChild(input);

  cellEditState = { lineNo, col, cell, input, originalHtml, originalText };

  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeCellEdit(false); }
    else if (e.key === 'Enter') { e.preventDefault(); closeCellEdit(true); }
    else if (e.key === 'Tab') { e.preventDefault(); closeCellEdit(true); }
  });
  input.addEventListener('blur', () => { /* 收尾由 document pointerdown 统一处理 */ });
  return true;
}

/* ---- 内容块片段就地编辑：标题 / 待办 / 链接卡 / 时间线条目 / 徽章 / 进度条 ---- */

/** 把行内第 idx 个匹配片段交给 replacer 替换，返回新行；未命中返回原行 */
function replaceNthInline(line, re, idx, replacer) {
  let k = 0; let last = 0; let out = ''; let hit = false;
  for (const m of line.matchAll(re)) {
    if (k === idx) { out += line.slice(last, m.index) + replacer(m); last = m.index + m[0].length; hit = true; }
    k += 1;
  }
  if (!hit) return line;
  out += line.slice(last);
  return out;
}

/** 解析 `::: type arg` 的 arg 部分 */
function containerArg(line) {
  const m = line.match(/^:::\s*\w+(?:\s+(.*))?\s*$/);
  return m ? (m[1] || '') : '';
}

/** 计算某片段当前在源码里的原始文本（作为输入框初始值，避免丢掉 Markdown 符号） */
function inlineOriginalText(kind, line, idx) {
  if (kind === 'callout-title' || kind === 'fold-title') return containerArg(line).trim();
  if (kind === 'link-title' || kind === 'link-url') {
    const rest = containerArg(line);
    const m = rest.match(/(https?:\/\/\S+)\s*$/i);
    if (m) {
      const url = m[1];
      const title = rest.slice(0, m.index).replace(/[|\s]+$/, '').trim() || url;
      return kind === 'link-url' ? url : title;
    }
    return rest.trim();
  }
  if (kind === 'todo') {
    const m = line.match(/^\s*[-*+]\s*\[[ xX]\]\s*(.*)$/);
    return m ? m[1].trim() : line.trim();
  }
  if (kind === 'tl-when' || kind === 'tl-title' || kind === 'tl-desc') {
    const m = line.match(/^\s*[-*+]\s+(.*)$/);
    const parts = (m ? m[1] : line).split('|').map((p) => p.trim());
    if (kind === 'tl-when') return parts.length > 1 ? parts[0] : '';
    if (kind === 'tl-title') return parts.length > 1 ? parts[1] : parts[0];
    return parts.slice(2).join(' | ');
  }
  if (kind === 'badge') {
    const re = /\[!([^\]\n:]*?)(?::([A-Za-z]+))?\]/g;
    const m = Array.from(line.matchAll(re))[idx];
    return m ? (m[1] || '').trim() : '';
  }
  if (kind === 'prog') {
    const re = /\{\{(\d{1,3})%(?:\|([^}]*))?\}\}/g;
    const m = Array.from(line.matchAll(re))[idx];
    if (!m) return '';
    return m[2] ? `${m[1]}%|${m[2].trim()}` : `${m[1]}%`;
  }
  return line.trim();
}

/** 按片段类型把新值写回源码行，返回新行；值非法或无变化时返回 null */
function rebuildInlineLine(kind, line, idx, next) {
  const raw = next.replace(/\r?\n/g, ' ').trim();

  if (kind === 'callout-title' || kind === 'fold-title') {
    const m = line.match(/^(:::\s*\w+)([^\S\n]+.*)?$/);
    if (!m) return null;
    const rebuilt = m[1] + (raw ? ' ' + raw : '');
    return rebuilt === line ? null : rebuilt;
  }

  if (kind === 'link-title' || kind === 'link-url') {
    const rest = containerArg(line);
    const m = rest.match(/(https?:\/\/\S+)\s*$/i);
    let url = m ? m[1] : '';
    let title = m ? rest.slice(0, m.index).replace(/[|\s]+$/, '').trim() : rest.trim();
    if (kind === 'link-url') { if (!/^https?:\/\/\S+$/i.test(raw)) return null; url = raw; }
    else { title = raw; }
    const rebuilt = '::: link ' + (title && url ? `${title} ${url}` : (url || title));
    return rebuilt === line ? null : rebuilt;
  }

  if (kind === 'todo') {
    const m = line.match(/^(\s*[-*+]\s*\[[ xX]\]\s*)(.*)$/);
    if (!m) return null;
    const rebuilt = m[1] + raw;
    return rebuilt === line ? null : rebuilt;
  }

  if (kind === 'tl-when' || kind === 'tl-title' || kind === 'tl-desc') {
    const lm = line.match(/^(\s*[-*+]\s+)(.*)$/);
    if (!lm) return null;
    const parts = lm[2].split('|').map((p) => p.trim());
    if (kind === 'tl-when') { if (parts.length < 2) return null; parts[0] = raw; }
    else if (kind === 'tl-title') { if (parts.length > 1) parts[1] = raw; else parts[0] = raw; }
    else { if (parts.length >= 3) parts[2] = raw; else parts.push(raw); }
    const rebuilt = lm[1] + parts.join(' | ');
    return rebuilt === line ? null : rebuilt;
  }

  if (kind === 'badge') {
    const re = /\[!([^\]\n:]*?)(?::([A-Za-z]+))?\]/g;
    const rebuilt = replaceNthInline(line, re, idx, (mm) => {
      const color = mm[2] ? `:${mm[2]}` : '';
      return `[!${raw}${color}]`;
    });
    return rebuilt === line ? null : rebuilt;
  }

  if (kind === 'prog') {
    const pm = raw.match(/^(\d{1,3})\s*%(?:\|(.*))?$/);
    if (!pm) return null;
    const v = Math.max(0, Math.min(100, Number(pm[1])));
    const label = (pm[2] || '').trim();
    const frag = `{{${v}%${label ? '|' + label : ''}}}`;
    const re = /\{\{\d{1,3}%(?:\|[^}]*)?\}\}/g;
    const rebuilt = replaceNthInline(line, re, idx, () => frag);
    return rebuilt === line ? null : rebuilt;
  }

  return null;
}

function closeInlineEdit(save) {
  const st = inlineEditState;
  if (!st) return;
  inlineEditState = null;

  if (!save) {
    st.el.innerHTML = st.originalHtml;
    renderPreview();
    return;
  }

  const lines = el.editor.value.split('\n');
  if (st.lineNo < 0 || st.lineNo >= lines.length) { renderPreview(); return; }
  const rebuilt = rebuildInlineLine(st.kind, lines[st.lineNo], st.idx, st.input.value);
  if (rebuilt == null) {
    // 无变化或非法输入：还原当前片段，不整页重绘，避免 detach 正要切入的下一片段
    st.el.innerHTML = st.originalHtml;
    return;
  }
  lines[st.lineNo] = rebuilt;
  applyText(lines.join('\n'));
}

function startInlineEdit(host) {
  if (blockEditState) closeBlockEdit(true);
  if (cellEditState) closeCellEdit(true);
  // 防重入：正在编辑同一片段则只聚焦，避免双击第二下重建输入框清空文本
  if (inlineEditState) {
    if (inlineEditState.el === host) { inlineEditState.input.focus(); return true; }
    closeInlineEdit(true);
  }
  const kind = host.dataset.edit;
  const lineNo = Number(host.dataset.editLine);
  const idx = Number(host.dataset.editIdx) || 0;
  if (!kind || !Number.isInteger(lineNo)) return false;

  const lines = el.editor.value.split('\n');
  if (lineNo < 0 || lineNo >= lines.length) return false;
  const originalText = inlineOriginalText(kind, lines[lineNo], idx);

  const originalHtml = host.innerHTML;
  const input = document.createElement('input');
  input.className = 'cell-editor inline-editor';
  input.spellcheck = false;
  input.value = originalText;
  host.innerHTML = '';
  host.appendChild(input);

  inlineEditState = { kind, lineNo, idx, el: host, input, originalHtml, originalText };

  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeInlineEdit(false); }
    else if (e.key === 'Enter') { e.preventDefault(); closeInlineEdit(true); }
  });
  input.addEventListener('blur', () => { /* 收尾由 document pointerdown 统一处理 */ });
  return true;
}

function handleBlockEdit(event) {
  if (event.target.closest('.block-edit')) return false;
  if (event.target.closest('.wiki-link, .tag-link, .copy-btn, .task-check, .cal-nav, .cal-event, .cal-cell, .cal-zoom-btn, .cal-popup, .fold summary, .callout-type-btn, .callout-pop')) return false;

  // 普通管道表格：点单元格直接进格内编辑（带坐标标记的才是管道表，html-table 合并表不命中）
  const cell = event.target.closest('td[data-cell-c], th[data-cell-c]');
  if (cell && el.preview.contains(cell)) {
    if (startCellEdit(cell)) event.preventDefault();
    return true;
  }

  // 内容块片段：标题 / 待办文字 / 链接卡 / 时间线 / 徽章 / 进度条，点本体就地改
  const frag = event.target.closest('[data-edit]');
  if (frag && el.preview.contains(frag)) {
    event.preventDefault();
    event.stopPropagation();
    return startInlineEdit(frag);
  }

  const block = event.target.closest('[data-md-start]');
  if (!block || !el.preview.contains(block)) return false;

  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && String(sel).length > 1) return false;

  return startBlockEdit(block);
}

/* ---- 日历放大浮层 ---- */
let calZoomEl = null;

function closeCalZoom() {
  if (calZoomEl) { calZoomEl.remove(); calZoomEl = null; }
  state.calZoomLine = null;
}

/** 从正文里取出第 lineNo 行那个 calendar 块的内容行（带行号，parseCalEvent 认 {text,no}） */
function calBlockInner(lines, lineNo) {
  const out = [];
  for (let k = lineNo + 1; k < lines.length && !/^:::\s*$/.test(lines[k]); k += 1) {
    out.push({ no: k, text: lines[k] });
  }
  return out;
}

function renderCalZoom() {
  if (!calZoomEl || state.calZoomLine === null) return;
  const lines = el.editor.value.split('\n');
  const lineNo = state.calZoomLine;
  if (lineNo < 0 || lineNo >= lines.length || !/^:::\s*calendar\b/i.test(lines[lineNo])) {
    closeCalZoom();
    return;
  }
  const arg = lines[lineNo].replace(/^:::\s*calendar\s*/i, '').trim();
  const inner = calBlockInner(lines, lineNo);
  calZoomEl.querySelector('.cal-zoom-body').innerHTML =
    calendarHtml(arg, knownNotes, lineNo, inner, { zoom: false });
}

function syncCalZoom() {
  if (!calZoomEl || state.calZoomLine === null) return;
  renderCalZoom();
}

function openCalZoom(lineNo) {
  closeCalZoom();
  const mask = document.createElement('div');
  mask.className = 'cal-zoom-mask';
  mask.innerHTML = '<div class="cal-zoom">'
    + '<div class="cal-zoom-head"><span>放大查看日程</span>'
    + '<button type="button" class="cal-zoom-close" title="关闭">×</button></div>'
    + '<div class="cal-zoom-body"></div></div>';
  document.body.appendChild(mask);
  calZoomEl = mask;
  state.calZoomLine = lineNo;
  renderCalZoom();

  mask.addEventListener('click', (event) => {
    if (event.target === mask) { closeCalZoom(); return; }
    if (event.target.closest('.cal-zoom-close')) { closeCalZoom(); return; }
    handleCalendarClick(event);
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && calZoomEl) closeCalZoom();
});

/** 日历上的点击（月份切换 / 日程条 / 日期格），主预览和放大浮层共用 */
function handleCalendarClick(event) {
  const nav = event.target.closest('.cal-nav');
  if (nav && !nav.classList.contains('cal-zoom-btn')) {
    const lineNo = Number(nav.dataset.line);
    const month = nav.dataset.month;
    const lines = el.editor.value.split('\n');
    if (lineNo >= 0 && lineNo < lines.length && /^:::\s*calendar\b/i.test(lines[lineNo])) {
      lines[lineNo] = `::: calendar ${month}`;
      applyText(lines.join('\n'));
    }
    return true;
  }

  const zoomBtn = event.target.closest('.cal-zoom-btn');
  if (zoomBtn) {
    openCalZoom(Number(zoomBtn.dataset.line));
    return true;
  }

  const chip = event.target.closest('.cal-event');
  if (chip) {
    event.preventDefault();
    const lines = el.editor.value.split('\n');
    const lineNo = Number(chip.dataset.line);
    const ev = parseCalEvent({ no: lineNo, text: lines[lineNo] || '' });
    if (ev) {
      const card = chip.closest('.calendar-card');
      openEventForm({
        ev,
        lineNo,
        blockLine: Number(card ? card.dataset.block : -1),
        x: event.clientX,
        y: event.clientY,
      });
    }
    return true;
  }

  const cell = event.target.closest('.cal-cell[data-date]');
  if (cell) {
    event.preventDefault();
    openEventForm({
      date: cell.dataset.date,
      blockLine: Number(cell.dataset.block),
      x: event.clientX,
      y: event.clientY,
    });
    return true;
  }
  return false;
}

/* ================================================================
 *  HTML 源码 → 纯文本
 * ================================================================ */

const HTML_ENTITIES = [
  ['&nbsp;', ' '], ['&lt;', '<'], ['&gt;', '>'], ['&quot;', '"'],
  ['&apos;', "'"], ['&#39;', "'"], ['&amp;', '&'],
];

function decodeEntities(text) {
  let out = text;
  for (const [from, to] of HTML_ENTITIES) out = out.split(from).join(to);
  return out.replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)));
}

/** 把正文里夹带的 HTML 标签剥成纯文字：<br> → 换行，<li> → -，<h1~6> → #，<!--注释--> → > 引用 */
function stripHtmlTags(text) {
  let out = text
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--([\s\S]*?)-->/g, (m, inner) => (inner.trim() ? `\n> ${inner.trim()}\n` : ''))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<h([1-6])[^>]*>/gi, (m, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<(p|div|tr|blockquote|section|article|dd|dt)[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|tr|blockquote|section|article|dd|dt|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '');

  out = decodeEntities(out).replace(/\u00a0/g, ' ');
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 把剪贴板里的富文本 HTML 转成 Markdown（粘网页时用） */
function htmlToMarkdown(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const chunks = [];
  let buf = '';
  const olStack = [];   // 每个 <ol> 一个递增计数器，用于生成 1. 2. 3. 序号

  const flush = () => {
    const t = buf.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
    if (t) chunks.push(t);
    buf = '';
  };
  const kids = (node) => Array.from(node.childNodes).forEach(walk);

  const tableToMd = (node) => {
    // 含合并单元格（rowspan / colspan）：Markdown 管道表表达不了，保留原始 HTML，
    // 用专用围栏交给预览侧白名单清洗后直接渲染；渲染前不做转义
    if (node.querySelector('[rowspan],[colspan]')) {
      return '```html-table\n' + node.outerHTML.trim() + '\n```';
    }
    const rows = Array.from(node.querySelectorAll('tr')).map((tr) => Array.from(tr.querySelectorAll('th,td'))
      .map((td) => td.textContent.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')));
    if (!rows.length) return '';
    const width = Math.max(...rows.map((r) => r.length));
    const pad = (r) => r.concat(new Array(width - r.length).fill('')).join(' | ');
    return ['\u007c ' + pad(rows[0]) + ' \u007c', '\u007c ' + new Array(width).fill('---').join(' \u007c ') + ' \u007c']
      .concat(rows.slice(1).map((r) => '\u007c ' + pad(r) + ' \u007c'))
      .join('\n');
  };

  function walk(node) {
    if (node.nodeType === 3) { buf += node.nodeValue.replace(/\s+/g, ' '); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'head') return;
    if (tag === 'br') { buf += '\n'; return; }
    if (tag === 'img') {
      const src = node.getAttribute('src');
      if (src && src.startsWith('data:')) flush();
      else if (src) buf += `![](${src})`;
      return;
    }
    if (tag === 'pre') {
      flush();
      const code = node.textContent.replace(/\n$/, '');
      if (code.trim()) chunks.push(`\`\`\`\n${code}\n\`\`\``);
      return;
    }
    if (tag === 'strong' || tag === 'b') { buf += '**'; kids(node); buf += '**'; return; }
    if (tag === 'em' || tag === 'i') { buf += '*'; kids(node); buf += '*'; return; }
    if (tag === 'code') { buf += '`'; kids(node); buf += '`'; return; }
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      buf += '[' ; kids(node); buf += `](${href})`;
      return;
    }
    if (tag === 'li') {
      flush();
      if (olStack.length) {
        olStack[olStack.length - 1] += 1;
        buf += `${olStack[olStack.length - 1]}. `;
      } else {
        buf += '- ';
      }
      kids(node);
      flush();
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      flush();
      buf += `${'#'.repeat(Number(tag[1]))} `;
      kids(node);
      flush();
      return;
    }
    if (tag === 'table') { flush(); const md = tableToMd(node); if (md) chunks.push(md); return; }
    if (tag === 'ol') {
      flush(); olStack.push(0); kids(node); olStack.pop(); flush(); return;
    }
    if (tag === 'ul') {
      flush(); kids(node); flush(); return;
    }
    if (['p', 'div', 'section', 'article', 'blockquote', 'tr', 'dd', 'dt', 'header', 'footer', 'figure'].includes(tag)) {
      flush();
      kids(node);
      flush();
      return;
    }
    kids(node);
  }

  kids(doc.body);
  flush();
  return chunks.join('\n\n');
}

/** 把一段 Markdown 里连续的有序列表序号重写为递增 1. 2. 3.（项间允许空行）；代码块围栏内不动 */
function normalizeOrderedLists(md) {
  const lines = String(md == null ? '' : md).split('\n');
  const itemRe = /^(\s*)(\d+)([.)])(\s+)(.*)$/;
  const ulRe = /^(\s*)[-*+]\s+/;
  let count = 0;
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i];
    if (/^\s*```/.test(t)) { inFence = !inFence; count = 0; continue; }
    if (inFence) continue;
    const om = t.match(itemRe);
    if (om) {
      count += 1;
      lines[i] = `${om[1]}${count}${om[3]}${om[4]}${om[5]}`;
      continue;
    }
    if (/^\s*$/.test(t)) continue;   // 松散列表：空行不重置计数
    if (ulRe.test(t)) { count = 0; continue; }
    count = 0;                        // 标题/表格/段落/容器等其他块中断有序列表
  }
  return lines.join('\n');
}

/** 清理当前笔记里的 HTML 标签 */
function cleanHtmlInNote() {
  if (!state.currentId) return;
  const before = el.editor.value;
  const after = stripHtmlTags(before);
  if (after === before) { toast('正文里没有需要清理的 HTML 标签'); return; }
  const tagCount = (before.match(/<[^>]*>/g) || []).length;
  if (!confirm(`将剥掉正文里的 ${tagCount} 个 HTML 标签，还原成纯文本。\n\n继续？`)) return;
  applyText(after);
  flushSave();
  toast(`已清理 ${tagCount} 个标签`);
}

/* ================================================================
 *  PDF 内置阅读器（vendor/pdfjs 离线，第一次点开才加载库）
 * ================================================================ */

let pdfLibPromise = null;
let pdfTask = null;
let pdfDoc = null;
let pdfPageNo = 1;
let pdfRenderToken = 0;

function loadPdfLib() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfLibPromise) return pdfLibPromise;
  pdfLibPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/pdfjs/pdf.min.js';
    s.onload = () => {
      if (!window.pdfjsLib) { reject(new Error('pdf.min.js 加载后没有 pdfjsLib')); return; }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
      resolve(window.pdfjsLib);
    };
    s.onerror = () => { pdfLibPromise = null; reject(new Error('pdf.min.js 加载失败')); };
    document.head.appendChild(s);
  });
  return pdfLibPromise;
}

function pdfViewerEls() {
  let box = document.getElementById('pdf-view');
  if (box) return box;
  box = document.createElement('div');
  box.id = 'pdf-view';
  box.className = 'pdf-view';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'PDF 预览');
  box.innerHTML = '<div class="pdf-view-head"><span class="pdf-view-name"></span>'
    + '<span class="pdf-view-pages"></span>'
    + '<span class="pdf-view-acts">'
    + '<button type="button" data-pdf-act="prev" title="上一页（←）">上一页</button>'
    + '<button type="button" data-pdf-act="next" title="下一页（→）">下一页</button>'
    + '<button type="button" data-pdf-act="close" title="关闭（Esc）">关闭</button>'
    + '</span></div>'
    + '<div class="pdf-view-body"><canvas id="pdf-canvas"></canvas></div>';
  box.addEventListener('click', (ev) => {
    if (ev.target === box) { closePdfViewer(); return; }
    const btn = ev.target.closest('button[data-pdf-act]');
    if (!btn) return;
    const act = btn.dataset.pdfAct;
    if (act === 'close') closePdfViewer();
    else if (act === 'prev') pdfGo(pdfPageNo - 1);
    else if (act === 'next') pdfGo(pdfPageNo + 1);
  });
  document.body.appendChild(box);
  return box;
}

async function openPdfViewer(src, name) {
  const box = pdfViewerEls();
  box.querySelector('.pdf-view-name').textContent = name || 'PDF';
  box.querySelector('.pdf-view-pages').textContent = '加载中…';
  box.hidden = false;
  document.body.classList.add('pdf-view-open');
  pdfPageNo = 1;
  if (pdfTask) { try { await pdfTask.destroy(); } catch { /* 旧的已经没了 */ } pdfTask = null; pdfDoc = null; }
  try {
    const lib = await loadPdfLib();
    pdfTask = lib.getDocument({ url: src });
    pdfDoc = await pdfTask.promise;
    await pdfRenderPage();
  } catch (err) {
    box.querySelector('.pdf-view-pages').textContent = `打不开：${err.message}`;
  }
}

async function pdfGo(n) {
  if (!pdfDoc) return;
  const page = Math.max(1, Math.min(pdfDoc.numPages, n));
  if (page === pdfPageNo) return;
  pdfPageNo = page;
  await pdfRenderPage();
}

async function pdfRenderPage() {
  if (!pdfDoc) return;
  const token = ++pdfRenderToken;
  const box = document.getElementById('pdf-view');
  const body = box.querySelector('.pdf-view-body');
  const canvas = document.getElementById('pdf-canvas');
  const label = box.querySelector('.pdf-view-pages');
  const page = await pdfDoc.getPage(pdfPageNo);
  if (token !== pdfRenderToken) return;      // 连点翻页时丢掉过期的那一帧
  const avail = Math.max(280, (body.clientWidth || 800) - 28);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: avail / base.width });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await page.render({ canvasContext: ctx, viewport }).promise;
  label.textContent = `${pdfPageNo} / ${pdfDoc.numPages}`;
}

function closePdfViewer() {
  const box = document.getElementById('pdf-view');
  if (box) box.hidden = true;
  document.body.classList.remove('pdf-view-open');
  pdfRenderToken += 1;
  if (pdfTask) { try { pdfTask.destroy(); } catch { /* 已经关掉 */ } }
  pdfTask = null;
  pdfDoc = null;
  const canvas = document.getElementById('pdf-canvas');
  if (canvas) { canvas.width = 1; canvas.height = 1; }
}

document.addEventListener('keydown', (ev) => {
  const box = document.getElementById('pdf-view');
  if (!box || box.hidden) return;
  if (ev.key === 'Escape') { ev.preventDefault(); closePdfViewer(); }
  else if (ev.key === 'ArrowLeft') { ev.preventDefault(); pdfGo(pdfPageNo - 1); }
  else if (ev.key === 'ArrowRight') { ev.preventDefault(); pdfGo(pdfPageNo + 1); }
});
