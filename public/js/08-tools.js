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
  const html = cd.getData('text/html');
  let md = '';
  let fromHtml = false;
  if (html && /<(p|div|span|font|br|table|li|h[1-6]|strong|b|em|i|a)\b/i.test(html)) {
    md = htmlToMarkdown(html);
    fromHtml = true;
  } else {
    const plain = cd.getData('text/plain') || '';
    // 纯文本里若带全 1 的有序列表，规范化序号；不含列表项则放行默认粘贴
    if (!/\d+[.)]\s+\S/.test(plain)) return;
    md = plain;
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
