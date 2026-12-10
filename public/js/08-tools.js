/* NoteBook 前端｜工具栏快捷键 / 拖文件导入
 * 原 app.js 第 5370–5827 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  工具栏与快捷键
 * ================================================================ */

const insertMenu = document.getElementById('insert-menu');
const btnInsertMore = document.getElementById('btn-insert-more');
function closeInsertMenu() { if (insertMenu) insertMenu.hidden = true; }

/* 真正执行插入：工具栏按钮和「＋」菜单共用 */
function runInsert(kind) {
  if (kind === 'image') { el.fileInput.click(); return; }
  if (kind === 'emoji') { openDrawer('emoji'); return; }
  if (kind === 'bold') { wrapSelection('**', '**', '加粗文字'); return; }
  if (kind === 'italic') { wrapSelection('*', '*', '斜体文字'); return; }
  if (kind === 'code') { wrapSelection('`', '`', '代码'); return; }
  if (kind === 'link') { insertLink(); return; }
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

/* 菜单不在插入组里了（避免被横向滚动 / 渐隐裁掉），打开时按按钮位置贴上去 */
function openInsertMenu() {
  if (!insertMenu) return;
  insertMenu.hidden = false;
  const r = btnInsertMore.getBoundingClientRect();
  const w = insertMenu.offsetWidth;
  const h = insertMenu.offsetHeight;
  let left = Math.min(r.right - w, innerWidth - w - 10);
  left = Math.max(10, left);
  let top = r.bottom + 6;
  if (top + h > innerHeight - 10) top = Math.max(10, r.top - 6 - h);
  insertMenu.style.left = left + 'px';
  insertMenu.style.top = top + 'px';
}

if (el.insertGroup) {
  el.insertGroup.addEventListener('click', (event) => {
    if (event.target.closest('#btn-insert-more')) {
      if (!insertMenu) return;
      if (insertMenu.hidden) openInsertMenu(); else closeInsertMenu();
      return;
    }
    const btn = event.target.closest('[data-insert]');
    if (!btn) return;
    closeInsertMenu();
    runInsert(btn.dataset.insert);
  });

  // 插入组横向滚动时菜单位置会失效，直接收起
  el.insertGroup.addEventListener('scroll', closeInsertMenu, { passive: true });
}

if (insertMenu) {
  // 阻止按钮夺走编辑器焦点，保证行内包裹时选区不丢
  insertMenu.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-insert]')) event.preventDefault();
  });
  insertMenu.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-insert]');
    if (!btn) return;
    closeInsertMenu();
    runInsert(btn.dataset.insert);
  });
}

document.addEventListener('click', (event) => {
  if (!insertMenu || insertMenu.hidden) return;
  if (event.target.closest('#insert-menu') || event.target.closest('#btn-insert-more')) return;
  closeInsertMenu();
});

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
  applyText(text, el.editor.selectionStart || 0);
  toast(`已重新指定为 ${data.path}，替换了 ${count} 处引用`);
});

el.editor.addEventListener('input', markEdited);

if (el.btnClean) el.btnClean.addEventListener('click', cleanHtmlInNote);
if (el.btnUndo) el.btnUndo.addEventListener('click', () => { el.editor.focus(); document.execCommand('undo'); });
if (el.btnRedo) el.btnRedo.addEventListener('click', () => { el.editor.focus(); document.execCommand('redo'); });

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
    for (let i = 0; i < pipes.length; i += 1) {
      if (pipes[i] > rel) { idx = i; break; }
    }
    if (idx < 0) return false;      // 已经在最后一格
  }

  let target = pipes[idx] + 1;
  while (target < line.length && line[target] === ' ') target += 1;
  el.editor.setSelectionRange(start + target, start + target);
  return true;
}

