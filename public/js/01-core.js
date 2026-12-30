/* NoteBook 前端｜常量 / DOM 引用 / 状态 / 通用工具
 * 原 app.js 第 1–281 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  NoteBook 前端
 *  —— 源码编辑 + 实时预览，Markdown 扩展语法见 README
 * ================================================================ */

const LS = {
  theme: 'notebook.theme',
  mode: 'notebook.mode',
  last: 'notebook.lastId',
  collapsed: 'notebook.collapsed',
  sidebarWidth: 'notebook.sidebarWidth',
  splitRatio: 'notebook.splitRatio',
  stars: 'notebook.stars',
  lastBackup: 'notebook.lastBackup',
  recentEmoji: 'notebook.recentEmoji',
  bodyFont: 'notebook.bodyFont',
  uiScale: 'notebook.uiScale',
};

/* 一次性迁移：旧版本 localStorage 键 localnote.* → notebook.*，保留主题 / 布局 / 上次打开笔记等偏好 */
(function migrateLegacyLs() {
  const legacy = {
    theme: 'localnote.theme',
    mode: 'localnote.mode',
    last: 'localnote.lastId',
    collapsed: 'localnote.collapsed',
    sidebarWidth: 'localnote.sidebarWidth',
    splitRatio: 'localnote.splitRatio',
  };
  for (const key of Object.keys(LS)) {
    try {
      if (localStorage.getItem(LS[key]) == null) {
        const old = localStorage.getItem(legacy[key]);
        if (old != null) localStorage.setItem(LS[key], old);
      }
      localStorage.removeItem(legacy[key]);
    } catch { /* 隐私模式忽略 */ }
  }
})();

const el = {
  list: document.getElementById('note-list'),
  listEmpty: document.getElementById('list-empty'),
  noteCount: document.getElementById('note-count'),
  search: document.getElementById('search'),
  tagPanel: document.getElementById('tag-panel'),
  tagList: document.getElementById('tag-list'),
  btnNew: document.getElementById('btn-new'),
  btnNewEmpty: document.getElementById('btn-new-empty'),
  btnTheme: document.getElementById('btn-theme'),
  btnDelete: document.getElementById('btn-delete'),
  btnStarNote: document.getElementById('btn-star-note'),
  btnClean: document.getElementById('btn-clean'),
  btnFoldAll: document.getElementById('btn-fold-all'),
  welcome: document.getElementById('welcome'),
  workspace: document.getElementById('workspace'),
  noteName: document.getElementById('note-name'),
  noteCrumb: document.getElementById('note-crumb'),
  saveFlag: document.getElementById('save-flag'),
  btnCompact: document.getElementById('btn-compact'),
  editorArea: document.getElementById('editor-area'),
  editor: document.getElementById('editor'),
  preview: document.getElementById('preview'),
  previewPane: document.querySelector('.pane-preview'),
  modeSwitch: document.getElementById('mode-switch'),
  insertGroup: document.querySelector('.insert-group'),
  fileInput: document.getElementById('file-input'),
  missPicker: document.getElementById('miss-picker'),
  btnOutline: document.getElementById('btn-outline'),
  btnBacklink: document.getElementById('btn-backlink'),
  btnTrash: document.getElementById('btn-trash'),
  btnAssets: document.getElementById('btn-assets'),
  btnExport: document.getElementById('btn-export'),
  exportMenu: document.getElementById('export-menu'),
  drawer: document.getElementById('drawer'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerBody: document.getElementById('drawer-body'),
  drawerClose: document.getElementById('drawer-close'),
  statusText: document.getElementById('status-text'),
  wordCount: document.getElementById('word-count'),
  readTime: document.getElementById('read-time'),
  todayGoal: document.getElementById('today-goal'),
  todayGoalBar: document.getElementById('today-goal-bar'),
  todayGoalText: document.getElementById('today-goal-text'),
  savedAt: document.getElementById('saved-at'),
  toast: document.getElementById('toast'),
  btnActivity: document.getElementById('btn-activity'),
  btnHistory: document.getElementById('btn-history'),
  btnTodo: document.getElementById('btn-todo'),
  btnJot: document.getElementById('btn-jot'),
  btnRecent: document.getElementById('btn-recent'),
  btnStars: document.getElementById('btn-stars'),
  btnTags: document.getElementById('btn-tags'),
  btnStats: document.getElementById('btn-stats'),
  btnTemplates: document.getElementById('btn-templates'),
  btnRelated: document.getElementById('btn-related'),
  btnGraph: document.getElementById('btn-graph'),
  btnEmoji: document.getElementById('btn-emoji'),
  searchPanel: document.getElementById('search-panel'),
  replace: document.getElementById('replace'),
  replaceFind: document.getElementById('replace-find'),
  replaceWith: document.getElementById('replace-with'),
  replaceCount: document.getElementById('replace-count'),
  replaceOne: document.getElementById('replace-one'),
  replaceAll: document.getElementById('replace-all'),
  replaceCancel: document.getElementById('replace-cancel'),
  shortcuts: document.getElementById('shortcuts'),
  shortcutsList: document.getElementById('shortcuts-list'),
  shortcutsClose: document.getElementById('shortcuts-close'),
  lightbox: document.getElementById('lightbox'),
  lightboxImg: document.getElementById('lightbox-img'),
  palette: document.getElementById('palette'),
  paletteInput: document.getElementById('palette-input'),
  paletteList: document.getElementById('palette-list'),
  conflict: document.getElementById('conflict'),
  conflictText: document.getElementById('conflict-text'),
  conflictKeep: document.getElementById('conflict-keep'),
  conflictReload: document.getElementById('conflict-reload'),
  conflictIgnore: document.getElementById('conflict-ignore'),

  // 侧栏树
  newMenu: document.getElementById('new-menu'),
  folderMenu: document.getElementById('folder-menu'),
  noteMenu: document.getElementById('note-menu'),
  askMask: document.getElementById('ask'),
  askTitle: document.getElementById('ask-title'),
  askInput: document.getElementById('ask-input'),
  askHint: document.getElementById('ask-hint'),
  askOk: document.getElementById('ask-ok'),
  askCancel: document.getElementById('ask-cancel'),

  // 可拖动分隔条
  sidebar: document.querySelector('.sidebar'),
  sidebarDrag: document.getElementById('sidebar-drag'),
  splitDrag: document.getElementById('split-drag'),
};

/* 搜索状态：放顶部用 var，保证 renderPreview 早调用时也不会踩 TDZ */
var searchQuery = '';
var searchMarks = [];
var searchHitIndex = 0;

/* ---------- 侧栏树状态 ---------- */

function loadCollapsed() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS.collapsed) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function persistCollapsed() {
  try {
    localStorage.setItem(LS.collapsed, JSON.stringify([...state.collapsed]));
  } catch { /* 隐私模式忽略 */ }
}

