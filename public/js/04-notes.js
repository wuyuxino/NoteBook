/* NoteBook 前端｜笔记与分类操作 / 保存 / 外部改动
 * 原 app.js 第 1936–2705 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  笔记数据操作
 * ================================================================ */

async function refreshNotes() {
  try {
    state.notes = await api('/api/notes');
  } catch (err) {
    state.notes = [];
    setStatus('无法连接本地服务', 'error');
    toast(`无法连接本地服务：${err.message}`, true);
  }
  try {
    const res = await api('/api/folders');
    state.folders = Array.isArray(res && res.folders) ? res.folders : [];
  } catch {
    state.folders = [];
  }
  try {
    const order = await api('/api/order');
    state.order = { notes: order.notes || {}, folders: order.folders || {} };
  } catch {
    state.order = { notes: {}, folders: {} };
  }
  try {
    const res = await api('/api/tags');
    state.tags = Array.isArray(res) ? res : [];
  } catch {
    state.tags = [];
  }
  // 当前标签已无笔记命中（如被删光）就退出该筛选
  if (state.activeTag && !state.notes.some((n) => (n.tags || []).some((t) => t.toLowerCase() === state.activeTag.toLowerCase()))) {
    state.activeTag = '';
  }
  renderTags();
  renderList();
  refreshAssetMeta();
}

/* ---------- assets 图片尺寸（只用于给 <img> 补 width/height，拿不到也不影响显示） ---------- */

let assetMetaBusy = false;
function refreshAssetMeta() {
  if (assetMetaBusy) return Promise.resolve();
  assetMetaBusy = true;
  return api('/api/assets/meta', {}, 8000)
    .then((map) => {
      const next = {};
      for (const [name, wh] of Object.entries(map || {})) {
        if (Array.isArray(wh) && wh[0] > 0 && wh[1] > 0) next[name] = wh;
      }
      const before = Object.keys(state.assetMeta || {}).length;
      state.assetMeta = next;
      // 尺寸表变了（首屏才拿到 / 有新附件）就重画一次预览，让已有 <img> 也带上宽高
      if (Object.keys(next).length !== before && state.currentId) schedulePreview(true);
    })
    .catch(() => { /* 服务端 404 或读取失败：不补宽高，图片照常显示 */ })
    .finally(() => { assetMetaBusy = false; });
}

/* ---------- 记住每篇的阅读位置（滚动 + 光标） ---------- */

const POS_PREFIX = 'nb_pos_';

function readPos(id) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(POS_PREFIX + id);
    if (!raw) return null;
    const pos = JSON.parse(raw);
    return pos && typeof pos === 'object' ? pos : null;
  } catch {
    return null;
  }
}

/** 把当前这篇的滚动位置和光标存进 localStorage（切篇 / 滚动时调） */
function savePos() {
  const id = state.currentId;
  if (!id) return;
  try {
    localStorage.setItem(POS_PREFIX + id, JSON.stringify({
      e: Math.round(el.editor.scrollTop),
      p: Math.round(el.previewPane.scrollTop),
      c: el.editor.selectionStart,
      t: Date.now(),
    }));
  } catch {
    /* 存不下就算了，不影响写作 */
  }
}

/** 打开笔记后恢复上次的位置；没有记录就回到顶部 */
function restorePos(id) {
  const pos = readPos(id);
  const caret = pos && Number.isFinite(pos.c) ? Math.min(pos.c, el.editor.value.length) : 0;
  try {
    el.editor.setSelectionRange(caret, caret);
  } catch {
    /* 某些状态下 setSelectionRange 会抛，忽略 */
  }
  el.editor.scrollTop = pos && Number.isFinite(pos.e) ? pos.e : 0;
  const pv = pos && Number.isFinite(pos.p) ? pos.p : 0;
  requestAnimationFrame(() => { el.previewPane.scrollTop = pv; });
}

let posSaveTimer = 0;
function schedulePosSave() {
  clearTimeout(posSaveTimer);
  posSaveTimer = setTimeout(savePos, 250);
}

el.editor.addEventListener('scroll', schedulePosSave, { passive: true });
el.previewPane.addEventListener('scroll', schedulePosSave, { passive: true });