/** Enter 智能续行：列表 / 任务 / 引用 / 表格；返回 true 表示已处理 */
function smartEnter() {
  const s = el.editor.selectionStart;
  const e = el.editor.selectionEnd;
  if (s !== e) return false;

  const { value, start } = lineBoundsAt(s);
  const line = value.slice(start, s);

  // 表格：补一行等列数的空单元格
  if (/^\s*\|.*\|\s*$/.test(line)) {
    const cols = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').length;
    if (cols < 1) return false;
    const { end } = lineBoundsAt(s);
    let insertAt = e;
    // 当前行是表头时，下一行是分隔行（| --- |），新行要插在分隔行之后，否则表格结构会被破坏
    if (end < value.length) {
      const nextEnd = value.indexOf('\n', end + 1);
      const nextLine = value.slice(end + 1, nextEnd < 0 ? value.length : nextEnd);
      if (/^\s*\|[-:|\s]+\|\s*$/.test(nextLine)) {
        insertAt = nextEnd < 0 ? value.length : nextEnd;
      }
    }
    const filler = '\n|' + '   |'.repeat(cols);
    applyText(value.slice(0, insertAt) + filler + value.slice(insertAt), insertAt + 2);
    return true;
  }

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

el.editor.addEventListener('keydown', (event) => {
  const ctrl = event.ctrlKey || event.metaKey;

  if (ctrl && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'b') { event.preventDefault(); wrapSelection('**', '**', '加粗文字'); return; }
    if (key === 'i') { event.preventDefault(); wrapSelection('*', '*', '斜体文字'); return; }
    if (key === 'k') { event.preventDefault(); insertLink(); return; }
    if (event.code === 'Digit5' && event.shiftKey) { event.preventDefault(); wrapSelection('`', '`', '代码'); return; }
    return;
  }

  if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
    if (smartEnter()) event.preventDefault();
    return;
  }

  if (event.key !== 'Tab') return;
  event.preventDefault();
  if (tableMove(event.shiftKey)) return;
  const start = el.editor.selectionStart;
  el.editor.setRangeText('  ', start, el.editor.selectionEnd, 'end');
  markEdited();
});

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
  const plainRaw = cd.getData('text/plain') || '';

  // Excel / WPS 复制时同时带 HTML 和制表符文本，HTML 那份只有样式没用，优先按 TSV 转表
  // 但代码块里粘贴要保持原样（缩进代码也带制表符），别转成表
  if (plainRaw.indexOf('\t') >= 0 && !caretInFence(el.editor.selectionStart)) {
    const table = tsvToMarkdown(plainRaw);
    if (table) {
      event.preventDefault();
      const start = el.editor.selectionStart;
      el.editor.setRangeText(table, start, el.editor.selectionEnd, 'end');
      markEdited();
      toast(`已把表格转成 Markdown（${table.split('\n').length - 2} 行）`);
      return;
    }
  }

  const html = cd.getData('text/html');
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
  el.editor.setRangeText(md, start, el.editor.selectionEnd, 'end');
  markEdited();
  if (fromHtml) toast('已把网页内容转成纯文本（按住 Shift 再粘贴可保留原 HTML）');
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
  applyText(next, start + prefix.length + text.length);
  el.editor.focus();
}

/** 纯光标处内联插入（不自动换行，用于表情等短字符） */
function insertInline(text) {
  if (!state.currentId) { toast('先打开一篇笔记再插入', true); return; }
  const value = el.editor.value;
  const start = el.editor.selectionStart;
  const end = el.editor.selectionEnd;
  const next = value.slice(0, start) + text + value.slice(end);
  applyText(next, start + text.length);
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
  if (event.key === 'Escape') { el.noteName.value = state.currentId ? noteBase(state.currentId) : ''; el.noteName.blur(); }
});
el.noteName.addEventListener('blur', () => { renameNote(); });

el.btnNewEmpty.addEventListener('click', () => createNote());
el.btnDelete.addEventListener('click', deleteNote);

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

  const mirror = document.createElement('div');
  mirror.className = 'ac-mirror';
  mirror.setAttribute('aria-hidden', 'true');
  document.body.appendChild(mirror);

  let items = [];
  let active = 0;
  let mode = '';      // 'note' | 'tag'
  let from = 0;       // 替换区间起点（'[[' 或 '#' 之后）
  let query = '';

  /** 用镜像 div 量出光标在页面上的坐标（textarea 本身拿不到 caret 位置） */
  function caretPoint() {
    const cs = getComputedStyle(ta);
    const rect = ta.getBoundingClientRect();
    const props = [
      'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
      'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform',
      'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
      'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
      'whiteSpace', 'overflowWrap', 'wordBreak',
    ];
    mirror.style.position = 'absolute';
    mirror.style.left = '-10000px';
    mirror.style.top = '0';
    mirror.style.visibility = 'hidden';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'break-word';
    for (const p of props) mirror.style[p] = cs[p];
    mirror.style.width = `${ta.clientWidth}px`;
    mirror.textContent = ta.value.slice(0, ta.selectionStart);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    const lineH = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const top = rect.top + (parseFloat(cs.borderTopWidth) || 0) + marker.offsetTop - ta.scrollTop + lineH;
    const left = rect.left + (parseFloat(cs.borderLeftWidth) || 0) + marker.offsetLeft - ta.scrollLeft;
    return { top, left };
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