function loadStars() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS.stars) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function persistStars() {
  try {
    localStorage.setItem(LS.stars, JSON.stringify([...state.stars]));
  } catch { /* 隐私模式忽略 */ }
}

function isStarred(id) {
  return !!id && state.stars.has(id);
}

function toggleStar(id) {
  if (!id) return;
  if (state.stars.has(id)) state.stars.delete(id);
  else state.stars.add(id);
  persistStars();
  // 一处改完，所有显示同一篇的地方（左侧列表 / 抽屉 / 收藏抽屉）一起同步，
  // 以前是各处理各的，抽屉里取消收藏后左侧那行还是「已收藏」的样子
  if (typeof syncStarUI === 'function') syncStarUI(id);
}

const state = {
  notes: [],
  folders: [],
  order: { notes: {}, folders: {} },
  tree: null,
  tags: [],
  activeTag: '',
  /* 标签行是否展开（收起态只占两行，多的收进「＋N」） */
  tagsExpanded: false,
  selectedFolder: '',
  collapsed: new Set(loadCollapsed()),
  stars: new Set(loadStars()),
  drag: null,
  /* 侧栏多选：Ctrl/⌘ 点切换、Shift 点选范围 */
  sel: new Set(),
  selAnchor: null,
  currentId: null,
  mode: 'split',
  editSeq: 0,
  savedSeq: 0,
  previewTimer: null,
  saveTimer: null,
  savingPromise: null,
  calZoomLine: null,
  /* 磁盘基准：当前笔记上次「已知」的 mtime，用来发现外部程序的改动 */
  fileStat: null,
  lastSaveAt: 0,
  conflictOpen: false,
  conflictId: null,
  conflictCheckedAt: 0,
  conflictDiskMtime: null,
  activity: null,
  /* assets 图片的真实像素尺寸（name → [w, h]），渲染时给 <img> 补 width/height 用 */
  assetMeta: {},
};

/* ================================================================
 *  通用工具
 * ================================================================ */

async function api(pathname, options = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(pathname, { ...options, signal: ctrl.signal });
    const text = await resp.text();
    let data = null;
    try { text && (data = JSON.parse(text)); } catch { /* 非 JSON */ }
    if (!resp.ok) throw new Error((data && data.error) || `请求失败 ${resp.status}`);
    return data;
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('请求超时，请重试');
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const jsonPost = (payload) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});

const pad = (n) => String(n).padStart(2, '0');