async function openNote(id, { focus = false } = {}) {
  if (state.currentId === id) {
    if (focus) el.editor.focus();
    return;
  }
  await flushSave();
  savePos();          // 先把上一篇读到哪记下来
  closeCalZoom();

  let data;
  try {
    data = await api(`/api/note?id=${encodeURIComponent(id)}`);
  } catch (err) {
    toast(`打开失败：${err.message}`, true);
    await refreshNotes();
    return;
  }

  state.currentId = id;
  state.editSeq = 0;
  state.savedSeq = 0;
  clearSearchHighlight();
  searchQuery = '';
  state.fileStat = typeof data.mtime === 'number' ? { mtime: data.mtime } : null;
  state.selectedFolder = noteParent(id);
  el.editor.value = data.content;
  resetCharsBaseline(id, data.content);
  setNoteName(noteBase(id));
  el.savedAt.textContent = fmtTime(data.mtime);
  localStorage.setItem(LS.last, id);
  expandTo(state.selectedFolder);

  showWorkspace(true);
  renderPreview(true);   // 换笔记：整篇重建，别让上一篇的节点被复用到新正文里
  updateWordCount();
  renderList();
  renderTags();          // 标签行默认把「本篇用到的标签」排前面，换篇要重排
  // 回到这篇上次读到的地方（第一次打开就是顶部）
  restorePos(id);
  // 切到另一篇时，若反向链接抽屉还开着，按新篇目刷新
  if (!el.drawer.hidden && drawerMode === 'backlink') renderBacklinks();
  setStatus('已打开');

  if (focus) {
    el.editor.focus();
    const end = el.editor.value.length;
    el.editor.setSelectionRange(end, end);
  }
}

async function createNote(opts = {}) {
  await flushSave();
  const folder = typeof opts.folder === 'string' ? opts.folder : state.selectedFolder;
  try {
    const name = folder ? `${folder}/未命名笔记` : '未命名笔记';
    const res = await api('/api/notes', jsonPost({ content: '', name }));
    state.selectedFolder = folder;
    expandTo(folder);
    await refreshNotes();
    await openNote(res.id, { focus: true });
    el.noteName.select();
    toast('已新建笔记');
  } catch (err) {
    toast(`新建失败：${err.message}`, true);
  }
}

/** 一键日记：按当天日期新建一篇，预置待办 + 记录骨架 */
async function newDiaryNote() {
  await flushSave();
  const date = dateStr(new Date());
  const folder = state.selectedFolder;
  const name = folder ? `${folder}/${date}` : date;
  const diary = NOTE_TEMPLATES.find((t) => t.id === 'diary');
  const content = applyTemplateVars(diary.body(), templateVars(folder, date)).text;
  try {
    const res = await api('/api/notes', jsonPost({ content, name }));
    state.selectedFolder = folder;
    expandTo(folder);
    await refreshNotes();
    await openNote(res.id, { focus: true });
    toast('已新建今日笔记');
  } catch (err) {
    toast(`新建失败：${err.message}`, true);
  }
}

/** 从 [[双链]] 点进来时，按名字新建 */
async function createNamedNote(name) {
  await flushSave();
  try {
    const res = await api('/api/notes', jsonPost({ name, content: `# ${name}\n\n` }));
    await refreshNotes();
    await openNote(res.id, { focus: true });
    setStatus(`已新建《${res.id}》`, 'ok');
    toast(`《${name}》不存在，已新建`);
  } catch (err) {
    toast(`新建失败：${err.message}`, true);
  }
}

/* ---------- 模板库：内置骨架，可按模板新建或插入当前笔记 ---------- */

const TEMPLATE_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * 模板里能用的占位变量：{{date}} {{time}} {{weekday}} {{title}} {{folder}}
 * 另有 {{cursor}}：替换后光标落在这里，不会留在正文里。
 */
function templateVars(folder, title) {
  const now = new Date();
  return {
    date: dateStr(now),
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    weekday: TEMPLATE_WEEKDAYS[now.getDay()],
    title: title || '',
    folder: folder || '根目录',
  };
}

/** 把 {{xx}} 换成实际值；未识别的占位符原样留着，方便用户自己加 */
function applyTemplateVars(text, vars) {
  const out = String(text).replace(/\{\{\s*(date|time|weekday|title|folder)\s*\}\}/g, (m, key) => (
    vars[key] === undefined ? m : String(vars[key])
  ));
  const CURSOR = '{{cursor}}';
  const ci = out.indexOf(CURSOR);
  if (ci >= 0) return { text: out.slice(0, ci) + out.slice(ci + CURSOR.length), caret: ci };
  return { text: out, caret: null };
}

const NOTE_TEMPLATES = [
  { id: 'diary', name: '日记', desc: '待办 + 当日记录', body: () => [
    '# {{date}}', '', '> {{weekday}}', '',
    '## 待办', '- [ ] {{cursor}}', '', '## 记录', '',
  ].join('\n') },
  { id: 'meeting', name: '会议记录', desc: '参会 / 结论 / 行动项', body: () => [
    '# 会议记录', '', '**时间：** {{date}} {{time}}', '**参会：** ', '**分类：** {{folder}}', '',
    '## 议题', '- {{cursor}}', '', '## 结论', '', '## 行动项', '- [ ] ', '',
  ].join('\n') },
  { id: 'todo', name: '待办清单', desc: '分组待办事项', body: () => [
    '# 待办清单', '', '**创建：** {{date}} {{weekday}}', '',
    '## 进行中', '- [ ] {{cursor}}', '', '## 待安排', '- [ ] ', '',
  ].join('\n') },
  { id: 'book', name: '读书笔记', desc: '摘录 + 心得', body: () => [
    '# 读书笔记', '', '**书名：** ', '**作者：** ', '**开始：** {{date}}', '',
    '## 摘录', '> {{cursor}}', '', '## 心得', '',
  ].join('\n') },
  { id: 'week', name: '周计划', desc: '目标 / 重点 / 回顾', body: () => [
    '# 周计划', '', '**起始：** {{date}}（{{weekday}}）', '',
    '## 本周目标', '- {{cursor}}', '', '## 重点事项', '- [ ] ', '', '## 回顾', '',
  ].join('\n') },

  /* ---- 工作型模板：写方案、排查故障、发周报时直接起骨架 ---- */
  { id: 'design', name: '技术方案', desc: '背景 / 方案 / 风险', body: () => [
    '# {{title}}', '', '**日期：** {{date}}', '**状态：** 草稿', '', '---', '',
    '## 背景', '', '- {{cursor}}', '',
    '## 目标与不做什么', '', '- 目标：', '- 明确不做：', '',
    '## 方案', '', '### 整体设计', '', '### 关键参数 / 数据', '', '| 项 | 值 | 依据 |', '| --- | --- | --- |', '|  |  |  |', '',
    '## 风险与兜底', '', '- [ ] 风险一：', '',
    '## 进度', '', '- [ ] 第一步', '- [ ] 第二步', '',
  ].join('\n') },
  { id: 'debug', name: '调试记录', desc: '现象 / 假设 / 结论', body: () => [
    '# 问题：{{title}}', '', '**发现：** {{date}} {{time}}', '**影响：** ', '',
    '## 现象', '', '```text', '{{cursor}}', '```', '',
    '## 环境 / 版本', '', '- 版本：', '- 相关日志：', '',
    '## 复现步骤', '', '1. ', '2. ', '',
    '## 假设与验证', '', '| 假设 | 验证方式 | 结果 |', '| --- | --- | --- |', '|  |  |  |', '',
    '## 结论', '', '',
    '## 后续', '', '- [ ] ',
  ].join('\n') },
  { id: 'weekly', name: '周报', desc: '完成 / 下周 / 风险', body: () => [
    '# 周报 {{date}}', '', '## 本周完成', '', '- {{cursor}}', '',
    '## 进行中', '', '- [ ] ', '',
    '## 下周计划', '', '- [ ] ', '',
    '## 风险 / 需要支持', '', '- ',
  ].join('\n') },
];

async function createNoteFromTemplate(tpl) {
  await flushSave();
  const folder = state.selectedFolder;
  const name = folder ? `${folder}/${tpl.name}` : tpl.name;
  const built = applyTemplateVars(tpl.body(), templateVars(folder, tpl.name));
  try {
    const res = await api('/api/notes', jsonPost({ content: built.text, name }));
    state.selectedFolder = folder;
    expandTo(folder);
    await refreshNotes();
    await openNote(res.id, { focus: true });
    if (built.caret !== null) el.editor.setSelectionRange(built.caret, built.caret);
    closeDrawer();
    toast(`已按《${tpl.name}》模板新建`);
  } catch (err) {
    toast(`新建失败：${err.message}`, true);
  }
}