/** 本地日期串 YYYY-MM-DD（避免 toISOString 的时区偏移） */
function dateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fmtTime(ms) {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

function fmtNow() {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 顶栏「未保存」小标：每次状态文案变化时顺手刷新，不额外引入事件 */
function renderSaveFlag() {
  const flag = el.saveFlag;
  if (!flag) return;
  const dirty = !!state.currentId && state.editSeq !== state.savedSeq;
  flag.hidden = !dirty;
}

/** 文件名输入框按内容自适应宽度：让「.md」紧贴名字，而不是被 flex 推到顶栏最右端 */
const nameMeasure = document.createElement('canvas');
function fitNoteTitle() {
  const ed = el.noteName;
  if (!ed || !ed.parentElement) return;
  const cs = getComputedStyle(ed);
  if (!cs.fontSize) return;
  const ctx = nameMeasure.getContext('2d');
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const text = ed.value || '未命名笔记';
  const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 2;
  const crumbW = el.noteCrumb && !el.noteCrumb.hidden
    ? el.noteCrumb.getBoundingClientRect().width + 6 : 0;
  const avail = Math.max(72, ed.parentElement.clientWidth - crumbW - 46);
  const want = Math.min(Math.max(ctx.measureText(text).width + pad, 54), avail);
  ed.style.width = `${Math.round(want)}px`;
}

function setNoteName(text) {
  el.noteName.value = text;
  fitNoteTitle();
  syncNoteStar();
}

/** 顶栏右上角的收藏星：跟着当前笔记走（列表 / 抽屉取消收藏时也一起改） */
function syncNoteStar() {
  const b = el.btnStarNote;
  if (!b) return;
  const has = !!state.currentId;
  b.hidden = !has;
  if (!has) return;
  const on = isStarred(state.currentId);
  b.classList.toggle('on', on);
  b.title = on ? '取消收藏' : '收藏这篇';
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function setStatus(text, kind = '') {
  el.statusText.textContent = text;
  el.statusText.className = 'status-text' + (kind ? ` ${kind}` : '');
  renderSaveFlag();
}

let toastTimer = null;
function toast(text, isError = false) {
  el.toast.textContent = text;
  el.toast.className = 'toast show' + (isError ? ' error' : '');
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.className = 'toast';
    setTimeout(() => { el.toast.hidden = true; }, 200);
  }, 2200);
}

/** 改名 / 移动接口会回带 links：正文里同步改了几处双链，拼成提示后缀 */
function linksTail(res) {
  const n = Number(res && res.links) || 0;
  return n > 0 ? `，同步 ${n} 处双链` : '';
}

/* ================================================================
 *  全局错误兜底
 *  以前没有任何监听：KaTeX / Mermaid / PDF.js / 某个面板里抛一次未捕获异常，
 *  预览就静默停在那不再重绘，界面上一点提示都没有，只能开控制台才发现。
 *  这里把 error / unhandledrejection 都收进 __nbErrors 数组（供控制台和
 *  tests/ui.test.js 断言），并且节流地弹一次 toast。
 * ================================================================ */

const NB_ERRORS = [];
let nbErrorToastAt = 0;

function nbRecordError(kind, payload, extra) {
  try {
    const msg = (payload && payload.message) ? String(payload.message)
      : String(payload === undefined ? '未定义' : payload);
    const entry = {
      kind,
      message: msg.slice(0, 300),
      stack: payload && payload.stack ? String(payload.stack).slice(0, 800) : '',
      at: Date.now(),
    };
    if (extra) entry.where = extra;
    NB_ERRORS.push(entry);
    if (NB_ERRORS.length > 50) NB_ERRORS.shift();
    // 资源加载失败（图片 / iframe 挂掉）只记账、不打扰：预览里补图很常见
    if (kind === 'resource') return;
    console.error(`[NoteBook:${kind}]`, payload);
    if (typeof toast === 'function' && Date.now() - nbErrorToastAt > 3000) {
      nbErrorToastAt = Date.now();
      toast(`${kind === 'reject' ? '有异步任务失败' : '界面出了个错'}：${msg.slice(0, 50)}`, true);
    }
  } catch {
    /* 兜底本身绝不能再抛 */
  }
}

window.__nbErrors = NB_ERRORS;
window.addEventListener('error', (event) => {
  // 元素加载失败也走 error 事件，此时 event.error 为空、event.target 是那个标签
  const tag = event.target;
  if (tag && tag !== window && tag.tagName) {
    nbRecordError('resource', `资源加载失败：${tag.tagName.toLowerCase()}${tag.src ? ` ${String(tag.src).slice(-60)}` : ''}`);
    return;
  }
  nbRecordError('error', event.error || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  nbRecordError('reject', event.reason);
});