function insertTemplate(tpl) {
  if (!state.currentId) { toast('请先打开一篇笔记再插入模板', true); return; }
  const folder = noteParent(state.currentId);
  const built = applyTemplateVars(tpl.body(), templateVars(folder, noteBase(state.currentId)));
  insertSnippet(built.text);
  if (built.caret !== null) {
    // insertSnippet 会把光标放到整段末尾，这里按模板里的 {{cursor}} 位置挪回去
    const value = el.editor.value;
    const at = value.lastIndexOf(built.text);
    if (at >= 0) el.editor.setSelectionRange(at + built.caret, at + built.caret);
  }
  closeDrawer();
  toast(`已插入《${tpl.name}》模板`);
}


async function deleteNoteById(id) {
  if (!id) return;
	if (!window.confirm(`确定删除《${id}》吗？\n\n笔记会被移动到 notes\\.trash 目录，可以手动找回。`)) return;

  clearTimeout(state.saveTimer);
  try {
    await api(`/api/note?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const isCurrent = id === state.currentId;
    if (isCurrent) {
      localStorage.removeItem(LS.last);
      state.currentId = null;
      state.editSeq = 0;
      state.savedSeq = 0;
    }
    await refreshNotes();

    if (isCurrent) {
      if (state.notes.length) {
        await openNote(state.notes[0].id);
      } else {
        showWorkspace(false);
        el.search.value = '';
      }
    }
    toast('已删除');
  } catch (err) {
    toast(`删除失败：${err.message}`, true);
  }
}

async function deleteNote() {
  await deleteNoteById(state.currentId);
}

/** 复制本篇的 [[双链]] 到剪贴板，便于在别的笔记里互链 */
function copyNoteLink(id) {
  if (!id) return;
  const link = `[[${noteBase(id)}]]`;
  navigator.clipboard.writeText(link).then(
    () => toast(`已复制双链 ${link}`),
    () => toast('复制失败，请手动选择', true),
  );
}

/** 克隆一篇为副本：同目录、正文复制；重名由后端自动加序号 */
async function cloneNote(id) {
  if (!id) return;
  await flushSave();
  const folder = noteParent(id);
  const base = noteBase(id);
  let content;
  if (id === state.currentId) {
    content = el.editor.value;
  } else {
    try {
      const data = await api(`/api/note?id=${encodeURIComponent(id)}`);
      content = typeof data.content === 'string' ? data.content : '';
    } catch (err) {
      toast(`克隆失败：${err.message}`, true);
      return;
    }
  }
  const newName = folder ? `${folder}/${base} 副本` : `${base} 副本`;
  try {
    const res = await api('/api/notes', jsonPost({ content, name: newName }));
    await refreshNotes();
    await openNote(res.id, { focus: true });
    toast('已创建副本');
  } catch (err) {
    toast(`克隆失败：${err.message}`, true);
  }
}

async function renameNoteById(id) {
  if (!id) return;
  const parent = noteParent(id);
  const base = noteBase(id);
  const name = await askText({
    title: '重命名笔记',
    value: base,
    hint: `当前路径：${id}`,
    okText: '保存',
  });
  if (!name || name === base) return;
  const newId = parent ? `${parent}/${name}` : name;
  await flushSave();
  try {
    const res = await api('/api/note/rename', jsonPost({ id, name: newId }));
    if (state.currentId === id) {
      state.currentId = res.id;
      localStorage.setItem(LS.last, res.id);
      setNoteName(noteBase(res.id));
    }
    await refreshNotes();
    toast(`已重命名为 ${res.id}${linksTail(res)}`);
  } catch (err) {
    toast(`重命名失败：${err.message}`, true);
  }
}

async function renameNote() {
  if (!state.currentId) return;
  const parent = noteParent(state.currentId);
  const base = noteBase(state.currentId);
  const want = el.noteName.value.trim();
  if (!want || want === base) {
    setNoteName(base);
    return;
  }

  await flushSave();
  const oldId = state.currentId;
  const newId = parent ? `${parent}/${want}` : want;
  try {
    const res = await api('/api/note/rename', jsonPost({ id: oldId, name: newId }));
    state.currentId = res.id;
    localStorage.setItem(LS.last, res.id);
    await refreshNotes();
    setNoteName(noteBase(res.id));
    setStatus('已重命名');
    toast('已重命名为 ' + res.id + linksTail(res));
  } catch (err) {
    setNoteName(base);
    toast(`重命名失败：${err.message}`, true);
    el.noteName.select();
  }
}

/* ================================================================
 *  分类操作 + 通用输入浮层
 * ================================================================ */

let askResolve = null;

function askText({ title = '请输入', value = '', placeholder = '', hint = '', okText = '确定' } = {}) {
  return new Promise((resolve) => {
    askResolve = resolve;
    el.askTitle.textContent = title;
    el.askInput.value = value;
    el.askInput.placeholder = placeholder;
    el.askHint.textContent = hint;
    el.askOk.textContent = okText;
    el.askMask.hidden = false;
    el.askInput.focus();
    el.askInput.select();
  });
}

function closeAsk(value) {
  el.askMask.hidden = true;
  const fn = askResolve;
  askResolve = null;
  if (fn) fn(value);
}

el.askOk.addEventListener('click', () => {
  const v = el.askInput.value.trim();
  if (!v) {
    el.askHint.textContent = '名字不能为空';
    return;
  }
  closeAsk(v);
});
el.askCancel.addEventListener('click', () => closeAsk(null));
el.askMask.addEventListener('mousedown', (ev) => {
  if (ev.target === el.askMask) closeAsk(null);
});
el.askInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    el.askOk.click();
  } else if (ev.key === 'Escape') {
    ev.preventDefault();
    closeAsk(null);
  }
});

/** 新建分类：level 1 = 顶级知识库，2 = 当前分类下的子分类 */
async function newFolder(level) {
  const prefix = level === 1 ? '' : state.selectedFolder;
  const name = await askText({
    title: prefix ? `在「${prefix}」下新建分类` : (level === 1 ? '新建知识库' : '新建分类'),
    placeholder: level === 1 ? '例如：项目文档' : '例如：技术方案',
    hint: '可用 / 一次建多级，例如 硬件/相机',
    okText: '创建',
  });
  if (!name) return;
  try {
    const full = prefix ? `${prefix}/${name}` : name;
    const res = await api('/api/folder', jsonPost({ path: full }));
    state.selectedFolder = res.path;
    expandTo(res.path);
    await refreshNotes();
    toast(`已创建「${res.path}」`);
  } catch (err) {
    toast(`创建失败：${err.message}`, true);
  }
}

async function renameFolderPath(path) {
  const base = noteBase(path);
  const parent = noteParent(path);
  const name = await askText({
    title: '重命名分类',
    value: base,
    hint: `当前路径：${path}`,
    okText: '保存',
  });
  if (!name || name === base) return;
  const to = parent ? `${parent}/${name}` : name;
  try {
    const res = await api('/api/folder/rename', jsonPost({ path, name: to }));
    if (state.currentId && state.currentId.startsWith(`${path}/`)) {
      state.currentId = res.path + state.currentId.slice(path.length);
    }
    if (state.selectedFolder === path || state.selectedFolder.startsWith(`${path}/`)) {
      state.selectedFolder = res.path + state.selectedFolder.slice(path.length);
    }
    expandTo(res.path);
    await refreshNotes();
    if (state.currentId) setNoteName(noteBase(state.currentId));
    toast(`已重命名为「${res.path}」${linksTail(res)}`);
  } catch (err) {
    toast(`重命名失败：${err.message}`, true);
  }
}

async function deleteFolderPath(path) {
  if (!window.confirm(`确定删除分类「${path}」吗？\n\n里面的笔记会被移到 notes\\.trash 回收站，可以手动找回。`)) return;
  try {
    const res = await api(`/api/folder?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
    if (state.currentId && (state.currentId === '' || state.currentId.startsWith(`${path}/`))) {
      localStorage.removeItem(LS.last);
      state.currentId = null;
      state.editSeq = 0;
      state.savedSeq = 0;
      showWorkspace(false);
    }
    if (state.selectedFolder === path || state.selectedFolder.startsWith(`${path}/`)) {
      state.selectedFolder = noteParent(path);
    }
    await refreshNotes();
    toast(`已删除分类，${res.moved} 篇笔记移入回收站`);
  } catch (err) {
    toast(`删除失败：${err.message}`, true);
  }
}

let folderMenuPath = '';

function openFolderMenu(path, x, y) {
  folderMenuPath = path;
  el.folderMenu.hidden = false;
  const w = 168;
  const h = 178;
  el.folderMenu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 8))}px`;
  el.folderMenu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - h - 8))}px`;
}

function closeFolderMenu() {
  el.folderMenu.hidden = true;
}

el.folderMenu.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-folder]');
  if (!btn) return;
  ev.stopPropagation();
  const act = btn.dataset.folder;
  const path = folderMenuPath;
  closeFolderMenu();
  if (act === 'rename') await renameFolderPath(path);
  else if (act === 'new-note') await createNote({ folder: path });
  else if (act === 'reveal') await revealInExplorer(path);
  else if (act === 'copy-path') await copyNotePath(path || '.');
  else if (act === 'delete') await deleteFolderPath(path);
});

let noteMenuId = '';

function openNoteMenu(id, x, y) {
  noteMenuId = id;
  el.noteMenu.hidden = false;
  const w = 168;
  const h = 216;
  el.noteMenu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - w - 8))}px`;
  el.noteMenu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - h - 8))}px`;
}

function closeNoteMenu() {
  el.noteMenu.hidden = true;
}

el.noteMenu.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-note]');
  if (!btn) return;
  ev.stopPropagation();
  const act = btn.dataset.note;
  const id = noteMenuId;
  closeNoteMenu();
  if (act === 'rename') await renameNoteById(id);
  else if (act === 'copy-link') copyNoteLink(id);
  else if (act === 'clone') await cloneNote(id);
  else if (act === 'reveal') await revealInExplorer(id);
  else if (act === 'copy-path') await copyNotePath(id);
  else if (act === 'delete') await deleteNoteById(id);
});

/* ---------- 在系统文件管理器里定位 / 复制路径 ---------- */

/** 把笔记 id（相对 notes 的路径，形如 "智慧转播/场地标定/x.md"）在资源管理器里选中 */
async function revealInExplorer(relPath) {
  if (!relPath) return;
  try {
    await api('/api/reveal', { method: 'POST', body: JSON.stringify({ path: relPath }) });
  } catch (err) {
    toast(`打开失败：${err.message}`, true);
  }
}

/** 复制绝对路径（前端拼不出盘符，交给服务端回报真实路径） */
async function copyNotePath(relPath) {
  if (!relPath) return;
  try {
    const out = await api('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, dryRun: true }),
    });
    const full = out.path || relPath;
    await navigator.clipboard.writeText(full);
    toast(`已复制路径 ${full}`);
  } catch (err) {
    toast(`复制失败：${err.message}`, true);
  }
}

/* ---------- 左上角 ＋ 菜单 ---------- */

function closeNewMenu() {
  el.newMenu.hidden = true;
}

if (el.btnFoldAll) el.btnFoldAll.addEventListener('click', toggleFoldAll);

el.btnNew.addEventListener('click', (ev) => {
  ev.stopPropagation();
  el.newMenu.hidden = !el.newMenu.hidden;
});

el.newMenu.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-new]');
  if (!btn) return;
  ev.stopPropagation();
  closeNewMenu();
  const kind = btn.dataset.new;
  if (kind === 'note') await createNote();
  else if (kind === 'tpl') openDrawer('templates');
  else if (kind === 'kb') await newFolder(1);
  else await newFolder(2);
});

document.addEventListener('click', () => {
  if (!el.newMenu.hidden) closeNewMenu();
  if (!el.folderMenu.hidden) closeFolderMenu();
  if (!el.noteMenu.hidden) closeNoteMenu();
});

window.addEventListener('resize', () => { closeFolderMenu(); closeNoteMenu(); closeInsertMenu(); });

/* ================================================================
 *  保存（版本号 scheme：editSeq / savedSeq）
 * ================================================================ */

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => { saveNow(); }, 700);
}

async function saveNow() {
  clearTimeout(state.saveTimer);
  if (!state.currentId) return;
  if (state.savingPromise) {
    try { await state.savingPromise; } catch { /* 上一轮失败，继续走本轮 */ }
  }
  if (state.editSeq === state.savedSeq) return;

  const id = state.currentId;
  const seq = state.editSeq;
  const content = el.editor.value;

  /* 写盘前先确认磁盘没被别人改过，避免默默覆盖 */
  if (!(await guardAgainstExternalChange(id))) {
    setStatus('磁盘版本已变化，等你处理', 'error');
    return;
  }

  setStatus('保存中…', 'dirty');

  state.savingPromise = (async () => {
    const saved = await api(`/api/note?id=${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    state.savedSeq = Math.max(state.savedSeq, seq);
    state.lastSaveAt = Date.now();
    bumpTodayFromSave(id, content);
    if (saved && typeof saved.mtime === 'number' && state.currentId === id) {
      state.fileStat = { mtime: saved.mtime };
    }

    if (state.currentId === id) {
      el.savedAt.textContent = fmtNow();
      if (state.editSeq === seq) setStatus('已保存', 'ok');
      else setStatus('编辑中…', 'dirty');
    }

    const item = state.notes.find((n) => n.id === id);
    if (item) {
      item.mtime = Date.now();
      item.size = content.length;
      item.preview = content.replace(/\s+/g, ' ').trim().slice(0, 90);
      if (Array.isArray(saved.tags)) item.tags = saved.tags;
      renderList();
    }
    refreshTags();
  })();

  try {
    await state.savingPromise;
  } catch (err) {
    setStatus('保存失败', 'error');
    toast(`保存失败：${err.message}`, true);
  } finally {
    state.savingPromise = null;
  }
}

async function flushSave() {
  clearTimeout(state.saveTimer);
  if (state.currentId && state.editSeq !== state.savedSeq) {
    await saveNow();
  }
  if (state.savingPromise) {
    try { await state.savingPromise; } catch { /* 忽略 */ }
  }
}

/* ================================================================
 *  外部改动检测：文件被 VSCode / Typora / 别处改过
 * ================================================================ */

let conflictProbeBusy = false;

/** 保存前、以及每 2.5 秒各查一次磁盘 mtime；发现不一致就弹选择框 */
async function guardAgainstExternalChange(id) {
  if (!state.fileStat) return true;
  if (Date.now() - state.conflictCheckedAt < 3000) return true;
  state.conflictCheckedAt = Date.now();
  try {
    const st = await api(`/api/note/stat?id=${encodeURIComponent(id)}`);
    if (!st || typeof st.mtime !== 'number') return true;
    if (Math.abs(st.mtime - state.fileStat.mtime) > 1) {
      showConflict(id, st.mtime);
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

async function checkExternalChange() {
  if (conflictProbeBusy || state.conflictOpen) return;
  const id = state.currentId;
  if (!id || !state.fileStat) return;
  if (state.savingPromise) return;
  if (Date.now() - state.lastSaveAt < 800) return;
  conflictProbeBusy = true;
  try {
    const st = await api(`/api/note/stat?id=${encodeURIComponent(id)}`);
    if (!st || typeof st.mtime !== 'number') return;
    if (state.currentId !== id) return;
    if (Math.abs(st.mtime - state.fileStat.mtime) > 1) showConflict(id, st.mtime);
  } catch {
    /* 读不到（可能已被删），刷新列表时自然消失 */
  } finally {
    conflictProbeBusy = false;
  }
}

function showConflict(id, diskMtime) {
  if (state.conflictOpen) return;
  state.conflictOpen = true;
  state.conflictId = id;
  state.conflictDiskMtime = diskMtime;
  const dirty = state.editSeq !== state.savedSeq;
  el.conflictText.innerHTML = `《<b>${escapeHtml(noteBase(id))}</b>》磁盘上的版本改于 <code>${fmtTime(diskMtime)}</code>，`
    + (dirty
      ? '而你在软件里还有没保存的改动。<br>「保留我这份」会先把磁盘上的版本另存为一篇 conflict 笔记，再写入你的内容。'
      : '软件里显示的是打开时读到的版本。<br>选「重新加载」以磁盘为准。');
  el.conflict.hidden = false;
}

function closeConflict() {
  el.conflict.hidden = true;
  state.conflictOpen = false;
  state.conflictId = null;
}

/** 重新加载：以磁盘版本为准，放弃编辑器里的内容 */
async function reloadCurrentFromDisk() {
  const id = state.currentId;
  if (!id) return;
  try {
    const data = await api(`/api/note?id=${encodeURIComponent(id)}`);
    clearTimeout(state.saveTimer);
    state.editSeq = 0;
    state.savedSeq = 0;
    el.editor.value = data.content;
    resetCharsBaseline(id, data.content);
    state.fileStat = { mtime: data.mtime };
    el.savedAt.textContent = fmtTime(data.mtime);
    renderPreview(true);   // 整篇换内容，走全量
    updateWordCount();
    setStatus('已加载磁盘版本', 'ok');
    toast('已重新加载磁盘上的版本');
  } catch (err) {
    toast(`重新加载失败：${err.message}`, true);
  }
}

/** 保留我这份：先备份磁盘版本，再把编辑器内容写回原文件 */
async function keepMineOverDisk() {
  const id = state.currentId;
  if (!id) return;
  try {
    const backup = await api('/api/note/backup', jsonPost({ id }));
    const saved = await api(`/api/note?id=${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: el.editor.value }),
    });
    state.savedSeq = state.editSeq;
    state.lastSaveAt = Date.now();
    if (saved && typeof saved.mtime === 'number') state.fileStat = { mtime: saved.mtime };
    el.savedAt.textContent = fmtNow();
    setStatus('已保存', 'ok');
    await refreshNotes();
    toast(`已保留你的版本，磁盘上的版本备份为《${backup.id}》`);
  } catch (err) {
    toast(`处理失败：${err.message}`, true);
  }
}

el.conflictIgnore.addEventListener('click', () => {
  const id = state.conflictId;
  const diskMtime = state.conflictDiskMtime;
  closeConflict();
  if (id && state.currentId === id && typeof diskMtime === 'number') {
    state.fileStat = { mtime: diskMtime };
    toast('已忽略这次的改动；下次自动保存会覆盖磁盘版本', true);
  }
});

el.conflictReload.addEventListener('click', () => {
  closeConflict();
  reloadCurrentFromDisk();
});

el.conflictKeep.addEventListener('click', () => {
  closeConflict();
  keepMineOverDisk();
});

/* 外部改动靠服务端推送（fs.watch → SSE），页面不再每 2.5 秒查一次 mtime */
let evtSource = null;
let listRefreshTimer = null;

function scheduleListRefresh() {
  if (listRefreshTimer) return;
  listRefreshTimer = setTimeout(async () => {
    listRefreshTimer = null;
    if (state.drag) { scheduleListRefresh(); return; }   // 拖拽排序中别动列表
    await refreshNotes();
  }, 1500);
}

function connectEvents() {
  if (!window.EventSource) {
    // 极老浏览器兜底：退回定时查询
    setInterval(() => { checkExternalChange(); }, 3000);
    return;
  }
  const es = new EventSource('/api/events');
  evtSource = es;
  // 连上（含断线自动重连）先补查一次，防止断线期间漏掉的改动
  es.onopen = () => { checkExternalChange(); };
  es.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (!msg || msg.type !== 'fs') return;
    const ids = Array.isArray(msg.ids) ? msg.ids : [];
    // 自己刚保存完的那一波事件忽略掉，免得误弹冲突框
    if (state.currentId && ids.includes(state.currentId) && Date.now() - state.lastSaveAt > 1200) {
      checkExternalChange();
    }
    if (msg.structural) scheduleListRefresh();   // 外部新建 / 删除 / 改名，侧栏跟着变
  };
}
connectEvents();
// 兜底：SSE 万一被环境掐断，60 秒兜一次（原来是 2.5 秒，请求量降到 1/24）
setInterval(() => { checkExternalChange(); }, 60000);
window.addEventListener('focus', () => { setTimeout(checkExternalChange, 250); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) setTimeout(checkExternalChange, 250);
});
