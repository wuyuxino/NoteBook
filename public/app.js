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
  btnClean: document.getElementById('btn-clean'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  btnCollapseAll: document.getElementById('btn-collapse-all'),
  btnExpandAll: document.getElementById('btn-expand-all'),
  welcome: document.getElementById('welcome'),
  workspace: document.getElementById('workspace'),
  noteName: document.getElementById('note-name'),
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
}

const state = {
  notes: [],
  folders: [],
  order: { notes: {}, folders: {} },
  tree: null,
  tags: [],
  activeTag: '',
  selectedFolder: '',
  collapsed: new Set(loadCollapsed()),
  stars: new Set(loadStars()),
  drag: null,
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

function setStatus(text, kind = '') {
  el.statusText.textContent = text;
  el.statusText.className = 'status-text' + (kind ? ` ${kind}` : '');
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

/* ================================================================
 *  Markdown 渲染
 * ================================================================ */

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

const CALLOUT_META = {
  info: { icon: 'ℹ️', label: '信息' },
  tip: { icon: '💡', label: '提示' },
  success: { icon: '✅', label: '成功' },
  warning: { icon: '⚠️', label: '注意' },
  danger: { icon: '⛔', label: '警告' },
};

/** 去掉标题开头自带的 emoji，图标统一由渲染器提供 */
function stripLeadingEmoji(text) {
  return String(text).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').trim();
}

function resolveAsset(src) {
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  if (src.startsWith('./assets/')) return '/' + src.slice(2);
  if (src.startsWith('assets/')) return '/' + src;
  return src;
}

/** 当前笔记列表，供 [[双链]] 判断目标是否存在 */
let knownNotes = new Set();

/* ---------- 附件是否还在：渲染前就知道，别等裂图才发现 ---------- */
// 全库附件名清单（来自 /api/assets/orphans?all=1）。为 null 表示还没取到，
// 这时退回"加载失败再兜"的被动判断，界面上不会有区别，只是会多发几次 404。
let assetInventory = null;

async function loadAssetInventory() {
  try {
    const data = await api('/api/assets/orphans?all=1');
    assetInventory = new Set(((data && data.items) || []).map((i) => i.name));
  } catch {
    assetInventory = null;   // 取不到就保持旧值，不要清空成"全都存在"
  }
}

/** assets/x.png → x.png（去掉 ./ 前缀、查询串，并还原渲染时转义过的 &amp; 等） */
function assetRefName(src) {
  const s = String(src || '').trim()
    .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  if (!/^(?:\.\/)?assets\//i.test(s)) return null;
  const tail = s.replace(/^(?:\.\/)?assets\//i, '').split(/[?#]/)[0];
  return tail || null;
}

function assetIsMissing(src) {
  if (!assetInventory) return false;
  const name = assetRefName(src);
  return !!name && !assetInventory.has(name);
}

const ASSET_KIND_LABEL = { image: '图片', video: '视频', audio: '音频', pdf: 'PDF', file: '附件' };

function missingFileHtml(kind, name, src) {
  const label = ASSET_KIND_LABEL[kind] || '附件';
  const shown = String(name || '').trim() || assetRefName(src) || label;
  return `<div class="missing-file" title="${escapeHtml(src)}">`
    + `<span class="missing-icon">⚠</span>`
    + `<span class="missing-main"><span class="missing-name">${escapeHtml(shown)}</span>`
    + `<span class="missing-path">${escapeHtml(String(src))}</span></span>`
    + `<span class="missing-tag">${label}已缺失</span>`
    + `<button type="button" class="missing-pick" data-src="${escapeHtml(String(src))}">重新指定文件</button>`
    + `</div>`;
}

/** 渲染完扫一遍：清单没取到（或刚上传还没刷新）时，靠 error 事件把破图换掉 */
function markMissingMedia() {
  for (const node of el.preview.querySelectorAll('img, video, audio')) {
    const src = node.getAttribute('src') || '';
    if (!assetRefName(src)) continue;
    const kind = node.tagName === 'IMG' ? 'image' : node.tagName === 'VIDEO' ? 'video' : 'audio';
    const name = node.getAttribute('alt') || assetRefName(src);
    const swap = () => {
      const tpl = document.createElement('template');
      tpl.innerHTML = missingFileHtml(kind, name, src);
      const card = tpl.content.firstElementChild;
      if (card) node.replaceWith(card);
    };
    node.addEventListener('error', swap, { once: true });
    // 有些图在监听挂上之前就已经失败（同步 404），补一次判断
    if (node.tagName === 'IMG' && node.complete && node.naturalWidth === 0) swap();
  }
}

/* ---------- 缺失附件：就地重新指定文件 ---------- */
// 点了哪张占位卡的"重新指定文件"：选完文件后拿这个旧引用去正文里定位替换
let missPendingSrc = null;

// 一次抓出正文里所有以 assets/ 开头的引用（图片 / !file / !video / !audio / !pdf），
// 逐个按"规范化后的文件名"比对，避免为不同写法拼多种转义正则
const ASSET_REF_ANY_RE = /!?(file|video|audio|pdf)?\[([^\]\n]*)\]\(((?:\.\/)?assets\/[^)\s]+)\)/g;

function replaceMissingRef(text, oldSrc, newSrc, newKind, newAlt) {
  const oldName = assetRefName(oldSrc);
  if (!oldName) return { text, count: 0 };
  let count = 0;
  const next = String(text).replace(ASSET_REF_ANY_RE, (whole, kind, alt, src) => {
    if (assetRefName(src) !== oldName) return whole;
    count += 1;
    const label = (alt && alt.trim()) ? alt : newAlt;
    if (kind === newKind) return `!${kind}[${label}](${newSrc})`;
    if (!kind && newKind === 'image') return `![${label}](${newSrc})`;
    return assetMarkdown(newKind, label, newSrc);   // 换了类型：整条改写成对应的标记
  });
  return { text: next, count };
}

/* ---------- 数学公式（本地 KaTeX） ---------- */
function mathHtml(tex, display) {
  const katex = window.katex;
  if (!katex || typeof katex.renderToString !== 'function') {
    return `<code class="math-src">${escapeHtml(tex)}</code>`;
  }
  try {
    return katex.renderToString(String(tex), {
      throwOnError: false,
      displayMode: !!display,
      output: 'html',
      strict: 'ignore',
    });
  } catch {
    return `<code class="math-src">${escapeHtml(tex)}</code>`;
  }
}

/* ---------- 附件 / 媒体（只放行 assets 与 http(s)） ---------- */
function safeMediaSrc(src) {
  const s = String(src || '');
  if (/^https?:/i.test(s)) return escapeHtml(s);
  if (/^(?:\.\/)?assets\//i.test(s)) return escapeHtml(resolveAsset(s));
  return null;
}

function mediaCardHtml(kind, name, src) {
  const href = safeMediaSrc(src);
  const label = (name || '').trim() || String(src || '').split('/').pop() || kind;
  if (!href) return `<span class="media-bad">⚠ 只支持 assets/ 或 http(s) 地址：${escapeHtml(src)}</span>`;
  // 附件在磁盘上已经没了（被改名 / 删除 / 从老版本恢复）：给张卡片说明，不要留个点了才 404 的死链接
  if (assetIsMissing(src)) return missingFileHtml(kind, label, src);
  if (kind === 'video') {
    return `<video class="media-video" controls preload="metadata" src="${href}"></video>`;
  }
  if (kind === 'audio') {
    return `<audio class="media-audio" controls preload="metadata" src="${href}"></audio>`;
  }
  if (kind === 'pdf') {
    // 不再用 iframe 内嵌：浏览器内置 PDF 阅读器在 iframe 里会反复重新加载，
    // 实测整页被拖着每秒重载两次（渲染进程失联），改成卡片 + 主动打开
    return `<div class="pdf-card"><div class="pdf-head"><span class="pdf-icon">📕</span>`
      + `<span class="pdf-main"><span class="pdf-name">${escapeHtml(label)}</span>`
      + `<span class="pdf-path">${escapeHtml(String(src))}</span></span>`
      + `<span class="pdf-tag">PDF</span></div>`
      + `<div class="pdf-acts"><a class="pdf-btn" href="${href}" target="_blank" rel="noopener">新窗口打开</a>`
      + `<a class="pdf-btn" href="${href}" download="${escapeHtml(label)}">下载</a></div></div>`;
  }
  return `<a class="file-card" href="${href}" target="_blank" rel="noopener" download="${escapeHtml(label)}">`
    + `<span class="file-icon">📄</span>`
    + `<span class="file-main"><span class="file-name">${escapeHtml(label)}</span>`
    + `<span class="file-path">${escapeHtml(String(src))}</span></span>`
    + `<span class="file-dl">下载</span></a>`;
}

const BADGE_COLORS = ['purple', 'blue', 'green', 'orange', 'red', 'gray'];

function inlineMd(raw, lineNo) {
  const slots = [];
  const stash = (html) => { slots.push(html); return `\u0001${slots.length - 1}\u0001`; };
  const hasLine = Number.isInteger(lineNo) && lineNo >= 0;
  let badgeIdx = 0;
  let progIdx = 0;
  let s = String(raw == null ? '' : raw);

  // 行内代码（原文保护）
  s = s.replace(/`([^`\n]+)`/g, (_, c) => stash(`<code>${escapeHtml(c)}</code>`));

  // 行内公式 $...$（首尾带空格的不认，避免把 $100 当成公式）
  s = s.replace(/\$([^$\n]+)\$/g, (whole, tex) => {
    if (!tex.trim() || /^\s/.test(tex) || /\s$/.test(tex) || /^\d+$/.test(tex.trim())) return whole;
    return stash(mathHtml(tex, false));
  });

  // 状态徽章 [!通过] / [!通过:green]
  s = s.replace(/\[!([^\]\n:]+?)(?::([A-Za-z]+))?\]/g, (_, text, color) => {
    const c = BADGE_COLORS.indexOf(String(color || '').toLowerCase()) >= 0 ? String(color).toLowerCase() : 'purple';
    const attrs = hasLine ? ` data-edit="badge" data-edit-line="${lineNo}" data-edit-idx="${badgeIdx}"` : '';
    badgeIdx += 1;
    return stash(`<span class="badge b-${c}"${attrs}>${escapeHtml(text.trim())}</span>`);
  });

  // 进度条 {{60%}} / {{60%|说明}}
  s = s.replace(/\{\{(\d{1,3})%(?:\|([^}]*))?\}\}/g, (_, pct, label) => {
    const v = Math.max(0, Math.min(100, Number(pct)));
    const attrs = hasLine ? ` data-edit="prog" data-edit-line="${lineNo}" data-edit-idx="${progIdx}"` : '';
    progIdx += 1;
    return stash(`<span class="prog-row"${attrs}><span class="prog"><i style="width:${v}%"></i></span>`
      + `<span class="prog-label">${escapeHtml(label ? label.trim() : `${v}%`)}</span></span>`);
  });

  // 脚注引用 [^1]
  s = s.replace(/\[\^([^\]\s]+)\]/g, (_, key) => stash(
    `<sup class="fn-ref"><a href="#fn-${escapeHtml(key)}">${escapeHtml(key)}</a></sup>`,
  ));

  // 附件 / 音视频 / PDF：!file[名称](assets/x)、!video[...]、!audio[...]、!pdf[...]
  s = s.replace(/!(file|video|audio|pdf)(?:\[([^\]\n]*)\])?\(([^)\s]+)\)/g,
    (_, kind, name, src) => stash(mediaCardHtml(kind, name, src)));

  s = escapeHtml(s);
  s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g,
    (_, alt, src) => (assetIsMissing(src)
      ? missingFileHtml('image', alt, src)
      : `<img src="${resolveAsset(src)}" alt="${alt}" loading="lazy">`));
  s = s.replace(/\[\[([^\]\n]+)\]\]/g, (_, rawName) => {
    const name = rawName.trim();
    const exists = knownNotes.has(name);
    return `<a class="wiki-link${exists ? '' : ' missing'}" data-note="${name}">${name}</a>`;
  });
  // 行内 #标签 → 可点标签链接触发筛选
  s = s.replace(/(^|\s)#([^\s#.,;:，。、：；！!?？()（）\[\]{}"'`<>|]+)/g, (_, pre, tag) => {
    const clean = tag.trim().replace(/[\/\-_]+$/, '');
    if (!clean) return _;
    return `${pre}<a class="tag-link" data-tag="${clean}">#${clean}</a>`;
  });
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/\^([^\^\s\n]+)\^/g, '<sup>$1</sup>');
  s = s.replace(/~([^~\s\n]+)~/g, '<sub>$1</sub>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => slots[Number(i)] || '');
  return s;
}

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function isTableSep(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
}

/** 一行竖线开头、且下一行是分隔行 → 视为一个表格的表头起始 */
function isTableStart(ln, next) {
  return !!ln && /^\s*\|/.test(ln.text) && !!next && isTableSep(next.text);
}

function alignAttr(a) {
  return a ? ` style="text-align:${a}"` : '';
}

function tableHtml(header, aligns, rows) {
  const th = header.map((c, k) => `<th data-cell-r="0" data-cell-c="${k}"${alignAttr(aligns[k])}>${inlineMd(c)}</th>`).join('');
  const trs = rows.map((r, i) => `<tr>${header
    .map((_, k) => `<td data-cell-r="${i + 1}" data-cell-c="${k}"${alignAttr(aligns[k])}>${inlineMd(r[k] || '')}</td>`)
    .join('')}</tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

/* highlight.js 没内置的写法，映射到最接近的语言 */
const CODE_LANG_ALIAS = {
  cuda: 'cpp', cu: 'cpp', cuh: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hxx: 'cpp',
  stm32: 'c', keil: 'c', mcu: 'c',
};

/** 用本地 highlight.js 给代码上色；语言没注册或者库没加载就返回 null（照样显示纯文本） */
function highlightCode(code, lang) {
  let lower = String(lang || '').toLowerCase();
  if (!lower) return null;
  if (CODE_LANG_ALIAS[lower]) lower = CODE_LANG_ALIAS[lower];
  const hljs = window.hljs;
  if (!hljs || typeof hljs.highlight !== 'function') return null;
  try {
    if (!hljs.getLanguage(lower)) return null;
    return hljs.highlight(code, { language: lower, ignoreIllegals: true }).value;
  } catch {
    return null;
  }
}

/* ---------- 粘贴来的 HTML 表格：白名单清洗后保留合并单元格 ---------- */
const TABLE_TAG_ALLOWED = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'caption']);
const TABLE_INLINE_ALLOWED = new Set(['strong', 'b', 'em', 'i', 'code', 'br', 'a', 'span', 'p', 'ul', 'ol', 'li']);
const TABLE_ATTR_ALLOWED = {
  th: ['rowspan', 'colspan', 'align', 'width', 'valign'],
  td: ['rowspan', 'colspan', 'align', 'width', 'valign'],
  col: ['span', 'width'],
  colgroup: ['span'],
  a: ['href'],
};

/** 清洗一段 HTML 表格：只保留表格结构 + 少量内联标签与安全属性，剥离脚本 / 事件 / 危险链接。返回安全的 table HTML 字符串。 */
function sanitizeTableHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const table = doc.querySelector('table');
  if (!table) return '';
  table.querySelectorAll('script,style,iframe,object,embed,link,meta,noscript,svg').forEach((el) => el.remove());

  const cleanAttrs = (el) => {
    const tag = el.tagName.toLowerCase();
    const allow = TABLE_ATTR_ALLOWED[tag] || [];
    Array.from(el.attributes).forEach((at) => {
      const name = at.name.toLowerCase();
      if (!allow.includes(name)) { el.removeAttribute(at.name); return; }
      if (name.startsWith('on')) el.removeAttribute(at.name);
    });
    if (tag === 'a') {
      const href = (el.getAttribute('href') || '').trim();
      if (/^\s*javascript:/i.test(href)) el.removeAttribute('href');
    }
  };

  const walk = (node) => {
    Array.from(node.childNodes).forEach((child) => {
      if (child.nodeType !== 1) return;
      const tag = child.tagName.toLowerCase();
      cleanAttrs(child);
      if (TABLE_TAG_ALLOWED.has(tag) || TABLE_INLINE_ALLOWED.has(tag)) {
        walk(child);
      } else {
        // 不在白名单的元素：去掉标签本身，把文本 / 子节点提上来
        while (child.firstChild) node.insertBefore(child.firstChild, child);
        node.removeChild(child);
      }
    });
  };
  walk(table);
  return table.outerHTML;
}

function codeBlockHtml(lang, code) {
  const lower = String(lang || '').toLowerCase();
  if (lower === 'mermaid') {
    return `<div class="code-block mermaid-block">`
      + `<div class="code-head"><span class="code-lang">mermaid</span>`
      + `<button type="button" class="copy-btn">复制源码</button></div>`
      + `<pre class="mermaid-src" hidden>${escapeHtml(code)}</pre>`
      + `<div class="mermaid">${escapeHtml(code)}</div></div>`;
  }
  if (lower === 'html' || lower === 'htm') {
    // 片段补一层基础外壳；本身已是完整 <html> 文档就原样用
    const framed = /<html[\s>]/i.test(code);
    const srcdoc = framed ? code
      : '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;box-sizing:border-box;overflow:hidden;font-family:Roboto,"PingFang SC","Segoe UI",Arial,sans-serif;}body{padding:12px;}</style></head><body>' + code + '</body></html>';
    return `<div class="code-block html-block">`
      + `<div class="code-head"><span class="code-lang">html</span>`
      + `<button type="button" class="html-toggle">源码</button>`
      + `<button type="button" class="copy-btn">复制</button></div>`
      + `<div class="html-view">`
      + `<iframe class="html-frame" sandbox="allow-same-origin" loading="lazy" title="HTML 预览" srcdoc="${escapeHtml(srcdoc)}"></iframe>`
      + `<pre class="html-src" hidden><code>${escapeHtml(code)}</code></pre>`
      + `</div></div>`;
  }
  if (lower === 'html-table' || lower === 'table-html' || lower === 'tablehtml') {
    const safe = sanitizeTableHtml(code);
    const preview = safe
      ? `<div class="html-table-frame">${safe}</div>`
      : `<pre class="html-src"><code>${escapeHtml(code)}</code></pre>`;
    const src = safe
      ? `<pre class="html-src" hidden><code>${escapeHtml(code)}</code></pre>`
      : '';
    return `<div class="code-block html-table-block">`
      + `<div class="code-head"><span class="code-lang">表格</span>`
      + `<button type="button" class="html-toggle">源码</button>`
      + `<button type="button" class="copy-btn">复制</button></div>`
      + `<div class="html-view">${preview}${src}</div></div>`;
  }
  const colored = highlightCode(code, lower);
  const inner = colored === null ? escapeHtml(code) : colored;
  const codeClass = colored === null ? '' : ` class="hljs language-${escapeHtml(lower)}"`;
  const lineCount = String(code).split('\n').length;
  const gutter = lineCount > 1
    ? `<div class="code-gutter">${Array.from({ length: lineCount }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>`
    : '';
  return `<div class="code-block">`
    + `<div class="code-head"><span class="code-lang">${escapeHtml(lang || 'text')}</span>`
    + `<button type="button" class="copy-btn">复制</button></div>`
    + `<div class="code-body">${gutter}<pre><code${codeClass}>${inner}</code></pre></div></div>`;
}

const CAL_COLORS = ['purple', 'blue', 'green', 'orange', 'red'];
const CAL_COLOR_NAMES = { purple: '紫', blue: '蓝', green: '绿', orange: '橙', red: '红' };

/** 解析日历块里的一条日程：- 2026-11-06 [09:30] 标题 | 颜色 | 说明 */
function parseCalEvent(line) {
  if (!line || typeof line.text !== 'string') return null;
  const m = line.text.match(/^\s*-\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?\s+(.+)$/);
  if (!m) return null;
  const parts = m[3].split('|');
  const title = (parts[0] || '').trim();
  if (!title) return null;
  const colorRaw = (parts[1] || '').trim().toLowerCase();
  const color = CAL_COLORS.indexOf(colorRaw) >= 0 ? colorRaw : 'purple';
  const desc = (parts.slice(2).join('|') || '').trim();
  return { date: m[1], time: m[2] || '', title, color, desc, no: line.no };
}

function calEventLine(ev) {
  let out = `- ${ev.date}${ev.time ? ` ${ev.time}` : ''} ${ev.title} | ${ev.color}`;
  if (ev.desc) out += ` | ${ev.desc.replace(/\r?\n/g, ' ').trim()}`;
  return out;
}

/** 日历块内容区的结束行（即闭合 ::: 的行号） */
function calBlockEnd(lines, blockLine) {
  if (blockLine < 0 || blockLine >= lines.length) return lines.length;
  let j = blockLine + 1;
  while (j < lines.length && !/^:::\s*$/.test(lines[j])) j += 1;
  return j;
}

function calendarHtml(arg, knownDates, lineNo, innerLines, opts) {
  const zoomable = !opts || opts.zoom !== false;
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  const hit = String(arg || '').match(/(\d{4})[-/](\d{1,2})/);
  if (hit) {
    year = Number(hit[1]);
    month = Math.min(12, Math.max(1, Number(hit[2])));
  }

  const byDate = new Map();
  for (const ln of (innerLines || [])) {
    const ev = parseCalEvent(ln);
    if (!ev) continue;
    if (!byDate.has(ev.date)) byDate.set(ev.date, []);
    byDate.get(ev.date).push(ev);
  }

  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7;          // 周一为第一列
  const days = new Date(year, month, 0).getDate();
  const todayStr = dateStr(now);

  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push('<div class="cal-cell empty"></div>');
  for (let d = 1; d <= days; d += 1) {
    const ds = `${year}-${pad(month)}-${pad(d)}`;
    const list = byDate.get(ds) || [];
    const cls = ['cal-cell'];
    if (ds === todayStr) cls.push('today');
    if (list.length) cls.push('has-event');

    let chips = '';
    list.slice(0, 3).forEach((ev) => {
      const tip = `${ev.time ? `${ev.time} ` : ''}${escapeHtml(ev.title)}${ev.desc ? ` · ${escapeHtml(ev.desc)}` : ''}`;
      const head = ev.time ? `<b>${escapeHtml(ev.time)}</b>` : '';
      chips += `<div class="cal-event c-${ev.color}" data-line="${ev.no}" data-date="${ds}" title="${tip}">`
        + `${head}${escapeHtml(ev.title)}</div>`;
    });
    if (list.length > 3) chips += `<div class="cal-more">+${list.length - 3}</div>`;

    cells.push(`<div class="${cls.join(' ')}" data-date="${ds}" data-block="${lineNo}">`
      + `<span class="cal-day">${d}</span>`
      + (chips ? `<div class="cal-events">${chips}</div>` : '')
      + `</div>`);
  }
  while (cells.length % 7 !== 0) cells.push('<div class="cal-cell empty"></div>');

  const fmtMonth = (y, m) => `${y}-${pad(m)}`;
  const prev = month === 1 ? fmtMonth(year - 1, 12) : fmtMonth(year, month - 1);
  const next = month === 12 ? fmtMonth(year + 1, 1) : fmtMonth(year, month + 1);

  return `<div class="calendar-card" data-block="${lineNo}">`
    + `<div class="cal-head">`
    + `<button type="button" class="cal-nav" data-line="${lineNo}" data-month="${prev}" title="上个月">‹</button>`
    + `<div class="cal-title">${year} 年 ${month} 月</div>`
    + `<div class="cal-head-right">`
    + `<button type="button" class="cal-nav" data-line="${lineNo}" data-month="${next}" title="下个月">›</button>`
    + (zoomable ? `<button type="button" class="cal-nav cal-zoom-btn" data-line="${lineNo}" title="放大查看">⤢</button>` : '')
    + `</div>`
    + `</div>`
    + `<div class="cal-weekdays">${['一', '二', '三', '四', '五', '六', '日'].map((w) => `<span>${w}</span>`).join('')}</div>`
    + `<div class="cal-grid">${cells.join('')}</div>`
    + `<div class="cal-foot">点日期新建日程 · 点日程条编辑 · 点 ⤢ 放大查看</div>`
    + `</div>`;
}

/* ---------- 新容器块：分栏 / 图片并排 / 时间线 / 步骤条 / 链接卡 ---------- */

let renderCtx = null; // { headings, headIndex, footnoteDefs }

function splitCols(lines) {
  const cols = [];
  let cur = [];
  for (const ln of lines) {
    if (/^\s*---split---\s*$/.test(ln.text)) { cols.push(cur); cur = []; continue; }
    cur.push(ln);
  }
  cols.push(cur);
  return cols;
}

function renderCols(arg, innerLines, knownDates) {
  const cols = splitCols(innerLines);
  const weights = String(arg || '').trim().match(/^\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/i)
    ? arg.trim().split(/\s+/).slice(0, cols.length)
    : null;
  const track = weights ? weights.map((w) => `${w}fr`).join(' ') : `repeat(${cols.length}, minmax(0, 1fr))`;
  const cells = cols.map((lines, i) => {
    if (!lines.some((l) => l.text.trim())) return `<div class="cols-cell empty">（第 ${i + 1} 栏，点这里开始写）</div>`;
    return `<div class="cols-cell">${parseBlocks(lines, knownDates)}</div>`;
  });
  return `<div class="cols-block" style="grid-template-columns:${track}">${cells.join('')}</div>`;
}

function renderGrid(arg, innerLines) {
  const perRow = Math.max(1, Math.min(4, parseInt(arg, 10) || 2));
  const items = [];
  for (const ln of innerLines) {
    const m = ln.text.match(/^\s*!\[([^\]\n]*)\]\(([^)\s]+)\)\s*$/);
    if (m) items.push({ alt: m[1], src: m[2] });
  }
  if (!items.length) items.push({ alt: '', src: '' });
  const cells = items.map((it) => (it.src
    ? `<figure class="grid-item"><img src="${resolveAsset(it.src)}" alt="${escapeHtml(it.alt)}" loading="lazy">`
      + (it.alt ? `<figcaption>${escapeHtml(it.alt)}</figcaption>` : '') + '</figure>'
    : '<figure class="grid-item empty">在这里放 ![](assets/xxx.png)</figure>'));
  return `<div class="grid-block" style="grid-template-columns:repeat(${perRow}, minmax(0, 1fr))">${cells.join('')}</div>`;
}

function renderTimeline(innerLines, knownDates, numbered) {
  const rows = [];
  for (const ln of innerLines) {
    const m = ln.text.match(/^\s*[-*+]\s+(.+)$/);
    if (!m) continue;
    const parts = m[1].split('|').map((p) => p.trim());
    const when = parts.length > 1 ? parts[0] : '';
    const title = parts.length > 1 ? parts[1] : parts[0];
    const desc = parts.slice(2).join(' | ');
    rows.push({ no: ln.no, when, title, desc });
  }
  if (!rows.length) rows.push({ no: null, when: '', title: '在这里写 - 日期 | 标题 | 说明', desc: '' });
  const cls = numbered ? 'steps-block' : 'timeline-block';
  const body = rows.map((r, i) => {
    const dot = numbered ? `<span class="tl-dot">${i + 1}</span>` : '<span class="tl-dot"></span>';
    const lineAttr = Number.isInteger(r.no) ? ` data-edit-line="${r.no}"` : '';
    const whenHtml = r.when ? `<span class="tl-when" data-edit="tl-when"${lineAttr}>${inlineMd(r.when, r.no)}</span>` : '';
    const titleHtml = `<div class="tl-title" data-edit="tl-title"${lineAttr}>${inlineMd(r.title, r.no)}</div>`;
    const descHtml = r.desc ? `<div class="tl-desc" data-edit="tl-desc"${lineAttr}>${inlineMd(r.desc, r.no)}</div>` : '';
    return `<li class="tl-item"><span class="tl-mark">${dot}</span>`
      + `<div class="tl-body">${whenHtml}${titleHtml}${descHtml}</div></li>`;
  }).join('');
  return `<ul class="${cls}">${body}</ul>`;
}

function renderLinkCard(arg, lineNo) {
  const raw = String(arg || '').trim();
  let url = '';
  let title = raw;
  const m = raw.match(/(https?:\/\/\S+)\s*$/i);
  if (m) {
    url = m[1];
    title = raw.slice(0, m.index).replace(/[|\s]+$/, '').trim() || url;
  }
  const host = url ? (() => { try { return new URL(url).hostname; } catch { return ''; } })() : '';
  if (!url) {
    return '<div class="link-card"><span class="link-icon">🔗</span>'
      + '<div class="link-main"><div class="link-title">标题没写对</div>'
      + '<div class="link-desc">写法：::: link 标题 https://example.com</div></div></div>';
  }
  const lineAttr = Number.isInteger(lineNo) ? ` data-edit-line="${lineNo}"` : '';
  return `<a class="link-card" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">`
    + `<span class="link-icon">🔗</span><div class="link-main">`
    + `<div class="link-title" data-edit="link-title"${lineAttr}>${inlineMd(title, lineNo)}</div>`
    + `<div class="link-desc" data-edit="link-url"${lineAttr}>${escapeHtml(host || url)}</div></div>`
    + `<span class="link-go">↗</span></a>`;
}

function tocHtml() {
  const heads = (renderCtx && renderCtx.headings) || [];
  if (!heads.length) return '<nav class="toc"><div class="toc-head">目录</div><div class="toc-empty">还没有标题，写 `# 标题` 就会自动列进目录。</div></nav>';
  const items = heads.map((hd) => `<a class="toc-item lv${hd.level}" href="#${hd.id}">${inlineMd(hd.text)}</a>`).join('');
  return `<nav class="toc"><div class="toc-head">目录</div>${items}</nav>`;
}

function renderContainer(type, arg, innerLines, knownDates, lineNo) {
  if (type === 'calendar') return calendarHtml(arg, knownDates, lineNo, innerLines);
  if (type === 'cols' || type === 'columns') return renderCols(arg, innerLines, knownDates);
  if (type === 'grid' || type === 'gallery') return renderGrid(arg, innerLines);
  if (type === 'timeline') return renderTimeline(innerLines, knownDates, false);
  if (type === 'steps') return renderTimeline(innerLines, knownDates, true);
  if (type === 'link') return renderLinkCard(arg, lineNo);

  const bodyHtml = innerLines.length ? parseBlocks(innerLines, knownDates) : '';
  const titleAttr = Number.isInteger(lineNo) ? ` data-edit-line="${lineNo}"` : '';

  if (type === 'fold' || type === 'details') {
    return `<details class="fold"><summary><span class="fold-title-text" data-edit="fold-title"${titleAttr}>${inlineMd(arg || '展开', lineNo)}</span></summary>`
      + `<div class="fold-body">${bodyHtml}</div></details>`;
  }

  const meta = CALLOUT_META[type] || CALLOUT_META.info;
  const cls = CALLOUT_META[type] ? type : 'info';
  const title = inlineMd(stripLeadingEmoji(arg || '') || meta.label, lineNo);
  const typeBtn = Number.isInteger(lineNo)
    ? `<button type="button" class="callout-type-btn" data-line="${lineNo}" data-type="${cls}" title="切换颜色 / 图标">🎨</button>`
    : '';
  return `<div class="callout callout-${cls}">`
    + `<div class="callout-head"><span class="callout-icon">${meta.icon}</span>`
    + `<span class="callout-title" data-edit="callout-title"${titleAttr}>${title}</span>${typeBtn}</div>`
    + `<div class="callout-body">${bodyHtml}</div></div>`;
}

function isBlockStart(t) {
  return /^(#{1,6})\s|^\s*```|^\s*>|^\s*[-*+]\s|^\s*\d+[.)]\s|^\s*(?:-{3,}|_{3,}|\*{3,})\s*$|^:::/.test(t);
}

function parseBlocks(lines, knownDates) {
  const out = [];
  let i = 0;
  let listType = null;
  const lastNo = lines.length ? lines[lines.length - 1].no : 0;
  const closeList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };

  // 给块的最外层标签打上源文件行号范围（预览里据此做"就地编辑"）
  const withRange = (html, start, end) => String(html)
    .replace(/^(\s*<[a-zA-Z][^\s>]*)/, `$1 data-md-start="${start}" data-md-end="${end == null ? start : end}"`);

  while (i < lines.length) {
    const cur = lines[i];
    const text = cur.text;

    // ---- 代码块 ----
    const fence = text.match(/^\s*```\s*(\S*)\s*$/);
    if (fence) {
      closeList();
      const lang = fence[1] || '';
      let j = i + 1;
      const buf = [];
      while (j < lines.length && !/^\s*```\s*$/.test(lines[j].text)) {
        buf.push(lines[j].text);
        j += 1;
      }
      const endNo = j < lines.length ? lines[j].no : lastNo;
      i = Math.min(j + 1, lines.length);
      out.push(withRange(codeBlockHtml(lang, buf.join('\n')), cur.no, endNo));
      continue;
    }

    // ---- 空行 ----
    if (/^\s*$/.test(text)) {
      // 松散列表：项与项之间允许空行，向后看若仍是列表项就保留当前列表，
      // 否则每个项会各自开一个 <ol>/<ul>，有序编号全部从 1 重新开始。
      if (listType) {
        let k = i + 1;
        while (k < lines.length && /^\s*$/.test(lines[k].text)) k += 1;
        const nextIsItem = k < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[k].text);
        if (nextIsItem) { i += 1; continue; }
      }
      closeList(); i += 1; continue;
    }

    // ---- 块公式 $$ ... $$ ----
    if (/^\s*\$\$/.test(text)) {
      closeList();
      const first = text.replace(/^\s*\$\$/, '');
      const sameLine = first.match(/^(.*?)\$\$\s*$/);
      if (sameLine) {
        out.push(withRange(`<div class="math-block">${mathHtml(sameLine[1], true)}</div>`, cur.no));
        i += 1;
        continue;
      }
      let j = i + 1;
      const buf = [first];
      while (j < lines.length && !/^\s*\$\$/.test(lines[j].text)) { buf.push(lines[j].text); j += 1; }
      const endNo = j < lines.length ? lines[j].no : lastNo;
      let tex = buf.join('\n').replace(/\$\$\s*$/, '');
      i = Math.min(j + 1, lines.length);
      out.push(withRange(`<div class="math-block">${mathHtml(tex, true)}</div>`, cur.no, endNo));
      continue;
    }

    // ---- 目录 [[toc]] ----
    if (/^\s*\[\[toc\]\]\s*$/i.test(text)) {
      closeList();
      out.push(withRange(tocHtml(), cur.no));
      i += 1;
      continue;
    }

    // ---- 容器块 :::type arg ... ::: ----
    const container = text.match(/^:::\s*(\w+)(?:\s+(.*))?\s*$/);
    if (container) {
      closeList();
      const type = container[1].toLowerCase();
      const arg = (container[2] || '').trim();
      let j = i + 1;
      const inner = [];
      while (j < lines.length && !/^:::\s*$/.test(lines[j].text)) {
        inner.push(lines[j]);
        j += 1;
      }
      const endNo = j < lines.length ? lines[j].no : lastNo;
      i = j + 1;
      out.push(withRange(renderContainer(type, arg, inner, knownDates, cur.no), cur.no, endNo));
      continue;
    }

    // ---- 表格 ----
    if (/^\s*\|/.test(text) && i + 1 < lines.length && isTableSep(lines[i + 1].text)) {
      closeList();
      const header = splitRow(text);
      const aligns = splitRow(lines[i + 1].text).map((c) => {
        const l = c.startsWith(':');
        const r = c.endsWith(':');
        return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
      });
      let j = i + 2;
      const rows = [];
      while (j < lines.length && /^\s*\|/.test(lines[j].text)) {
        // 下一行是分隔行 → 当前行是下一个表的表头，停止吞并
        if (j + 1 < lines.length && isTableSep(lines[j + 1].text)) break;
        rows.push(splitRow(lines[j].text));
        j += 1;
      }
      const endNo = lines[j - 1].no;
      i = j;
      out.push(withRange(tableHtml(header, aligns, rows), cur.no, endNo));
      continue;
    }

    // ---- 标题 ----
    const h = text.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) {
      closeList();
      const lv = h[1].length;
      let hid = '';
      if (renderCtx && renderCtx.headings) {
        const hd = renderCtx.headings[renderCtx.headIndex] || null;
        if (hd) { hid = hd.id; renderCtx.headIndex += 1; }
      }
      const idAttr = hid ? ` id="${hid}"` : '';
      out.push(withRange(`<h${lv}${idAttr}>${inlineMd(h[2], cur.no)}</h${lv}>`, cur.no));
      i += 1;
      continue;
    }

    // ---- 分隔线 ----
    if (/^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(text)) {
      closeList();
      out.push(withRange('<hr>', cur.no));
      i += 1;
      continue;
    }

    // ---- 引用（内部递归解析） ----
    if (/^\s*>/.test(text)) {
      closeList();
      let j = i;
      const inner = [];
      while (j < lines.length && /^\s*>/.test(lines[j].text)) {
        inner.push({ no: lines[j].no, text: lines[j].text.replace(/^\s*>\s?/, '') });
        j += 1;
      }
      const endNo = lines[j - 1].no;
      i = j;
      out.push(withRange(`<blockquote>${parseBlocks(inner, knownDates)}</blockquote>`, cur.no, endNo));
      continue;
    }

    // ---- 列表 / 待办 ----
    const ulm = text.match(/^\s*[-*+]\s+(.+)$/);
    const olm = !ulm && text.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ulm || olm) {
      const want = ulm ? 'ul' : 'ol';
      if (listType && listType !== want) closeList();
      if (!listType) { out.push(`<${want}>`); listType = want; }
      if (ulm) {
        const task = ulm[1].match(/^\[([ xX])\]\s*(.*)$/);
        if (task) {
          const checked = task[1].toLowerCase() === 'x';
          out.push(withRange(
            `<li class="task-item${checked ? ' done' : ''}">`
            + `<label class="task-label"><input type="checkbox" class="task-check" data-line="${cur.no}"${checked ? ' checked' : ''}>`
            + `<span class="task-text" data-edit="todo" data-edit-line="${cur.no}">${inlineMd(task[2], cur.no)}</span></label></li>`,
            cur.no,
          ));
        } else {
          out.push(withRange(`<li>${inlineMd(ulm[1], cur.no)}</li>`, cur.no));
        }
      } else {
        out.push(withRange(`<li>${inlineMd(olm[1], cur.no)}</li>`, cur.no));
      }
      i += 1;
      continue;
    }

    // ---- 段落（保留换行） ----
    closeList();
    const startNo = cur.no;
    const buf = [{ text, no: cur.no }];
    i += 1;
    while (i < lines.length && !/^\s*$/.test(lines[i].text) && !isBlockStart(lines[i].text) && !isTableStart(lines[i], lines[i + 1])) {
      buf.push({ text: lines[i].text, no: lines[i].no });
      i += 1;
    }
    out.push(withRange(`<p>${buf.map((l) => inlineMd(l.text, l.no)).join('<br>')}</p>`, startNo, lines[i - 1].no));
  }

  closeList();
  return out.join('\n');
}

function mdToHtml(text) {
  const doc = String(text || '').split('\n').map((t, no) => ({ no, text: t.replace(/\r$/, '') }));

  const dates = new Set();
  const headings = [];
  const footnoteDefs = [];
  let inFence = false;
  for (const line of doc) {
    const t = line.text;
    if (/^\s*```/.test(t)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const hits = t.match(/\d{4}-\d{2}-\d{2}/g);
    if (hits) hits.forEach((d) => dates.add(d));
    const h = t.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) {
      headings.push({ level: h[1].length, text: h[2], id: `sec-${headings.length + 1}` });
    }
  }

  // 脚注定义行（[^1]: 内容）从正文里摘出来，统一放到文末
  for (let idx = 0; idx < doc.length; idx += 1) {
    const m = doc[idx].text.match(/^\[\^([^\]\s]+)\]:\s*(.*)$/);
    if (!m) continue;
    footnoteDefs.push({ key: m[1], text: m[2] });
    doc[idx].text = '';
  }

  const prevCtx = renderCtx;
  renderCtx = { headings, headIndex: 0, footnoteDefs };
  let html;
  try {
    html = parseBlocks(doc, dates);
  } finally {
    renderCtx = prevCtx;
  }

  const used = footnoteDefs.filter((f) => html.includes(`#fn-${escapeHtml(f.key)}`));
  if (used.length) {
    const list = used.map((f) => `<li id="fn-${escapeHtml(f.key)}"><span class="fn-key">${escapeHtml(f.key)}</span>`
      + `<span class="fn-text">${inlineMd(f.text)}</span></li>`).join('');
    html += `<div class="footnotes"><div class="fn-title">脚注</div><ol>${list}</ol></div>`;
  }
  return html;
}

/* ================================================================
 *  渲染侧栏 / 预览
 * ================================================================ */

/* ================================================================
 *  侧栏树：知识库 → 分类 → 笔记
 *  —— 目录结构即文件系统：顶层文件夹 = 知识库，子文件夹 = 分类
 * ================================================================ */

const noteBase = (id) => String(id || '').split('/').pop();

/** 解析双链目标：先按完整 id 精确匹配，再按文件名（basename）兜底；找不到返回 null */
function resolveNoteId(name) {
  if (!name) return null;
  const exact = state.notes.find((n) => n.id === name);
  if (exact) return exact.id;
  const byBase = state.notes.find((n) => noteBase(n.id) === name);
  return byBase ? byBase.id : null;
}
const noteParent = (id) => (String(id || '').includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');
const folderParent = (pathStr) => noteParent(pathStr);

function isOpen(path) {
  return !state.collapsed.has(path);
}

/** 把某个分类及其所有上级展开 */
function expandTo(path) {
  if (!path) return;
  let acc = '';
  let changed = false;
  for (const part of path.split('/')) {
    acc = acc ? `${acc}/${part}` : part;
    if (state.collapsed.has(acc)) {
      state.collapsed.delete(acc);
      changed = true;
    }
  }
  if (changed) persistCollapsed();
}

function toggleFolder(path) {
  if (state.collapsed.has(path)) state.collapsed.delete(path);
  else state.collapsed.add(path);
  persistCollapsed();
}

function collapseAllFolders() {
  state.folders.forEach((f) => state.collapsed.add(f));
  persistCollapsed();
  renderList();
}

function expandAllFolders() {
  state.collapsed.clear();
  persistCollapsed();
  renderList();
}

/** 按手动顺序表排序：表内条目按表序在前，未登记的回退默认序附后 */
function sortByOrder(entries, parent, orderMap, keyOf, defaultSort) {
  const rank = new Map((orderMap[parent] || []).map((id, i) => [id, i]));
  const picked = entries.filter((e) => rank.has(keyOf(e)));
  const rest = entries.filter((e) => !rank.has(keyOf(e)));
  picked.sort((a, b) => rank.get(keyOf(a)) - rank.get(keyOf(b)));
  rest.sort(defaultSort);
  return [...picked, ...rest];
}

/** 由分类列表 + 笔记列表拼出树 */
function buildTree(folders, notes) {
  const root = { path: '', name: '', children: new Map(), notes: [], count: 0 };

  function ensure(pathStr) {
    let node = root;
    const raw = String(pathStr || '');
    if (!raw) return node;
    let acc = '';
    for (const part of raw.split('/')) {
      if (!part) continue;
      acc = acc ? `${acc}/${part}` : part;
      if (!node.children.has(part)) {
        node.children.set(part, { path: acc, name: part, children: new Map(), notes: [], count: 0 });
      }
      node = node.children.get(part);
    }
    return node;
  }

  for (const f of folders) ensure(f);
  for (const note of notes) {
    const parent = noteParent(note.id);
    ensure(parent).notes.push(note);
  }

  function applyOrder(node) {
    node.notes = sortByOrder(node.notes, node.path, state.order.notes, (n) => n.id, (a, b) => b.mtime - a.mtime);
    const children = sortByOrder(
      [...node.children.values()], node.path, state.order.folders,
      (f) => f.path, (a, b) => a.name.localeCompare(b.name, 'zh')
    );
    node.children = new Map(children.map((f) => [f.name, f]));
    for (const child of children) applyOrder(child);
  }
  applyOrder(root);

  function count(node) {
    let n = node.notes.length;
    for (const child of node.children.values()) n += count(child);
    node.count = n;
    return n;
  }
  count(root);
  return root;
}

/* ---------- 拖拽移动 / 同层排序 ---------- */

function clearDropHint() {
  for (const node of el.list.querySelectorAll('.drop-target,.drop-before,.drop-after')) {
    node.classList.remove('drop-target', 'drop-before', 'drop-after');
  }
  el.list.classList.remove('root-target');
}

/** 跨层是否允许移入：分类不能塞进自己的子孙；笔记可移入任意分类 */
function canMoveInto(drag, toFolder) {
  if (!drag) return false;
  if (drag.kind === 'note') return noteParent(drag.id) !== toFolder;
  if (drag.id === toFolder) return false;
  if (toFolder && toFolder.startsWith(`${drag.id}/`)) return false;
  return folderParent(drag.id) !== toFolder;
}

/** 取某父级下全量条目当前顺序的 id（不受标签 / 搜索筛选影响） */
function siblingsOf(kind, parent) {
  if (kind === 'note') {
    return sortByOrder(
      state.notes.filter((n) => noteParent(n.id) === parent),
      parent, state.order.notes, (n) => n.id, (a, b) => b.mtime - a.mtime
    ).map((n) => n.id);
  }
  return sortByOrder(
    state.folders.filter((f) => folderParent(f) === parent),
    parent, state.order.folders, (f) => f, (a, b) => a.split('/').pop().localeCompare(b.split('/').pop(), 'zh')
  );
}

async function saveOrder(kind, parent, ids) {
  const res = await api('/api/order', jsonPost({ kind, parent, ids }));
  if (res && res.order) state.order = res.order;
}

/** 同层拖拽：把 drag 插到目标条目的前 / 后 */
async function reorderDrop(drag, tgt, mode) {
  const { kind, parent } = drag;
  const siblings = siblingsOf(kind, parent).filter((x) => x !== drag.id);
  const idx = siblings.indexOf(tgt.id);
  if (idx < 0) siblings.push(drag.id);
  else siblings.splice(mode === 'before' ? idx : idx + 1, 0, drag.id);
  try {
    await saveOrder(kind, parent, siblings);
    await refreshNotes();
  } catch (err) {
    toast(`排序失败：${err.message}`, true);
  }
}

function attachDragSource(row, payload) {
  row.draggable = true;
  row.addEventListener('dragstart', (ev) => {
    state.drag = payload;
    row.classList.add('dragging');
    try {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', `${payload.kind}:${payload.id}`);
    } catch { /* 部分浏览器只允许在 drop 时读 */ }
  });
  row.addEventListener('dragend', () => {
    state.drag = null;
    row.classList.remove('dragging');
    clearDropHint();
  });
}

function attachDropTarget(row, targetInfo) {
  let mode = null; // 'into' | 'before' | 'after'
  row.addEventListener('dragover', (ev) => {
    if (!state.drag) return;
    ev.stopPropagation();
    const drag = state.drag;
    const tgt = targetInfo();
    if (drag.kind === tgt.kind && drag.id === tgt.id) { clearDropHint(); mode = null; return; }
    // 分类不能塞进自己的子孙
    if (drag.kind === 'folder' && tgt.kind === 'folder' && tgt.id && tgt.id.startsWith(`${drag.id}/`)) {
      clearDropHint(); mode = null; return;
    }
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    clearDropHint();
    if (drag.parent === tgt.parent) {
      const rect = row.getBoundingClientRect();
      const before = ev.clientY - rect.top < rect.height / 2;
      mode = before ? 'before' : 'after';
      row.classList.add(before ? 'drop-before' : 'drop-after');
    } else {
      const toFolder = tgt.kind === 'folder' ? tgt.id : tgt.parent;
      if (!canMoveInto(drag, toFolder)) { mode = null; return; }
      mode = 'into';
      row.classList.add('drop-target');
    }
  });

  row.addEventListener('drop', (ev) => {
    if (!state.drag) return;
    ev.stopPropagation();
    ev.preventDefault();
    const drag = state.drag;
    const tgt = targetInfo();
    clearDropHint();
    if (mode === 'into') {
      handleDrop(drag, tgt.kind === 'folder' ? tgt.id : tgt.parent);
    } else if (mode) {
      reorderDrop(drag, tgt, mode);
    }
    mode = null;
  });
}

/** 拖到某处后：调接口移动，再把当前打开的笔记路径同步过来 */
async function handleDrop(drag, toFolder) {
  const where = toFolder || '未分类';
  try {
    if (drag.kind === 'note') {
      const res = await api('/api/note/move', jsonPost({ id: drag.id, toFolder }));
      if (state.currentId === drag.id) {
        state.currentId = res.id;
        localStorage.setItem(LS.last, res.id);
        el.noteName.value = noteBase(res.id);
      }
      if (state.selectedFolder === noteParent(drag.id)) state.selectedFolder = toFolder;
      expandTo(toFolder);
      await refreshNotes();
      toast(`已移动到「${where}」`);
    } else {
      const res = await api('/api/folder/move', jsonPost({ path: drag.id, toFolder }));
      if (state.currentId && state.currentId.startsWith(`${drag.id}/`)) {
        state.currentId = res.path + state.currentId.slice(drag.id.length);
        localStorage.setItem(LS.last, state.currentId);
        el.noteName.value = noteBase(state.currentId);
      }
      if (state.selectedFolder === drag.id || state.selectedFolder.startsWith(`${drag.id}/`)) {
        state.selectedFolder = res.path + state.selectedFolder.slice(drag.id.length);
      } else {
        state.selectedFolder = res.path;
      }
      expandTo(res.path);
      await refreshNotes();
      toast(`分类已移动到「${where}」`);
    }
  } catch (err) {
    toast(`移动失败：${err.message}`, true);
  }
}

function noteRow(note, depth) {
  const row = document.createElement('div');
  row.className = 'note-item tree-note' + (note.id === state.currentId ? ' active' : '');
  row.title = note.id;
  row.style.paddingLeft = `${10 + depth * 16}px`;
  if (depth > 0) {
    row.classList.add('has-guide');
    row.style.setProperty('--guide', `${11 + (depth - 1) * 16}px`);
  }

  const title = document.createElement('div');
  title.className = 'note-item-title';
  title.textContent = noteBase(note.id);

  const meta = document.createElement('div');
  meta.className = 'note-item-meta';
  meta.textContent = `${fmtTime(note.mtime)} · ${note.size} 字`;

  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'star-btn' + (isStarred(note.id) ? ' on' : '');
  star.title = isStarred(note.id) ? '取消收藏' : '收藏';
  star.textContent = isStarred(note.id) ? '★' : '☆';
  star.addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleStar(note.id);
    star.classList.toggle('on');
    star.textContent = isStarred(note.id) ? '★' : '☆';
    star.title = isStarred(note.id) ? '取消收藏' : '收藏';
    if (drawerMode === 'stars') renderStars();
  });

  row.append(title, meta, star);

  if (note.tags && note.tags.length) {
    const tagWrap = document.createElement('div');
    tagWrap.className = 'note-item-tags';
    for (const tag of note.tags.slice(0, 3)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'note-tag' + (tag.toLowerCase() === state.activeTag.toLowerCase() ? ' active' : '');
      chip.textContent = `#${tag}`;
      chip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.activeTag = state.activeTag === tag ? '' : tag;
        renderTags();
        renderList();
      });
      tagWrap.appendChild(chip);
    }
    row.appendChild(tagWrap);
  }

  row.addEventListener('click', () => openNote(note.id));

  row.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    openNoteMenu(note.id, ev.clientX, ev.clientY);
  });

  const np = noteParent(note.id);
  attachDragSource(row, { kind: 'note', id: note.id, parent: np });
  attachDropTarget(row, () => ({ kind: 'note', id: note.id, parent: np }));
  return row;
}

function folderRow(node, depth, frag) {
  const open = isOpen(node.path);
  const row = document.createElement('div');
  row.className = 'tree-row'
    + (open ? ' open' : '')
    + (depth === 0 ? ' kb' : '')
    + (node.path === state.selectedFolder ? ' selected' : '');
  row.style.paddingLeft = `${4 + depth * 16}px`;
  row.dataset.path = node.path;
  if (depth > 0) {
    row.classList.add('has-guide');
    row.style.setProperty('--guide', `${11 + (depth - 1) * 16}px`);
  }

  const arrow = document.createElement('span');
  arrow.className = 'tree-arrow';
  arrow.textContent = '▸';

  const icon = document.createElement('span');
  icon.className = 'tree-icon';
  icon.textContent = depth === 0 ? '📚' : '📁';

  const name = document.createElement('span');
  name.className = 'tree-name';
  name.textContent = node.name;
  name.title = node.path;

  const cnt = document.createElement('span');
  cnt.className = 'tree-count';
  cnt.textContent = node.count || '';

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tree-add';
  add.textContent = '＋';
  add.title = '在此分类下新建笔记';
  add.addEventListener('click', (ev) => {
    ev.stopPropagation();
    createNote({ folder: node.path });
  });

  row.append(arrow, icon, name, cnt, add);

  row.addEventListener('click', () => {
    state.selectedFolder = node.path;
    toggleFolder(node.path);
    renderList();
  });

  row.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    state.selectedFolder = node.path;
    openFolderMenu(node.path, ev.clientX, ev.clientY);
  });

  const fp = folderParent(node.path);
  attachDragSource(row, { kind: 'folder', id: node.path, parent: fp });
  attachDropTarget(row, () => ({ kind: 'folder', id: node.path, parent: fp }));

  frag.appendChild(row);

  if (!open) return;
  for (const child of node.children.values()) {
    folderRow(child, depth + 1, frag);
  }
  for (const note of node.notes) frag.appendChild(noteRow(note, depth + 1));
}

function setDocTitle(id) {
  document.title = id ? noteBase(id) : 'NoteBook';
}

async function refreshTags() {
  try {
    const res = await api('/api/tags');
    state.tags = Array.isArray(res) ? res : [];
    if (state.activeTag && !state.tags.some((t) => t.tag.toLowerCase() === state.activeTag.toLowerCase())) {
      state.activeTag = '';
    }
    renderTags();
  } catch { /* 标签刷新失败不影响主流程 */ }
}

function renderTags() {
  const active = state.activeTag.toLowerCase();
  el.tagList.textContent = '';
  if (!state.tags.length) {
    el.tagPanel.hidden = true;
    return;
  }
  el.tagPanel.hidden = false;
  const frag = document.createDocumentFragment();
  for (const t of state.tags) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip' + (t.tag.toLowerCase() === active ? ' active' : '');
    chip.title = `按 #${t.tag} 筛选；再次点击取消`;
    const label = document.createElement('span');
    label.className = 'tag-chip-label';
    label.textContent = `#${t.tag}`;
    const cnt = document.createElement('span');
    cnt.className = 'tag-chip-count';
    cnt.textContent = t.count;
    chip.append(label, cnt);
    chip.addEventListener('click', () => {
      state.activeTag = state.activeTag === t.tag ? '' : t.tag;
      renderTags();
      renderList();
    });
    frag.appendChild(chip);
  }
  el.tagList.appendChild(frag);
}

function renderList() {
  const q = el.search.value.trim().toLowerCase();
  const active = state.activeTag.toLowerCase();
  const items = state.notes.filter((n) => {
    if (q && !n.id.toLowerCase().includes(q) && !(n.preview || '').toLowerCase().includes(q)) return false;
    if (active && !(n.tags || []).some((t) => t.toLowerCase() === active)) return false;
    return true;
  });

  const tree = buildTree(state.folders, items);

  el.list.textContent = '';
  if (items.length || tree.children.size) {
    el.listEmpty.hidden = true;
  } else {
    el.listEmpty.hidden = false;
    if (!state.notes.length && !state.folders.length) {
      el.listEmpty.textContent = '还没有笔记，点左上角 ＋ 新建';
    } else if (state.activeTag) {
      el.listEmpty.textContent = `#${state.activeTag} 下没有笔记，再点一次标签取消筛选`;
    } else {
      el.listEmpty.textContent = '没有匹配的笔记';
    }
  }

  const frag = document.createDocumentFragment();
  // 没有归类的笔记放最上面，下面才是知识库树
  for (const note of tree.notes) frag.appendChild(noteRow(note, 0));
  for (const child of tree.children.values()) {
    folderRow(child, 0, frag);
  }
  el.list.appendChild(frag);

  el.noteCount.textContent = state.activeTag
    ? `${items.length} / ${state.notes.length} 篇`
    : `${state.notes.length} 篇`;
  setDocTitle(state.currentId);
}

/* 拖到列表空白处 = 移到根目录（未分类） */
el.list.addEventListener('dragover', (ev) => {
  if (!canDrop(state.drag, '')) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
  if (!el.list.classList.contains('root-target')) {
    clearDropHint();
    el.list.classList.add('root-target');
  }
});

el.list.addEventListener('dragleave', (ev) => {
  if (!el.list.contains(ev.relatedTarget)) el.list.classList.remove('root-target');
});

el.list.addEventListener('drop', (ev) => {
  if (!canDrop(state.drag, '')) return;
  ev.preventDefault();
  clearDropHint();
  handleDrop(state.drag, '');
});

let mermaidThemeApplied = null;
let mermaidTimer = null;

function mermaidThemeName() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default';
}

function ensureMermaidInit() {
  if (window.mermaidReady) return true;
  if (!window.mermaid || typeof window.mermaid.run !== 'function') return false;
  const theme = mermaidThemeName();
  try {
    window.mermaid.initialize({
      startOnLoad: false,
      theme,
      securityLevel: 'strict',
      suppressErrors: true,
      fontFamily: '-apple-system, "Segoe UI", "Microsoft YaHei", sans-serif',
    });
  } catch {
    return false;
  }
  mermaidThemeApplied = theme;
  window.mermaidReady = true;
  return true;
}

/** 只画还没画过的图。已渲染的节点由 patchPreview 保留，重跑会让整张 SVG 闪一下 */
function renderMermaidInPreview() {
  const nodes = Array.from(el.preview.querySelectorAll('.mermaid'))
    .filter((n) => !n.getAttribute('data-processed'));
  if (!nodes.length) return;
  if (!ensureMermaidInit()) return;
  try {
    window.mermaid.run({ nodes }).catch(() => {});
  } catch { /* 渲染失败时保留源码 */ }
}

/** 打字时不断重置，停手 140ms 才真正画图，避免每敲一个字都重排 */
function scheduleMermaid() {
  if (!el.preview.querySelector('.mermaid')) return;
  clearTimeout(mermaidTimer);
  mermaidTimer = setTimeout(renderMermaidInPreview, 140);
}

/** 记录回写过的高度，仅用于调试对照 */
const fittedFrames = new WeakMap();

/** 写高度：当前实际高度已经等于目标就不写，其余情况一律写 —
 *  这里必须"无条件写"，否则调用了压平测量后可能把框留在 0 高（表现出滚动条） */
function setFrameHeight(frame, target) {
  fittedFrames.set(frame, target);
  if (Math.abs(Math.round(frame.getBoundingClientRect().height) - target) <= 1) return;
  frame.style.height = target + 'px';
}

/** 单个 HTML 沙箱 iframe：按内部内容高度回写，避免出现大片空白或内部滚动条。
 *  注意两个坑：
 *  1) 内容若是单一带 viewBox 的 SVG（width:100%），它的高度本来就由容器决定，
 *     直接读 scrollHeight 会读到"容器高度"，再 height = h + 4 就成了每轮 +4 的无限拉长；
 *     这类内容按 viewBox 宽高比 + 实际宽度算高度。
 *  2) 其它 height:100% / 100vh 内容同理，量出的高度≈容器高度时一律不再往上加。 */
function fitHtmlFrame(frame) {
  const doc = frame.contentDocument;
  if (!doc) return;
  const measure = () => Math.max(
    doc.body ? doc.body.scrollHeight : 0,
    doc.documentElement ? doc.documentElement.scrollHeight : 0,
  );

  const svg = doc.querySelector('svg[viewBox]');
  const width = Math.round(frame.clientWidth);
  if (svg && width > 0) {
    const vb = String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      let padX = 24, padY = 24;
      if (doc.body) {
        const cs = getComputedStyle(doc.body);
        padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
        padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      }
      const avail = Math.max(80, width - padX);
      const target = Math.round(avail * vb[3] / vb[2]) + Math.round(padY) + 6;
      setFrameHeight(frame, target);
      return;
    }
  }

  // 量之前先把框压到 0 高：iframe 的视口高度会撑高 body.scrollHeight，
  // 不压平就永远只能读到"当前高度"，既没法收缩也没法判断真实内容高
  const keep = frame.style.height;
  const keepMin = frame.style.minHeight;
  frame.style.height = '0px';
  frame.style.minHeight = '0px';
  const h = measure();
  frame.style.minHeight = keepMin;
  if (h <= 8) {
    // 内容按 100% / 100vh 撑满（或还没加载完），0 高度下量不到东西：给个基准高度
    const restore = (keep && keep !== '0px') ? keep : '300px';
    frame.style.height = restore;
    fittedFrames.set(frame, parseInt(restore, 10) || 300);
    return;
  }
  setFrameHeight(frame, h + 6);
}

// 已挂过监听 / 已标记过的节点用 WeakSet 记，不写进 DOM 属性：
// 任何写进 DOM 的标记都会进 outerHTML，让 nodeSig 永远对不上，从而整段重建
const hookedFrames = new WeakSet();
const hookedFolds = new WeakSet();

/** 给预览里所有 HTML iframe 挂高度自适应；已挂过的只重量一次高度，不重建 iframe */
function setupHtmlFrames() {
  Array.from(el.preview.querySelectorAll('.html-frame')).forEach((frame) => {
    if (!hookedFrames.has(frame)) {
      hookedFrames.add(frame);
      frame.addEventListener('load', () => {
        fitHtmlFrame(frame);
        setTimeout(() => fitHtmlFrame(frame), 200);
      }, { once: true });
    }
    fitHtmlFrame(frame);
  });
}

/** 折叠标题文字：单独挂编辑入口，阻止冒泡到 summary，避免抢走原生展开 / 收起 */
function setupFoldTitleHooks() {
  Array.from(el.preview.querySelectorAll('.fold-title-text')).forEach((span) => {
    if (hookedFolds.has(span)) return;
    hookedFolds.add(span);
    span.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      startInlineEdit(span);
    });
  });
}

function markBlockImages() {
  for (const p of el.preview.querySelectorAll('p')) {
    const imgs = p.querySelectorAll(':scope > img');
    if (!imgs.length) continue;
    // 段落去掉图片后没有可见文本，才算独立成段的图
    if (!p.textContent.trim()) imgs.forEach((i) => i.classList.add('img-block'));
  }
}

/** 块签名：长度 + 首尾片段，够判"这块没变"，又不用比对整段 outerHTML。
 *  html / mermaid 块用源码签名 —— 它们的 DOM 里带运行时状态（iframe 高度、渲染出的 SVG、
 *  源码/预览切换的 hidden），拿 outerHTML 比会永远对不上，导致每次输入都重建、iframe 重载闪烁。 */
function nodeSig(node) {
  const cls = node.classList;
  if (cls && (cls.contains('html-block') || cls.contains('mermaid-block'))) {
    const src = node.querySelector('.html-src code, .mermaid-src');
    if (src) {
      const t = src.textContent || '';
      return `src|${t.length}|${t}`;
    }
  }
  let s = node.outerHTML || '';
  s = s.replace(/ style="height:[^"]*"/g, '');          // iframe 量出来的高度
  s = s.replace(/ data-processed="[^"]*"/g, '');        // mermaid 渲染标记
  return s.length + '|' + s.slice(0, 96) + '|' + s.slice(-96);
}

/** 按块增量更新预览：只重建真正变了的块，其余节点原地保留。
 *  全量 innerHTML 重建会让 html iframe 重新加载、图片重新解码、表格重新排版，
 *  连续输入时右侧就会一直闪。 */
function patchPreview(nextHtml) {
  // 图片段落的 img-block 是渲染后补加的 class，会写进 outerHTML；比对前先摘掉，
  // 否则每段带图的段落每次都被判成"变了"，图也跟着重新解码闪一下
  el.preview.querySelectorAll('img.img-block').forEach((img) => img.classList.remove('img-block'));
  const oldNodes = Array.from(el.preview.children);
  const tpl = document.createElement('template');
  tpl.innerHTML = nextHtml;
  const nextNodes = Array.from(tpl.content.children);

  // 先吃掉相同的前缀，再吃相同的后缀，只重建中间那段
  let p = 0;
  const minLen = Math.min(oldNodes.length, nextNodes.length);
  while (p < minLen && nodeSig(oldNodes[p]) === nodeSig(nextNodes[p])) p += 1;
  if (p === oldNodes.length && p === nextNodes.length) return;   // 整篇没变

  let s = 0;
  while (s < oldNodes.length - p && s < nextNodes.length - p
    && nodeSig(oldNodes[oldNodes.length - 1 - s]) === nodeSig(nextNodes[nextNodes.length - 1 - s])) {
    s += 1;
  }

  const frag = document.createDocumentFragment();
  for (let i = p; i < nextNodes.length - s; i += 1) frag.appendChild(nextNodes[i]);
  const anchorNode = oldNodes[p] || null;
  if (anchorNode) el.preview.insertBefore(frag, anchorNode);
  else el.preview.appendChild(frag);
  for (let i = p; i < oldNodes.length - s; i += 1) oldNodes[i].remove();
}

function renderPreview(full = false) {
  if (blockEditState || cellEditState || inlineEditState) return;   // 正在就地编辑时不要重绘，否则编辑框会被冲掉
  knownNotes = new Set();
  for (const n of state.notes) { knownNotes.add(n.id); knownNotes.add(noteBase(n.id)); }
  if (state.currentId) { knownNotes.add(state.currentId); knownNotes.add(noteBase(state.currentId)); }
  // 重绘前记住"视口顶部第一个块的文本 + 偏移"，重绘后按这块把它对齐回去。
  // 比例恢复在长文里误差会被 scrollHeight 放大（单次可偏出几百像素，看着像"跳到了某个标题"），
  // 用文本锚定能钉住用户正在看的那一块；锚点失效时再退回比例。
  const anchor = capturePreviewAnchor();
  const ratio = scrollRatioOf(el.previewPane);
  const html = mdToHtml(el.editor.value);
  if (full || searchQuery) {
    // 换笔记、换主题、搜索高亮时 DOM 里带额外状态，签名不可比，走整篇重建
    el.preview.innerHTML = html;
  } else {
    patchPreview(html);
  }
  scheduleMermaid();
  setupHtmlFrames();
  setupFoldTitleHooks();
  markBlockImages();
  markMissingMedia();
  if (state.calZoomLine !== null) syncCalZoom();
  if (searchQuery) highlightPreviewQuery(false);
  // 恢复期间冻结联动，恢复动作本身触发的 scroll 事件不再回写编辑器
  scrollSyncUntil = Date.now() + 150;
  requestAnimationFrame(() => {
    if (!restorePreviewAnchor(anchor)) applyScrollRatio(el.previewPane, ratio);
    scrollSyncUntil = Date.now() + 200;
  });
}

/** 按 300 字/分钟估算阅读时长 */
function fmtReadTime(count) {
  if (!count) return '';
  const min = count / 300;
  if (min < 1) return '约 1 分钟';
  if (min < 60) return `约 ${Math.round(min)} 分钟`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `约 ${h} 小时${m ? ` ${m} 分` : ''}`;
}

function updateWordCount() {
  const count = el.editor.value.replace(/\s/g, '').length;
  el.wordCount.textContent = `${count} 字`;
  const rt = fmtReadTime(count);
  el.readTime.hidden = !rt;
  el.readTime.textContent = rt ? `· ${rt}` : '';
}

function schedulePreview() {
  clearTimeout(state.previewTimer);
  state.previewTimer = setTimeout(renderPreview, 90);
}

function showWorkspace(show) {
  el.welcome.hidden = show;
  el.workspace.hidden = !show;
}

/** 统一的"内容变更"入口（键盘输入与程序修改共用） */
function markEdited() {
  if (!state.currentId) return;
  state.editSeq += 1;
  lastEditAt = Date.now();
  setStatus('编辑中…', 'dirty');
  updateWordCount();
  schedulePreview();
  // 预览重绘完再跟随，否则刚滚好又被重绘的锚点还原改回去
  scheduleCursorFollow(160);
  scheduleSave();
}

/** 程序化改写正文并保持光标位置 */
function applyText(newValue, caret) {
  el.editor.value = newValue;
  if (Array.isArray(caret)) {
    el.editor.setSelectionRange(caret[0], caret[1]);
  } else if (typeof caret === 'number') {
    el.editor.setSelectionRange(caret, caret);
  }
  markEdited();
}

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
}

async function openNote(id, { focus = false } = {}) {
  if (state.currentId === id) {
    if (focus) el.editor.focus();
    return;
  }
  await flushSave();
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
  el.noteName.value = noteBase(id);
  el.savedAt.textContent = fmtTime(data.mtime);
  localStorage.setItem(LS.last, id);
  expandTo(state.selectedFolder);

  showWorkspace(true);
  renderPreview(true);   // 换笔记：整篇重建，别让上一篇的节点被复用到新正文里
  updateWordCount();
  renderList();
  // 打开新笔记两侧回到顶部，避免上一篇的滚动位置残留
  el.editor.scrollTop = 0;
  requestAnimationFrame(() => { el.previewPane.scrollTop = 0; });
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
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const folder = state.selectedFolder;
  const name = folder ? `${folder}/${date}` : date;
  const content = `# ${date}\n\n## 待办\n- [ ] \n\n## 记录\n\n`;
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

const NOTE_TEMPLATES = [
  { id: 'diary', name: '日记', desc: '待办 + 当日记录', body: () => {
    const d = dateStr(new Date());
    return `# ${d}\n\n## 待办\n- [ ] \n\n## 记录\n\n`;
  } },
  { id: 'meeting', name: '会议记录', desc: '参会 / 议题 / 结论 / 行动项', body: () => [
    '# 会议记录', '', '**时间：** ', '**参会：** ', '',
    '## 议题', '- ', '', '## 结论', '', '## 行动项', '- [ ] ', '',
  ].join('\n') },
  { id: 'todo', name: '待办清单', desc: '分组待办事项', body: () => [
    '# 待办清单', '', '## 进行中', '- [ ] ', '', '## 待安排', '- [ ] ', '',
  ].join('\n') },
  { id: 'book', name: '读书笔记', desc: '摘录 + 心得', body: () => [
    '# 读书笔记', '', '**书名：** ', '**作者：** ', '',
    '## 摘录', '> ', '', '## 心得', '',
  ].join('\n') },
  { id: 'week', name: '周计划', desc: '目标 / 重点 / 回顾', body: () => [
    '# 周计划', '', '## 本周目标', '- ', '',
    '## 重点事项', '- [ ] ', '', '## 回顾', '',
  ].join('\n') },
];

async function createNoteFromTemplate(tpl) {
  await flushSave();
  const folder = state.selectedFolder;
  const name = folder ? `${folder}/${tpl.name}` : tpl.name;
  try {
    const res = await api('/api/notes', jsonPost({ content: tpl.body(), name }));
    state.selectedFolder = folder;
    expandTo(folder);
    await refreshNotes();
    await openNote(res.id, { focus: true });
    closeDrawer();
    toast(`已按《${tpl.name}》模板新建`);
  } catch (err) {
    toast(`新建失败：${err.message}`, true);
  }
}

function insertTemplate(tpl) {
  if (!state.currentId) { toast('请先打开一篇笔记再插入模板', true); return; }
  insertSnippet(tpl.body());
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
      el.noteName.value = noteBase(res.id);
    }
    await refreshNotes();
    toast(`已重命名为 ${res.id}`);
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
    el.noteName.value = base;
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
    el.noteName.value = noteBase(res.id);
    setStatus('已重命名');
    toast('已重命名为 ' + res.id);
  } catch (err) {
    el.noteName.value = base;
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
    if (state.currentId) el.noteName.value = noteBase(state.currentId);
    toast(`已重命名为「${res.path}」`);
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
  const w = 150;
  const h = 112;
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
  else if (act === 'delete') await deleteFolderPath(path);
});

let noteMenuId = '';

function openNoteMenu(id, x, y) {
  noteMenuId = id;
  el.noteMenu.hidden = false;
  const w = 152;
  const h = 150;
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
  else if (act === 'delete') await deleteNoteById(id);
});

/* ---------- 左上角 ＋ 菜单 ---------- */

function closeNewMenu() {
  el.newMenu.hidden = true;
}

if (el.btnCollapseAll) el.btnCollapseAll.addEventListener('click', collapseAllFolders);
if (el.btnExpandAll) el.btnExpandAll.addEventListener('click', expandAllFolders);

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

setInterval(() => { checkExternalChange(); }, 2500);
window.addEventListener('focus', () => { setTimeout(checkExternalChange, 250); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) setTimeout(checkExternalChange, 250);
});

/* ================================================================
 *  插入模板 / 图片
 * ================================================================ */

const SNIPPETS = {
  table: [
    '',
    '| 列 1 | 列 2 | 列 3 |',
    '| --- | :---: | ---: |',
    '| 内容 | 内容 | 内容 |',
    '| 内容 | 内容 | 内容 |',
    '',
  ].join('\n'),
  todo: ['', '- [ ] 待办事项一', '- [ ] 待办事项二', ''].join('\n'),
  callout: ['', '::: tip 提示', '在这里写提示内容，支持 **加粗**、列表等 Markdown。', ':::', ''].join('\n'),
  fold: ['', '::: fold 点击展开', '默认收起的内容放在这里。', ':::', ''].join('\n'),
  calendar: ['', '::: calendar', ':::', ''].join('\n'),
  mermaid: ['', '```mermaid', 'flowchart LR', '    A[开始] --> B{判断}', '    B -->|是| C[处理]', '    B -->|否| D[结束]', '```', ''].join('\n'),
  toc: ['', '[[toc]]', ''].join('\n'),
  hr: ['', '---', ''].join('\n'),
  math: ['', '行内公式 $E = mc^2$ 就这样写。', ''].join('\n'),
  mathblock: [
    '',
    '$$',
    '\\sigma = \\sqrt{\\frac{1}{N}\\sum_{i=1}^{N}(x_i - \\bar{x})^2}',
    '$$',
    '',
  ].join('\n'),
  cols: [
    '',
    '::: cols',
    '**左栏**',
    '左边的内容。',
    '',
    '---split---',
    '',
    '**右栏**',
    '右边的内容。',
    ':::',
    '',
  ].join('\n'),
  grid: ['', '::: grid 2', '![](assets/左图.png)', '![](assets/右图.png)', ':::', ''].join('\n'),
  file: ['', '!file[标定数据.zip](assets/data.zip)', ''].join('\n'),
  timeline: [
    '',
    '::: timeline',
    '- 2026-11-10 | 阶段一 | 完成了什么',
    '- 2026-11-20 | 阶段二 | 又做了什么',
    ':::',
    '',
  ].join('\n'),
  steps: ['', '::: steps', '- 第一步 | 说明文字', '- 第二步 | 说明文字', '- 第三步 | 说明文字', ':::', ''].join('\n'),
  badge: ['', '状态：[!通过] / [!待验证:orange] / [!废弃:red]', ''].join('\n'),
  progress: ['', '标定进度 {{60%|内参}} 剩余 {{40%|外参}}', ''].join('\n'),
  footnote: ['', '这句话有出处。[^1]', '', '[^1]: 出处写在这里，导出时会留在文末。', ''].join('\n'),
  quote: ['', '> 引用或摘录的内容，支持 **加粗** 等行内语法。', '> 引用的第二段。', ''].join('\n'),
  video: ['', '!video[演示视频](assets/demo.mp4)', ''].join('\n'),
  pdf: ['', '!pdf[技术方案](assets/plan.pdf)', ''].join('\n'),
  link: ['', '::: link 参考资料 https://example.com', ':::', ''].join('\n'),
};

/* 流程图按点击次数轮换模板：流程图 / 时序图 / 甘特图 / 思维导图 */
const MERMAID_TEMPLATES = [
  ['', '```mermaid', 'flowchart LR', '    A[开始] --> B{判断}', '    B -->|是| C[处理]', '    B -->|否| D[结束]', '```', ''].join('\n'),
  ['', '```mermaid', 'sequenceDiagram', '    参与者A->>参与者B: 请求', '    参与者B-->>参与者A: 应答', '```', ''].join('\n'),
  ['', '```mermaid', 'gantt', '    title 项目排期', '    dateFormat YYYY-MM-DD', '    section 阶段一', '    需求 :a1, 2026-11-01, 7d', '    开发 :a2, after a1, 10d', '```', ''].join('\n'),
  ['', '```mermaid', 'mindmap', '  root((主题))', '    分支一', '      细节', '    分支二', '```', ''].join('\n'),
];
let mermaidSeq = 0;

function insertSnippet(snippet) {
  const value = el.editor.value;
  const start = el.editor.selectionStart;
  const end = el.editor.selectionEnd;
  const prefix = start > 0 && value[start - 1] !== '\n' ? '\n' : '';
  const next = value.slice(0, start) + prefix + snippet + value.slice(end);
  applyText(next, start + prefix.length + snippet.length);
  el.editor.focus();
}

/* ---------- 附件上传：图片 / 视频 / 音频 / PDF / 压缩包 ---------- */

const ASSET_EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'ogv'],
  audio: ['mp3', 'm4a', 'ogg', 'wav', 'oga'],
  pdf: ['pdf'],
  file: ['zip', '7z', 'rar', 'gz', 'tar'],
};

function assetKind(file) {
  const t = String(file.type || '').toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t === 'application/pdf') return 'pdf';
  if (/^application\/(zip|x-zip-compressed|x-7z-compressed|x-rar-compressed|vnd\.rar|gzip|x-tar)$/.test(t)) return 'file';
  const m = /\.([a-z0-9]+)$/i.exec(file.name || '');
  if (m) {
    const e = m[1].toLowerCase();
    for (const [kind, list] of Object.entries(ASSET_EXT)) if (list.includes(e)) return kind;
  }
  return null;
}

const MAX_IMAGE_WIDTH = 1920;
// 可在浏览器里重绘压缩的位图；GIF 动图、SVG 矢量不重绘，避免丢帧 / 失真
const COMPRESSIBLE_IMAGE = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp'];

/** 超宽位图在前端按比例缩放到 MAX_IMAGE_WIDTH 以内；不超宽或压缩后反而更大就保留原图 */
async function maybeCompressImage(file) {
  const type = (file.type || '').toLowerCase();
  if (!COMPRESSIBLE_IMAGE.includes(type)) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch { return file; }
  const { width, height } = bitmap;
  if (width <= MAX_IMAGE_WIDTH) { if (bitmap.close) bitmap.close(); return file; }
  const scale = MAX_IMAGE_WIDTH / width;
  const canvas = document.createElement('canvas');
  canvas.width = MAX_IMAGE_WIDTH;
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  const outType = type === 'image/bmp' ? 'image/png' : type;
  const extMap = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
  const blob = await new Promise((res) => canvas.toBlob(res, outType, (outType === 'image/jpeg' || outType === 'image/webp') ? 0.85 : undefined));
  if (!blob || blob.size >= file.size) return file;
  const base = file.name ? file.name.replace(/\.[a-z0-9]+$/i, '') : '截图';
  return new File([blob], `${base}${extMap[outType] || ''}`, { type: outType });
}

async function uploadAssetFile(file) {
  if (!file) return null;
  setStatus('上传附件…', 'dirty');
  try {
    const payload = await maybeCompressImage(file);
    const resp = await fetch('/api/assets', {
      method: 'POST',
      headers: {
        'Content-Type': payload.type || 'application/octet-stream',
        // header 值必须是 Latin-1 可编码字符，中文名先百分号编码，否则浏览器直接抛非 ISO-8859-1 错误
        'X-File-Name': encodeURIComponent(payload.name || ''),
      },
      body: payload,
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) throw new Error((data && data.error) || `上传失败 ${resp.status}`);
    // 新附件立刻记进清单，插入后马上渲染/重绘都不会被误判成"已缺失"
    if (assetInventory && data && data.path) {
      const added = assetRefName(data.path);
      if (added) assetInventory.add(added);
    }
    setStatus('已保存附件', 'ok');
    return data;
  } catch (err) {
    setStatus('');
    toast(`附件上传失败：${err.message}`, true);
    return null;
  }
}

function assetAlt(file, kind) {
  const raw = String((file && file.name) || '').replace(/\.[a-z0-9]+$/i, '');
  if (raw && !/^(image|blob|paste|截图)$/i.test(raw)) return raw;
  const label = { image: '截图', video: '视频', audio: '录音', pdf: '文档', file: '附件' }[kind] || '附件';
  return `${label} ${fmtClock(Date.now()).slice(5, 16)}`;
}

function assetMarkdown(kind, alt, path) {
  switch (kind) {
    case 'video': return `!video[${alt}](${path})`;
    case 'audio': return `!audio[${alt}](${path})`;
    case 'pdf': return `!pdf[${alt}](${path})`;
    case 'file': return `!file[${alt}](${path})`;
    default: return `![${alt}](${path})`;
  }
}

async function insertAsset(file) {
  const kind = assetKind(file);
  if (!kind) { toast('不支持的文件类型', true); return; }
  const data = await uploadAssetFile(file);
  if (!data) return;
  const alt = assetAlt(file, kind);
  const markdown = assetMarkdown(kind, alt, data.path);
  const value = el.editor.value;
  const start = el.editor.selectionStart;
  const prefix = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
  applyText(value.slice(0, start) + prefix + markdown + '\n' + value.slice(start), start + prefix.length + markdown.length + 1);
  el.editor.focus();
}

// 兼容旧调用点：图片走同一套流程
async function insertImage(file) { await insertAsset(file); }

/* ================================================================
 *  抽屉（大纲 / 回收站）
 * ================================================================ */

let drawerMode = 'outline';

function toggleDrawer(mode) {
  if (!el.drawer.hidden && drawerMode === mode) closeDrawer();
  else openDrawer(mode);
}

function openDrawer(mode) {
  drawerMode = mode;
  el.drawer.hidden = false;
  el.drawerBody.classList.remove('graph-mode');
  el.drawer.classList.toggle('wide', mode === 'activity' || mode === 'graph');
  el.drawer.classList.toggle('history', mode === 'history' || mode === 'todo');
  el.drawer.classList.toggle('emoji-mode', mode === 'emoji');
  const titles = { trash: '回收站', activity: '写作热力图', history: '历史版本', todo: '全部待办', outline: '大纲', backlink: '反向链接', assets: '附件清理', recent: '最近修改', stars: '收藏', tags: '标签', stats: '库概览', templates: '模板库', related: '相关笔记', graph: '关系图谱', emoji: '表情', jot: '小记' };
  el.drawerTitle.textContent = titles[mode] || '大纲';
  if (mode === 'trash') renderTrash();
  else if (mode === 'assets') renderAssets();
  else if (mode === 'activity') renderActivity();
  else if (mode === 'history') renderHistory();
  else if (mode === 'todo') renderTodos();
  else if (mode === 'backlink') renderBacklinks();
  else if (mode === 'recent') renderRecent();
  else if (mode === 'stars') renderStars();
  else if (mode === 'tags') renderTagsDrawer();
  else if (mode === 'stats') renderStats();
  else if (mode === 'templates') renderTemplates();
  else if (mode === 'related') renderRelated();
  else if (mode === 'graph') renderGraph();
  else if (mode === 'emoji') renderEmoji();
  else if (mode === 'jot') renderJot();
  else renderOutline();
}

function closeDrawer() {
  el.drawer.hidden = true;
  el.drawer.classList.remove('wide');
  el.drawer.classList.remove('history');
  el.drawer.classList.remove('emoji-mode');
  el.drawerBody.classList.remove('graph-mode');
}
/* ---------- 写作热力图 ---------- */

const HEAT_WEEK_NAMES = ['一', '二', '三', '四', '五', '六', '日'];

function heatLevel(day) {
  if (!day || !day.n) return 0;
  if (day.chars >= 3000 || day.n >= 4) return 4;
  if (day.chars >= 1500 || day.n >= 3) return 3;
  if (day.chars >= 500 || day.n >= 2) return 2;
  return 1;
}

function fmtChars(n) {
  if (n >= 10000) return `${(n / 10000).toFixed(1)} 万`;
  return String(n);
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function heatDayLabel(d) {
  const date = new Date(`${d}T00:00:00`);
  const week = HEAT_WEEK_NAMES[(date.getDay() + 6) % 7];
  return `${date.getMonth() + 1}月${date.getDate()}日 周${week}`;
}

async function renderActivity() {
  el.drawerBody.textContent = '';
  const loading = document.createElement('div');
  loading.className = 'drawer-empty';
  loading.textContent = '统计中…';
  el.drawerBody.appendChild(loading);

  let data;
  try {
    data = await api('/api/activity');
  } catch (err) {
    el.drawerBody.textContent = `加载失败：${err.message}`;
    return;
  }
  el.drawerBody.textContent = '';
  state.activity = data;

  /* 摘要 */
  const sum = document.createElement('div');
  sum.className = 'heat-summary';
  sum.innerHTML = `<span><b>${data.total.notes}</b>篇笔记</span>`
    + `<span><b>${fmtChars(data.total.chars)}</b>字（最近一年改动过的）</span>`
    + `<span><b>${data.total.activeDays}</b>天有写作</span>`;
  el.drawerBody.appendChild(sum);

  /* 把日期铺成「列 = 周，行 = 周一…周日」 */
  const first = new Date(`${data.days[0].d}T00:00:00`);
  const lead = (first.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push(null);
  data.days.forEach((d) => cells.push(d));
  while (cells.length % 7) cells.push(null);

  const scroll = document.createElement('div');
  scroll.className = 'heat-scroll';

  const inner = document.createElement('div');
  inner.className = 'heat-wrap';

  const weekCount = cells.length / 7;

  /* 月份标签（列上方，与网格同一套列宽对齐） */
  const monthRow = document.createElement('div');
  monthRow.className = 'heat-months';
  monthRow.style.gridTemplateColumns = `repeat(${weekCount}, minmax(0, 1fr))`;
  let lastMonth = -1;
  let lastLabelCol = -99;
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    const sample = week.find((c) => c);
    const span = document.createElement('span');
    const col = i / 7;
    if (sample) {
      const month = new Date(`${sample.d}T00:00:00`).getMonth();
      if (month !== lastMonth) {
        lastMonth = month;
        if (col - lastLabelCol >= 3) {
          span.textContent = `${month + 1}月`;
          lastLabelCol = col;
        }
      }
    }
    monthRow.appendChild(span);
  }
  inner.appendChild(monthRow);

  /* 主体：星期列 + 网格 */
  const body = document.createElement('div');
  body.className = 'heat-body';

  const wk = document.createElement('div');
  wk.className = 'heat-weekdays';
  for (let r = 0; r < 7; r += 1) {
    const s = document.createElement('span');
    s.textContent = r === 0 ? '一' : (r === 2 ? '三' : (r === 4 ? '五' : ''));
    wk.appendChild(s);
  }
  body.appendChild(wk);

  const grid = document.createElement('div');
  grid.className = 'heat-grid';
  grid.style.gridTemplateColumns = `repeat(${weekCount}, minmax(0, 1fr))`;
  for (let i = 0; i < cells.length; i += 7) {
    const col = document.createElement('div');
    col.className = 'heat-col';
    for (const day of cells.slice(i, i + 7)) {
      const cell = document.createElement('div');
      cell.className = 'heat-cell';
      if (!day) {
        cell.classList.add('heat-future');
        col.appendChild(cell);
        continue;
      }
      const level = heatLevel(day);
      cell.dataset.level = String(level);
      cell.dataset.date = day.d;
      cell.title = `${heatDayLabel(day.d)} · ${day.n ? `${day.n} 篇 · ${day.chars} 字` : '没写东西'}`;
      cell.addEventListener('click', () => selectHeatDay(day.d, cell));
      col.appendChild(cell);
    }
    grid.appendChild(col);
  }
  body.appendChild(grid);
  inner.appendChild(body);
  scroll.appendChild(inner);
  el.drawerBody.appendChild(scroll);

  /* 图例 */
  const legend = document.createElement('div');
  legend.className = 'heat-legend';
  legend.innerHTML = '<span>少</span>'
    + [0, 1, 2, 3, 4].map((lv) => `<i data-level="${lv}"></i>`).join('')
    + '<span>多</span>';
  el.drawerBody.appendChild(legend);

  /* 当天明细容器 */
  const dayBox = document.createElement('div');
  dayBox.id = 'heat-day-box';
  el.drawerBody.appendChild(dayBox);

  selectHeatDay(data.today, null);
}

function selectHeatDay(dateStr, cellEl) {
  const box = document.getElementById('heat-day-box');
  if (!box) return;
  const drawer = el.drawerBody;
  drawer.querySelectorAll('.heat-cell.heat-selected').forEach((n) => n.classList.remove('heat-selected'));
  if (cellEl) cellEl.classList.add('heat-selected');

  const ids = (state.activity && state.activity.notes[dateStr]) || [];
  const notes = state.notes.filter((n) => ids.includes(n.id));

  box.textContent = '';
  const wrap = document.createElement('div');
  wrap.className = 'heat-day';
  const head = document.createElement('div');
  head.className = 'heat-day-head';
  head.innerHTML = `<b>${heatDayLabel(dateStr)}</b><span>${ids.length ? `${ids.length} 篇改动` : '这天没有改动'}</span>`;
  wrap.appendChild(head);

  if (!ids.length) {
    const empty = document.createElement('div');
    empty.className = 'heat-empty';
    empty.textContent = '换一天点点看，或者今天写两句？';
    wrap.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'heat-day-list';
    for (const note of notes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'heat-note';
      btn.innerHTML = `<span>${escapeHtml(noteBase(note.id))}</span><small>${fmtChars(note.size)} 字</small>`;
      btn.title = note.id;
      btn.addEventListener('click', () => {
        closeDrawer();
        openNote(note.id, { focus: true });
      });
      list.appendChild(btn);
    }
    wrap.appendChild(list);
  }
  box.appendChild(wrap);
}

function buildOutline() {
  const lines = el.editor.value.split('\n');
  const items = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i];
    if (/^\s*```/.test(text)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = text.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) items.push({ level: m[1].length, text: m[2].trim(), line: i });
  }
  return items;
}

function renderOutline() {
  const items = buildOutline();
  el.drawerBody.textContent = '';
  if (!items.length) {
    el.drawerBody.innerHTML = '<div class="drawer-empty">这篇笔记还没有标题。<br>用 <code>## 标题</code> 开头的行会出现在这里。</div>';
    return;
  }
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `outline-item level-${item.level}`;
    btn.textContent = item.text;
    btn.title = item.text;
    btn.addEventListener('click', () => jumpToLine(item.line));
    el.drawerBody.appendChild(btn);
  }
}

/** 反向链接：哪些笔记用 [[双链]] 引用了当前这篇 */
async function renderBacklinks() {
  const body = el.drawerBody;
  body.textContent = '';
  const id = state.currentId;
  if (!id) {
    body.innerHTML = '<div class="drawer-empty">先打开一篇笔记</div>';
    return;
  }
  const loading = document.createElement('div');
  loading.className = 'drawer-empty';
  loading.textContent = '扫描引用这篇的笔记…';
  body.appendChild(loading);

  let data;
  try {
    data = await api(`/api/backlinks?id=${encodeURIComponent(id)}`);
  } catch (err) {
    body.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  body.textContent = '';

  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `<b>${data.count} 篇笔记引用了这篇</b>`
    + `<span>扫的是所有正文里的 <code>[[双链]]</code>，代码块里的不算</span>`;
  body.appendChild(head);

  if (!data.items.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '还没有其他笔记链接到这篇。在别的笔记里写 `' + `[[${noteBase(id)}]]` + '` 就会出现在这里。';
    body.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.className = 'backlink-list';
  for (const item of data.items) {
    const row = document.createElement('div');
    row.className = 'backlink-row todo-row';

    const main = document.createElement('div');
    main.className = 'todo-main';
    const text = document.createElement('span');
    text.className = 'todo-text';
    text.textContent = item.text || '（双链）';
    const meta = document.createElement('span');
    meta.className = 'todo-meta';
    meta.textContent = item.id + (item.heading ? ` · ${item.heading}` : '');
    main.append(text, meta);

    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'todo-jump';
    jump.title = '打开这篇并定位到引用行';
    jump.textContent = '↗';
    jump.addEventListener('click', (event) => {
      event.stopPropagation();
      jumpToBacklink(item);
    });

    row.append(main, jump);
    row.addEventListener('click', () => jumpToBacklink(item));
    list.appendChild(row);
  }
  body.appendChild(list);
}

async function jumpToBacklink(item) {
  if (state.currentId !== item.id) {
    await flushSave();
    await openNote(item.id);
  }
  const lines = el.editor.value.split('\n');
  let idx = item.line;
  const needle = (item.text || '').slice(0, 20);
  if (!(lines[idx] || '').includes('[[') && needle && !lines.some((l) => l.includes(needle))) {
    toast('这条引用刚被改过，刷新列表再试', true);
    return;
  }
  if (!lines[idx]) idx = lines.findIndex((l) => l.includes('[['));
  if (idx < 0) { toast('定位不到这一行', true); return; }
  const start = idx === 0 ? 0 : lines.slice(0, idx).join('\n').length + 1;
  el.editor.focus();
  el.editor.setSelectionRange(start, start + lines[idx].length);
  closeDrawer();
  setStatus(`已跳到第 ${idx + 1} 行`, 'ok');
}

/** 把光标放到指定行：textarea 会自动滚动到光标位置 */
function jumpToLine(lineNo) {
  const lines = el.editor.value.split('\n');
  let pos = 0;
  for (let i = 0; i < lineNo && i < lines.length; i += 1) pos += lines[i].length + 1;
  el.editor.focus();
  el.editor.setSelectionRange(pos, pos);
  closeDrawer();
  setStatus(`跳到第 ${lineNo + 1} 行`);
}

/* ---------- 抽屉通用：笔记行 ---------- */

function drawerNoteRow(note, opts = {}) {
  const row = document.createElement('div');
  row.className = 'drawer-note-row' + (note.id === state.currentId ? ' active' : '');

  const main = document.createElement('div');
  main.className = 'dnr-main';
  const title = document.createElement('div');
  title.className = 'dnr-title';
  title.textContent = noteBase(note.id);
  const meta = document.createElement('div');
  meta.className = 'dnr-meta';
  const folder = note.folder || noteParent(note.id);
  meta.textContent = `${folder || '根目录'} · ${fmtTime(note.mtime)} · ${note.size} 字`;
  main.append(title, meta);
  row.appendChild(main);

  if (opts.star) {
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'star-btn' + (isStarred(note.id) ? ' on' : '');
    star.title = isStarred(note.id) ? '取消收藏' : '收藏';
    star.textContent = isStarred(note.id) ? '★' : '☆';
    star.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleStar(note.id);
      star.classList.toggle('on');
      star.textContent = isStarred(note.id) ? '★' : '☆';
      star.title = isStarred(note.id) ? '取消收藏' : '收藏';
      if (drawerMode === 'stars') renderStars();
    });
    row.appendChild(star);
  }

  row.addEventListener('click', () => {
    closeDrawer();
    openNote(note.id, { focus: true });
  });
  return row;
}

const JOT_FOLDER = '小记';

function jotSummary(note) {
  const raw = String(note.preview || '').trim();
  return raw.slice(0, 60) || noteBase(note.id);
}

function jotRow(note) {
  const row = document.createElement('div');
  row.className = 'jot-row';
  const main = document.createElement('div');
  main.className = 'jot-main';
  const text = document.createElement('div');
  text.className = 'jot-text';
  text.textContent = jotSummary(note);
  const meta = document.createElement('div');
  meta.className = 'jot-meta';
  meta.textContent = fmtTime(note.mtime);
  main.append(text, meta);

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'jot-del';
  del.title = '删除这条小记（进回收站）';
  del.textContent = '×';
  del.addEventListener('click', (ev) => {
    ev.stopPropagation();
    deleteNoteById(note.id).then(() => { if (drawerMode === 'jot') renderJot(); });
  });

  row.append(main, del);
  row.addEventListener('click', () => { closeDrawer(); openNote(note.id, { focus: true }); });
  return row;
}

async function saveJot(text) {
  const content = text.trim();
  if (!content) return;
  const now = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const name = `${JOT_FOLDER}/${stamp}`;
  try {
    await api('/api/notes', jsonPost({ content, name }));
    await refreshNotes();
    renderJot();
    toast('已记一条小记');
  } catch (err) {
    toast(`保存失败：${err.message}`, true);
  }
}

function renderJot() {
  const body = el.drawerBody;
  body.textContent = '';

  const box = document.createElement('div');
  box.className = 'jot-input-wrap';
  const ta = document.createElement('textarea');
  ta.className = 'jot-input';
  ta.rows = 2;
  ta.placeholder = '随手记一条…（回车保存，Shift+回车 换行）';
  ta.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      const val = ta.value;
      saveJot(val);
    }
  });
  const hint = document.createElement('div');
  hint.className = 'jot-hint';
  hint.textContent = '回车保存 · 自动按时间命名';
  box.append(ta, hint);
  body.appendChild(box);

  const notes = state.notes
    .filter((n) => (n.folder || noteParent(n.id)) === JOT_FOLDER)
    .sort((a, b) => b.mtime - a.mtime);

  if (!notes.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '还没有小记，在上面输入第一条吧。';
    body.appendChild(empty);
    return;
  }
  for (const n of notes) body.appendChild(jotRow(n));
  ta.focus();
}

function renderRecent() {
  const body = el.drawerBody;
  body.textContent = '';
  const notes = [...state.notes].sort((a, b) => b.mtime - a.mtime).slice(0, 30);
  if (!notes.length) {
    body.innerHTML = '<div class="drawer-empty">还没有笔记。</div>';
    return;
  }
  const now = Date.now();
  const todayStr = new Date().toDateString();
  const yesterdayStr = new Date(now - 86400000).toDateString();
  const buckets = { today: [], yesterday: [], week: [], older: [] };
  for (const n of notes) {
    const d = new Date(n.mtime).toDateString();
    if (d === todayStr) buckets.today.push(n);
    else if (d === yesterdayStr) buckets.yesterday.push(n);
    else if (now - n.mtime < 7 * 86400000) buckets.week.push(n);
    else buckets.older.push(n);
  }
  const labels = [['今天', buckets.today], ['昨天', buckets.yesterday], ['近 7 天', buckets.week], ['更早', buckets.older]];
  for (const [label, list] of labels) {
    if (!list.length) continue;
    const head = document.createElement('div');
    head.className = 'drawer-group';
    head.textContent = label;
    body.appendChild(head);
    for (const n of list) body.appendChild(drawerNoteRow(n, { star: true }));
  }
}

function renderStars() {
  const body = el.drawerBody;
  body.textContent = '';
  const notes = state.notes.filter((n) => isStarred(n.id)).sort((a, b) => b.mtime - a.mtime);
  if (!notes.length) {
    body.innerHTML = '<div class="drawer-empty">还没有收藏。点笔记行上的 ☆ 即可收藏。</div>';
    return;
  }
  for (const n of notes) body.appendChild(drawerNoteRow(n, { star: true }));
}

function renderTemplates() {
  const body = el.drawerBody;
  body.textContent = '';
  const tip = document.createElement('div');
  tip.className = 'drawer-group';
  tip.textContent = '内置骨架：「新建」按模板开一篇，「插入」追加到当前笔记光标处。';
  body.appendChild(tip);
  for (const tpl of NOTE_TEMPLATES) {
    const row = document.createElement('div');
    row.className = 'tpl-row';
    const info = document.createElement('div');
    info.className = 'tpl-info';
    const nm = document.createElement('div');
    nm.className = 'tpl-name';
    nm.textContent = tpl.name;
    const ds = document.createElement('div');
    ds.className = 'tpl-desc';
    ds.textContent = tpl.desc;
    info.append(nm, ds);
    const acts = document.createElement('div');
    acts.className = 'tpl-acts';
    const bNew = document.createElement('button');
    bNew.className = 'tpl-btn';
    bNew.textContent = '新建';
    bNew.addEventListener('click', () => createNoteFromTemplate(tpl));
    const bIns = document.createElement('button');
    bIns.className = 'tpl-btn';
    bIns.textContent = '插入';
    bIns.addEventListener('click', () => insertTemplate(tpl));
    acts.append(bNew, bIns);
    row.append(info, acts);
    body.appendChild(row);
  }
}

/* ---------- 相关笔记：共同标签 + 双向双链 + 同分类 / 标题相近 ---------- */

const WIKI_FRONT_RE = /\[\[([^\]\n]+)\]\]/g;

function extractOutLinks(text) {
  const set = new Set();
  if (!text) return set;
  const lines = text.split('\n');
  let inCode = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const clean = line.replace(/`[^`]*`/g, ' ');
    WIKI_FRONT_RE.lastIndex = 0;
    let m;
    while ((m = WIKI_FRONT_RE.exec(clean))) set.add(m[1].trim());
  }
  return set;
}

async function renderRelated() {
  const body = el.drawerBody;
  body.textContent = '';
  const id = state.currentId;
  const cur = state.notes.find((n) => n.id === id);
  if (!cur) {
    body.innerHTML = '<div class="drawer-empty">先打开一篇笔记</div>';
    return;
  }

  let backlinkIds = new Set();
  try {
    const data = await api(`/api/backlinks?id=${encodeURIComponent(id)}`);
    backlinkIds = new Set((data.items || []).map((x) => x.id));
  } catch { /* 反向链接失败不影响标签 / 双链打分 */ }

  const outLinks = extractOutLinks(el.editor ? el.editor.value : '');
  const curTags = new Set(cur.tags || []);
  const curBase = noteBase(id);
  const curFolder = cur.folder || noteParent(id);

  const scored = new Map();
  const bump = (nid, score, reason) => {
    const s = scored.get(nid) || { score: 0, reasons: [] };
    s.score += score;
    if (!s.reasons.includes(reason)) s.reasons.push(reason);
    scored.set(nid, s);
  };

  for (const n of state.notes) {
    if (n.id === id) continue;
    const base = noteBase(n.id);
    const shared = (n.tags || []).filter((t) => curTags.has(t));
    if (shared.length) bump(n.id, 2 * shared.length, `共同标签 ${shared.join('、')}`);
    if (outLinks.has(n.id) || outLinks.has(base)) bump(n.id, 3, '本文引用');
    if (backlinkIds.has(n.id)) bump(n.id, 3, '引用本文');
    if ((n.folder || noteParent(n.id)) === curFolder) bump(n.id, 1, '同一分类');
    if (curBase && base !== curBase && (base.includes(curBase) || curBase.includes(base))) bump(n.id, 1, '标题相近');
  }

  const list = [...scored.entries()].filter(([, s]) => s.score > 0)
    .sort((a, b) => b[1].score - a[1].score).slice(0, 8);

  const head = document.createElement('div');
  head.className = 'drawer-group';
  head.textContent = list.length ? `与这篇相关的 ${list.length} 篇` : '暂无明显相关笔记';
  body.appendChild(head);

  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '按共同标签、双向双链、同分类等维度推荐；多写标签和 [[双链]] 即可出现。';
    body.appendChild(empty);
    return;
  }

  for (const [nid, s] of list) {
    const n = state.notes.find((x) => x.id === nid);
    if (!n) continue;
    const row = document.createElement('div');
    row.className = 'drawer-note-row';
    const main = document.createElement('div');
    main.className = 'dnr-main';
    const title = document.createElement('div');
    title.className = 'dnr-title';
    title.textContent = noteBase(n.id);
    const meta = document.createElement('div');
    meta.className = 'dnr-meta';
    meta.textContent = s.reasons.join(' · ');
    main.append(title, meta);
    row.appendChild(main);
    row.addEventListener('click', () => { closeDrawer(); openNote(n.id, { focus: true }); });
    body.appendChild(row);
  }
}

/* ---------- 关系图谱：原生 SVG 力导向布局，点节点直达 ---------- */

const SVG_NS = 'http://www.w3.org/2000/svg';

async function renderGraph() {
  const body = el.drawerBody;
  body.textContent = '';
  body.classList.add('graph-mode');

  let data;
  try {
    data = await api('/api/graph');
  } catch (err) {
    body.innerHTML = `<div class="drawer-empty">图谱读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  const { nodes, edges } = data;
  if (!nodes || !nodes.length) {
    body.innerHTML = '<div class="drawer-empty">还没有笔记。</div>';
    return;
  }

  const W = Math.max(320, body.clientWidth || 360);
  const H = Math.max(360, body.clientHeight || 480);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'graph-svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  body.appendChild(svg);

  const deg = new Map();
  const adj = new Map();
  for (const n of nodes) { deg.set(n.id, 0); adj.set(n.id, new Set()); }
  const liveEdges = [];
  for (const e of edges) {
    if (!deg.has(e.source) || !deg.has(e.target)) continue;
    deg.set(e.source, deg.get(e.source) + 1);
    deg.set(e.target, deg.get(e.target) + 1);
    adj.get(e.source).add(e.target);
    adj.get(e.target).add(e.source);
    liveEdges.push(e);
  }

  const currentId = state.currentId;
  const neighbors = currentId && adj.has(currentId) ? adj.get(currentId) : new Set();

  // 初始环形分布
  const pos = new Map();
  const cx = W / 2, cy = H / 2;
  const R = Math.max(80, Math.min(W, H) / 2 - 46);
  nodes.forEach((n, i) => {
    const a = (i / nodes.length) * 2 * Math.PI - Math.PI / 2;
    pos.set(n.id, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
  });

  // 简单力导向松弛：节点间斥力 + 双链弹簧
  const SPRING = 110, REP = 2400;
  for (let iter = 0; iter < 60; iter += 1) {
    const disp = new Map(nodes.map((n) => [n.id, { x: 0, y: 0 }]));
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = pos.get(nodes[i].id), b = pos.get(nodes[j].id);
        let dx = a.x - b.x, dy = a.y - b.y;
        let d = Math.hypot(dx, dy) || 0.01;
        const f = REP / (d * d);
        dx /= d; dy /= d;
        disp.get(nodes[i].id).x += dx * f; disp.get(nodes[i].id).y += dy * f;
        disp.get(nodes[j].id).x -= dx * f; disp.get(nodes[j].id).y -= dy * f;
      }
    }
    for (const e of liveEdges) {
      const a = pos.get(e.source), b = pos.get(e.target);
      let dx = a.x - b.x, dy = a.y - b.y;
      let d = Math.hypot(dx, dy) || 0.01;
      const f = (d - SPRING) / d;
      dx *= f; dy *= f;
      disp.get(e.source).x -= dx; disp.get(e.source).y -= dy;
      disp.get(e.target).x += dx; disp.get(e.target).y += dy;
    }
    for (const n of nodes) {
      const p = pos.get(n.id), d = disp.get(n.id);
      p.x = clampNum(p.x + d.x * 0.15, 22, W - 22);
      p.y = clampNum(p.y + d.y * 0.15, 22, H - 22);
    }
  }

  const radius = (id) => 4.5 + Math.min(7, (deg.get(id) || 0) * 0.9);

  function draw() {
    svg.textContent = '';
    // 边
    for (const e of liveEdges) {
      const a = pos.get(e.source), b = pos.get(e.target);
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
      line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
      const hot = currentId && (e.source === currentId || e.target === currentId);
      line.setAttribute('class', 'graph-edge' + (hot ? ' hot' : ''));
      svg.appendChild(line);
    }
    // 节点 + 标签
    for (const n of nodes) {
      const p = pos.get(n.id);
      const isCur = n.id === currentId;
      const isNeighbor = neighbors.has(n.id);
      const dim = currentId && neighbors.size > 0 && !isCur && !isNeighbor;
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'graph-node' + (isCur ? ' current' : '') + (dim ? ' dim' : ''));
      g.dataset.id = n.id;

      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', p.x); c.setAttribute('cy', p.y);
      c.setAttribute('r', radius(n.id));
      c.dataset.id = n.id;
      g.appendChild(c);

      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('x', p.x); t.setAttribute('y', p.y + radius(n.id) + 11);
      t.setAttribute('text-anchor', 'middle');
      t.textContent = n.base;
      g.appendChild(t);

      g.addEventListener('click', () => { closeDrawer(); openNote(n.id, { focus: true }); });
      svg.appendChild(g);
    }
  }
  draw();

  // 拖拽节点
  let dragging = null;
  svg.addEventListener('pointerdown', (ev) => {
    const hit = ev.target.closest('[data-id]');
    if (!hit) return;
    dragging = hit.dataset.id;
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    const box = svg.getBoundingClientRect();
    const scaleX = W / (box.width || W);
    const scaleY = H / (box.height || H);
    const p = pos.get(dragging);
    p.x = clampNum((ev.clientX - box.left) * scaleX, 22, W - 22);
    p.y = clampNum((ev.clientY - box.top) * scaleY, 22, H - 22);
    draw();
  });
  svg.addEventListener('pointerup', () => { dragging = null; });
  svg.addEventListener('pointercancel', () => { dragging = null; });

  // 图例 / 统计
  const note = document.createElement('div');
  note.className = 'drawer-group';
  note.textContent = `${nodes.length} 篇 · ${liveEdges.length} 条双链 · 拖动节点可调整布局，点击进入笔记`;
  body.appendChild(note);
}

/* ---------- 表情面板：常用 emoji 分组，点选内联插入 ---------- */

const EMOJI_GROUPS = [
  { name: '笑脸情绪', list: ['😀','😃','😄','😁','😆','😅','😂','🙂','😉','😊','😇','🥰','😍','🥳','😘','😜','🤪','😋','😛','😝','😎','🤓','🤔','🫡','😐','😑','😶','😴','😷','🥺','😢','😭','😤','😠','😡','🥶','🥵','😱','😨','😰','😩','🫠','🤯','😬','🙄','😏','😒'] },
  { name: '手势', list: ['👍','👎','👌','✌️','🤞','🤟','🤙','👋','🤚','🖐','✋','🤛','🤜','👏','🙌','🤝','🙏','💪','🫶','👊','✊'] },
  { name: '动物', list: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦋','🐝','🐌','🐢','🐍','🐙','🦀','🐟','🐠'] },
  { name: '食物饮品', list: ['🍎','🍊','🍋','🍉','🍇','🍓','🍒','🍑','🍍','🥝','🍅','🥑','🍆','🥕','🌽','🥔','🍞','🧀','🥩','🍖','🍗','🍔','🍟','🍕','🌭','🥪','🍜','🍝','🍣','🍰','🍩','🍪','☕','🧃','🍺','🍷'] },
  { name: '活动物品', list: ['⚽','🏀','🎾','⚾','🏈','🎱','🎯','🎲','🎮','🎹','🎸','🎺','📚','✏️','📝','📌','📎','📷','💻','📱','⌚','🔔','⭐','🌟','💡','🔥','🎁','🏆','🥇','🚀','✈️','🚗','⛰️','🌊','⚡'] },
  { name: '爱心符号', list: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💯','✅','❌','❓','❕','⚠️','✔️','➕','➖','🔝','➡️','⬅️','⬆️','⬇️','↔️','🔄','🔍','🔗','🔒','🔑','📅','📈','📉','🗒️'] },
];

const RECENT_EMOJI_MAX = 12;
function loadRecentEmoji() {
  try { return JSON.parse(localStorage.getItem(LS.recentEmoji) || '[]'); } catch { return []; }
}
function pushRecentEmoji(ch) {
  const list = [ch, ...loadRecentEmoji().filter((e) => e !== ch)].slice(0, RECENT_EMOJI_MAX);
  localStorage.setItem(LS.recentEmoji, JSON.stringify(list));
}

function renderEmoji() {
  const body = el.drawerBody;
  body.textContent = '';

  const recent = loadRecentEmoji();
  if (recent.length) {
    const head = document.createElement('div');
    head.className = 'drawer-group';
    head.textContent = '最近使用';
    const grid = document.createElement('div');
    grid.className = 'emoji-grid';
    recent.forEach((ch) => grid.appendChild(emojiButton(ch)));
    body.append(head, grid);
  }

  for (const group of EMOJI_GROUPS) {
    const head = document.createElement('div');
    head.className = 'drawer-group';
    head.textContent = group.name;
    body.appendChild(head);
    const grid = document.createElement('div');
    grid.className = 'emoji-grid';
    for (const ch of group.list) grid.appendChild(emojiButton(ch));
    body.appendChild(grid);
  }
}

function emojiButton(ch) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'emoji-btn';
  btn.textContent = ch;
  btn.title = ch;
  btn.addEventListener('mousedown', (ev) => ev.preventDefault());
  btn.addEventListener('click', () => { pushRecentEmoji(ch); insertInline(ch); renderEmoji(); });
  return btn;
}

function renderTagsDrawer() {  const body = el.drawerBody;
  body.textContent = '';
  const tags = [...state.tags].sort((a, b) => b.count - a.count);
  if (!tags.length) {
    body.innerHTML = '<div class="drawer-empty">还没有标签。在笔记里写 #标签 即可生成。</div>';
    return;
  }
  const active = (state.activeTag || '').toLowerCase();
  for (const t of tags) {
    const row = document.createElement('div');
    row.className = 'stat-row clickable' + (t.tag.toLowerCase() === active ? ' active' : '');
    const name = document.createElement('span');
    name.className = 'stat-row-name';
    name.textContent = `#${t.tag}`;
    const num = document.createElement('span');
    num.className = 'stat-row-num';
    num.textContent = `${t.count} 篇`;
    row.append(name, num);
    row.addEventListener('click', () => {
      state.activeTag = state.activeTag === t.tag ? '' : t.tag;
      renderTags();
      renderList();
      closeDrawer();
    });
    body.appendChild(row);
  }
}

async function renderStats() {
  const body = el.drawerBody;
  body.textContent = '';
  const notes = state.notes;
  const totalChars = notes.reduce((s, n) => s + (n.size || 0), 0);
  const now = Date.now();
  const week = notes.filter((n) => now - n.mtime < 7 * 86400000).length;

  let asset = { assetFiles: 0, assetBytes: 0 };
  try {
    asset = await api('/api/stats');
  } catch { /* 附件统计失败不影响笔记维度 */ }

  const grid = document.createElement('div');
  grid.className = 'stat-grid';
  const cards = [
    ['笔记', `${notes.length} 篇`],
    ['总字数', fmtChars(totalChars)],
    ['近 7 天修改', `${week} 篇`],
    ['附件', `${asset.assetFiles} 个 · ${fmtBytes(asset.assetBytes)}`],
  ];
  for (const [k, v] of cards) {
    const c = document.createElement('div');
    c.className = 'stat-card';
    const val = document.createElement('div');
    val.className = 'stat-value';
    val.textContent = v;
    const lab = document.createElement('div');
    lab.className = 'stat-label';
    lab.textContent = k;
    c.append(val, lab);
    grid.appendChild(c);
  }
  body.appendChild(grid);

  const backupRow = document.createElement('div');
  backupRow.className = 'stat-row clickable';
  const bName = document.createElement('span');
  bName.className = 'stat-row-name';
  bName.textContent = '上次备份';
  const bNum = document.createElement('span');
  bNum.className = 'stat-row-num';
  bNum.textContent = fmtBackupAge(lastBackupAt());
  backupRow.append(bName, bNum);
  backupRow.title = '点击立即整库备份（zip）';
  backupRow.addEventListener('click', downloadBackup);
  body.appendChild(backupRow);

  const byFolder = new Map();
  for (const n of notes) {
    const f = n.folder || '根目录';
    byFolder.set(f, (byFolder.get(f) || 0) + 1);
  }
  const top = [...byFolder.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (top.length) {
    const head = document.createElement('div');
    head.className = 'drawer-group';
    head.textContent = '最活跃分类';
    body.appendChild(head);
    for (const [f, c] of top) {
      const row = document.createElement('div');
      row.className = 'stat-row';
      const name = document.createElement('span');
      name.className = 'stat-row-name';
      name.textContent = f;
      const num = document.createElement('span');
      num.className = 'stat-row-num';
      num.textContent = `${c} 篇`;
      row.append(name, num);
      body.appendChild(row);
    }
  }
}

async function renderTrash() {
  el.drawerBody.innerHTML = '<div class="drawer-empty">读取中…</div>';
  let items = [];
  try {
    items = await api('/api/trash');
  } catch (err) {
    el.drawerBody.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  el.drawerBody.textContent = '';
  if (!items.length) {
    el.drawerBody.innerHTML = '<div class="drawer-empty">回收站是空的。</div>';
    return;
  }
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'trash-row';

    const info = document.createElement('div');
    info.className = 'trash-info';
    const name = document.createElement('div');
    name.className = 'trash-name';
    name.textContent = item.id;
    const meta = document.createElement('div');
    meta.className = 'trash-meta';
    meta.textContent = fmtTime(item.time);
    info.append(name, meta);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'restore-btn';
    btn.textContent = '恢复';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await api('/api/trash/restore', jsonPost({ file: item.file }));
        await refreshNotes();
        await openNote(res.id);
        toast(`已恢复《${res.id}》`);
        renderTrash();
      } catch (err) {
        btn.disabled = false;
        toast(`恢复失败：${err.message}`, true);
      }
    });

    row.append(info, btn);
    el.drawerBody.appendChild(row);
  }
}

/* ================================================================
 *  附件清理：未被任何现存 / 回收站笔记引用的孤儿文件
 * ================================================================ */
const ASSET_IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
let assetsShowAll = false;   // 附件抽屉：是否连"正在被引用"的一起列出

async function renderAssets() {
  el.drawerBody.innerHTML = '<div class="drawer-empty">读取中…</div>';
  let data;
  try {
    data = await api('/api/assets/orphans' + (assetsShowAll ? '?all=1' : ''));
  } catch (err) {
    el.drawerBody.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  el.drawerBody.textContent = '';
  const items = data.items || [];

  const bar = document.createElement('div');
  bar.className = 'asset-bar';
  const checkAll = document.createElement('input');
  checkAll.type = 'checkbox';
  const barLabel = document.createElement('span');
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'restore-btn';
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'ghost-btn asset-all';
  allBtn.textContent = assetsShowAll ? '只看未引用' : '显示全部附件';

  function refreshBar() {
    const boxes = [...el.drawerBody.querySelectorAll('.asset-check:not(:disabled)')];
    const checked = boxes.filter((c) => c.checked);
    const free = items.filter((i) => !i.refs).length;
    barLabel.textContent = items.length
      ? `${items.length} 个附件 · ${free} 个未被引用 · 共 ${fmtBytes(data.totalBytes)}`
      : 'assets 里还没有附件';
    delBtn.textContent = `删除选中（${checked.length}）`;
    delBtn.disabled = !checked.length;
    checkAll.checked = boxes.length > 0 && checked.length === boxes.length;
  }

  checkAll.addEventListener('change', () => {
    el.drawerBody.querySelectorAll('.asset-check').forEach((c) => {
      if (!c.disabled) c.checked = checkAll.checked;
    });
    refreshBar();
  });
  allBtn.addEventListener('click', () => {
    assetsShowAll = !assetsShowAll;
    renderAssets();
  });
  delBtn.addEventListener('click', async () => {
    const names = [...el.drawerBody.querySelectorAll('.asset-check:checked')].map((c) => c.value);
    if (!names.length) return;
    if (!window.confirm(`确定永久删除选中的 ${names.length} 个附件吗？\n这些文件未被任何笔记引用，删除后不进回收站、无法找回。`)) return;
    delBtn.disabled = true;
    try {
      const res = await api('/api/assets/orphans/delete', jsonPost({ names }));
      toast(`已删除 ${res.deleted} 个附件，释放 ${fmtBytes(res.freedBytes)}`);
      await loadAssetInventory();
      renderAssets();
    } catch (err) {
      delBtn.disabled = false;
      toast(`删除失败：${err.message}`, true);
    }
  });

  bar.append(checkAll, barLabel, delBtn, allBtn);
  el.drawerBody.appendChild(bar);

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = assetsShowAll ? 'assets 里还没有附件。' : '附件都在被引用，没有孤儿文件。';
    el.drawerBody.appendChild(empty);
    refreshBar();
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'asset-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'asset-check';
    box.value = item.name;
    box.disabled = !!item.refs;     // 被引用的不能删
    box.addEventListener('change', refreshBar);

    const info = document.createElement('div');
    info.className = 'trash-info';
    const name = document.createElement('div');
    name.className = 'trash-name';
    name.textContent = item.name;
    const meta = document.createElement('div');
    meta.className = 'trash-meta';
    meta.textContent = `${fmtBytes(item.size)} · ${fmtTime(item.mtime)} · `
      + (item.refs ? `被 ${item.refs} 篇引用` : '未被引用');
    info.append(name, meta);

    if (ASSET_IMG_EXT.test(item.name)) {
      name.style.cursor = 'pointer';
      name.title = '点击新窗口预览';
      name.addEventListener('click', () => window.open(`/assets/${encodeURIComponent(item.name)}`, '_blank'));
    }

    const rn = document.createElement('button');
    rn.type = 'button';
    rn.className = 'ghost-btn asset-rename';
    rn.textContent = '改名';
    rn.addEventListener('click', async () => {
      const extMatch = /\.[A-Za-z0-9]+$/.exec(item.name);
      const ext = extMatch ? extMatch[0] : '';
      const base = ext ? item.name.slice(0, -ext.length) : item.name;
      const answer = window.prompt(`改成什么名字？（扩展名 ${ext || '无'} 会保留）`, base);
      if (answer === null) return;
      const to = answer.trim();
      if (!to || to === base) return;
      rn.disabled = true;
      try {
        // 先把编辑器里未落盘的内容写下去，否则服务端替换的是磁盘旧内容，回头一保存又被覆盖
        await flushSave();
        const res = await api('/api/assets/rename', jsonPost({ name: item.name, to }));
        const hitCurrent = state.currentId && (res.replaced || []).includes(state.currentId);
        toast(`已改名为 ${res.name}，更新了 ${(res.replaced || []).length} 篇笔记引用`);
        await refreshNotes();
        await loadAssetInventory();
        if (hitCurrent) await openNote(state.currentId);
        renderAssets();
      } catch (err) {
        rn.disabled = false;
        toast(`改名失败：${err.message}`, true);
      }
    });

    row.append(box, info, rn);
    el.drawerBody.appendChild(row);
  }
  refreshBar();
}

/* ================================================================
 *  导出
 * ================================================================ */

const EXPORT_CSS = `
  body { margin: 0; padding: 48px 32px; background: #fff; color: #24242a;
    font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 15px; line-height: 1.75; }
  article { max-width: 780px; margin: 0 auto; }
  h1, h2, h3, h4, h5, h6 { margin: 1.5em 0 .6em; line-height: 1.35; font-weight: 650; }
  h1 { font-size: 1.75em; padding-bottom: .25em; border-bottom: 1px solid #e3e3e6; }
  h2 { font-size: 1.42em; } h3 { font-size: 1.2em; }
  p { margin: .8em 0; }
  a { color: #6d5ce7; }
  code { padding: 2px 5px; border-radius: 4px; background: #f2f2f5; font-family: Consolas, monospace; font-size: .9em; }
  pre { padding: 14px 16px; border-radius: 8px; background: #f6f6f8; border: 1px solid #e6e6ea; overflow-x: auto; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 1em 0; padding: 4px 0 4px 14px; border-left: 3px solid #6d5ce7; color: #61616b; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; }
  th, td { border: 1px solid #dcdce2; padding: 7px 12px; }
  thead th { background: #f6f6f8; }
  hr { margin: 1.7em 0; border: none; border-top: 1px solid #dcdce2; }
  mark { background: rgba(255, 214, 0, .35); padding: 1px 3px; border-radius: 3px; }
  .callout { margin: 1em 0; padding: 11px 14px 12px; border: 1px solid; border-radius: 10px; }
  .callout-head { display: flex; align-items: center; gap: 7px; font-weight: 600; }
  .callout-body { margin-top: 6px; }
  .callout-info { background: rgba(76,141,255,.10); border-color: rgba(76,141,255,.32); }
  .callout-tip { background: rgba(139,123,247,.12); border-color: rgba(139,123,247,.34); }
  .callout-success { background: rgba(47,163,107,.12); border-color: rgba(47,163,107,.34); }
  .callout-warning { background: rgba(217,149,22,.13); border-color: rgba(217,149,22,.36); }
  .callout-danger { background: rgba(224,82,82,.12); border-color: rgba(224,82,82,.36); }
  .task-item { list-style: none; margin-left: -1.4em; }
  .task-label { display: flex; gap: 8px; align-items: flex-start; }
  .task-check { margin-top: 3px; }
  .task-item.done .task-text { color: #9b9ba4; text-decoration: line-through; }
  .code-block { margin: 1em 0; border: 1px solid #e6e6ea; border-radius: 9px; overflow: hidden; }
  .code-head { display: flex; justify-content: space-between; padding: 5px 12px; background: #f6f6f8;
    border-bottom: 1px solid #e6e6ea; font-size: 11.5px; color: #9b9ba4; }
  .hljs-comment, .hljs-quote { color: #8b949e; font-style: italic; }
  .hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-doctag, .hljs-template-tag { color: #cf222e; }
  .hljs-string, .hljs-regexp, .hljs-meta .hljs-string, .hljs-char.escape_ { color: #0a6b20; }
  .hljs-number, .hljs-symbol, .hljs-bullet { color: #0550ae; }
  .hljs-title, .hljs-title.function_, .hljs-function .hljs-title { color: #6639ba; }
  .hljs-built_in, .hljs-type, .hljs-class .hljs-title, .hljs-title.class_, .hljs-section { color: #0550ae; }
  .hljs-attr, .hljs-attribute, .hljs-property, .hljs-variable, .hljs-template-variable,
  .hljs-params, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id { color: #953800; }
  .hljs-meta, .hljs-meta .hljs-keyword { color: #0a6b20; }
  .hljs-tag { color: #9b9ba4; } .hljs-name { color: #116329; }
  .hljs-subst, .hljs-punctuation, .hljs-operator { color: #61616b; }
  .cal-cell { display: flex; flex-direction: column; min-height: 92px; padding: 5px 6px 6px; border-radius: 7px; font-size: 13px; }
  .cal-day { display: block; width: 22px; height: 22px; margin: 0 auto; line-height: 22px; text-align: center; border-radius: 50%; font-size: 13px; color: #61616b; }
  .cal-cell.today .cal-day { background: #6d5ce7; color: #fff; font-weight: 600; }
  .cal-events { display: flex; flex-direction: column; gap: 3px; margin-top: 4px; overflow: hidden; }
  .cal-event { position: relative; padding: 1px 4px 1px 8px; border-radius: 4px; background: #f0f0f4;
    font-size: 11.5px; line-height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cal-event b { font-weight: 600; margin-right: 4px; color: #61616b; }
  .cal-event::before { content: ''; position: absolute; left: 0; top: 2px; bottom: 2px; width: 3px; border-radius: 2px; }
  .cal-event.c-purple::before { background: #7c6cf0; }
  .cal-event.c-blue::before { background: #4a8df0; }
  .cal-event.c-green::before { background: #2bb67f; }
  .cal-event.c-orange::before { background: #e8933a; }
  .cal-event.c-red::before { background: #e86058; }
  .cal-more { text-align: center; font-size: 11px; color: #9b9ba4; }
  .cal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .cal-title { font-size: 15px; font-weight: 600; }
  .cal-nav { width: 30px; height: 30px; padding: 0; border: 1px solid #e2e2e7; border-radius: 7px; background: transparent; color: #9b9ba4; }
  .cal-weekdays span { padding: 4px 0; text-align: center; font-size: 12.5px; font-weight: 500; color: #9b9ba4; }
  .cal-foot { margin-top: 10px; padding-top: 8px; border-top: 1px solid #ebebf0; font-size: 11.5px; color: #9b9ba4; text-align: center; }
  .cal-grid, .cal-weekdays { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; }
  .calendar-card { max-width: 920px; padding: 16px 18px 12px; border: 1px solid #dcdce2; border-radius: 12px; }
  .mermaid-block .mermaid { padding: 14px 16px; text-align: center; overflow-x: auto; background: #fafafa; }
  .mermaid-block .mermaid svg { max-width: 100%; height: auto; }
  .wiki-link { color: #6d5ce7; text-decoration: none; }
  img { max-width: 100%; border-radius: 8px; }
  .toc { margin: 1em 0; padding: 10px 14px 12px; border: 1px solid #e6e6ea; border-radius: 10px; background: #fafafa; }
  .toc-head { margin-bottom: 6px; font-size: 12px; font-weight: 600; color: #61616b; }
  .toc-item { display: block; padding: 2px 0; font-size: 13px; color: #61616b; text-decoration: none; }
  .toc-item.lv1 { font-weight: 600; color: #24242a; }
  .toc-item.lv3, .toc-item.lv4, .toc-item.lv5, .toc-item.lv6 { padding-left: 14px; }
  .cols-block { display: grid; gap: 14px; margin: 1em 0; align-items: start; }
  .cols-cell { min-width: 0; padding: 10px 12px; border: 1px dashed #e0e0e6; border-radius: 10px; }
  .grid-block { display: grid; gap: 10px; margin: 1em 0; }
  .grid-item { margin: 0; border: 1px solid #e6e6ea; border-radius: 9px; overflow: hidden; background: #fff; }
  .grid-item img { display: block; width: 100%; margin: 0; border-radius: 0; }
  .grid-item figcaption { padding: 6px 9px; font-size: 12px; color: #9b9ba4; border-top: 1px solid #eeeef2; }
  .timeline-block, .steps-block { margin: 1em 0; padding: 0; list-style: none; }
  .tl-item { display: flex; gap: 12px; padding-bottom: 14px; }
  .tl-mark { position: relative; flex: none; width: 18px; display: flex; justify-content: center; }
  .tl-mark::after { content: ''; position: absolute; top: 16px; bottom: -14px; left: 50%; width: 1px; background: #e0e0e6; }
  .tl-item:last-child .tl-mark::after { display: none; }
  .tl-dot { width: 9px; height: 9px; margin-top: 6px; border-radius: 50%; background: #6d5ce7; }
  .steps-block .tl-dot { width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; background: #efecfd; color: #6d5ce7;
    font-size: 11.5px; line-height: 18px; text-align: center; font-weight: 600; }
  .tl-body { min-width: 0; flex: 1 1 auto; }
  .tl-when { display: inline-block; margin-bottom: 3px; padding: 1px 7px; border-radius: 5px; background: #f2f2f5; font-size: 11.5px; color: #9b9ba4; }
  .tl-title { font-size: 13.5px; font-weight: 600; }
  .tl-desc { margin-top: 2px; font-size: 12.5px; color: #61616b; line-height: 1.7; }
  .link-card { display: flex; align-items: center; gap: 10px; margin: 1em 0; padding: 10px 13px;
    border: 1px solid #e6e6ea; border-radius: 10px; background: #fafafa; text-decoration: none; }
  .link-icon { flex: none; font-size: 16px; }
  .link-main { min-width: 0; flex: 1 1 auto; }
  .link-title { font-size: 13px; color: #24242a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .link-desc { font-size: 11.5px; color: #9b9ba4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .link-go { flex: none; color: #9b9ba4; }
  .file-card { display: flex; align-items: center; gap: 10px; margin: .7em 0; padding: 9px 12px;
    border: 1px solid #e6e6ea; border-radius: 9px; background: #fafafa; text-decoration: none; }
  .file-icon { font-size: 16px; }
  .file-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; }
  .file-name { font-size: 12.5px; color: #24242a; }
  .file-path { font-size: 11px; color: #9b9ba4; }
  .file-dl { flex: none; padding: 2px 8px; border-radius: 6px; background: #f2f2f5; font-size: 11.5px; color: #61616b; }
  .media-video { display: block; width: 100%; max-height: 420px; margin: 1em 0; border-radius: 9px; background: #000; }
  .media-audio { display: block; width: 100%; margin: 1em 0; }
  .pdf-card { margin: 1em 0; border: 1px solid #e6e6ea; border-radius: 9px; overflow: hidden; background: #fafafa; }
  .pdf-head { display: flex; align-items: center; gap: 10px; padding: 11px 13px; }
  .pdf-icon { flex: none; font-size: 20px; line-height: 1; }
  .pdf-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; }
  .pdf-name { font-size: 12.5px; color: #24242a; }
  .pdf-path { font-size: 11px; color: #9b9ba4; }
  .pdf-tag { flex: none; padding: 1px 7px; border-radius: 6px; background: #efecfd; color: #5b47c9; font-size: 10.5px; }
  .pdf-acts { display: flex; gap: 8px; padding: 0 13px 11px; }
  .pdf-btn { padding: 4px 11px; border: 1px solid #e6e6ea; border-radius: 6px; background: #fff; color: #61616b; font-size: 11.5px; text-decoration: none; }
  .badge { display: inline-block; padding: 0 7px; margin: 0 2px; border-radius: 20px; font-size: 11.5px; line-height: 19px; }
  .badge.b-purple { background: #efecfd; color: #5b47c9; }
  .badge.b-blue { background: #e6effd; color: #2f6dc9; }
  .badge.b-green { background: #e2f6ee; color: #1d8a5e; }
  .badge.b-orange { background: #fdf0e1; color: #b8722a; }
  .badge.b-red { background: #fdeaea; color: #c1494a; }
  .badge.b-gray { background: #f2f2f5; color: #9b9ba4; }
  .prog-row { display: inline-flex; align-items: center; gap: 7px; margin: 0 4px; }
  .prog { display: inline-block; width: 86px; height: 7px; border-radius: 4px; background: #eeeef2; overflow: hidden; }
  .prog i { display: block; height: 100%; border-radius: 4px; background: #6d5ce7; }
  .prog-label { font-size: 11.5px; color: #9b9ba4; }
  .fn-ref { font-size: 11px; vertical-align: super; line-height: 0; }
  .fn-ref a { color: #6d5ce7; text-decoration: none; }
  .footnotes { margin-top: 2em; padding-top: 10px; border-top: 1px solid #eeeef2; font-size: 12.5px; color: #61616b; }
  .fn-title { margin-bottom: 6px; font-size: 11.5px; color: #9b9ba4; }
  .footnotes ol { margin: 0; padding-left: 0; list-style: none; }
  .footnotes li { display: flex; gap: 7px; margin: 4px 0; line-height: 1.7; }
  .fn-key { flex: none; min-width: 15px; height: 17px; margin-top: 2px; border-radius: 4px; background: #f2f2f5;
    color: #9b9ba4; font-size: 11px; line-height: 17px; text-align: center; }
  .math-block { margin: 1em 0; padding: 8px 4px; overflow-x: auto; text-align: center; }
  .code-body { display: flex; align-items: stretch; }
  .code-block .code-body pre { flex: 1 1 auto; min-width: 0; }
  .code-block pre code { line-height: 20px; }
  .code-gutter { flex: none; padding: 12px 7px 12px 11px; border-right: 1px solid #eeeef2; background: #fafafa;
    font-family: Consolas, monospace; font-size: 11.5px; line-height: 20px; color: #b3b3bb; text-align: right; }
  .code-gutter span { display: block; }
`;

function bufToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** 把 KaTeX 的 CSS + 字体（base64）打包成一个字符串，导出 HTML 里有公式时才用 */
async function inlineKatexCss() {
  try {
    const cssText = await (await fetch('/vendor/katex/katex.min.css')).text();
    const names = Array.from(new Set(
      Array.from(cssText.matchAll(/url\(fonts\/([^)]+\.woff2)\)/g)).map((m) => m[1]),
    ));
    let out = cssText;
    await Promise.all(names.map(async (name) => {
      const res = await fetch(`/vendor/katex/fonts/${name}`);
      if (!res.ok) return;
      const b64 = bufToBase64(await res.arrayBuffer());
      out = out.split(`url(fonts/${name})`).join(`url(data:font/woff2;base64,${b64})`);
    }));
    return out;
  } catch {
    return '';
  }
}

/** 导出 HTML 时把本地 assets 图片转成 base64 内联，单文件拷走也不裂图；外链 / data: 保留原样 */
async function inlineImages(root) {
  const imgs = Array.from(root.querySelectorAll('img[src]'));
  await Promise.all(imgs.map(async (img) => {
    const src = img.getAttribute('src') || '';
    if (!/^\/assets\//i.test(src)) return;   // 仅内联本地 assets；http(s)/data:/blob 外链不动
    try {
      const resp = await fetch(src);
      if (!resp.ok) return;
      const type = resp.headers.get('content-type') || 'image/png';
      const b64 = bufToBase64(await resp.arrayBuffer());
      img.setAttribute('src', `data:${type};base64,${b64}`);
    } catch { /* 读不到就保留原路径 */ }
  }));
}

/** 导出当前笔记为原始 Markdown 文件（纯文本，不渲染） */
function exportMarkdown() {
  if (!state.currentId) { toast('当前没有打开的笔记', true); return; }
  const name = noteBase(state.currentId) || '未命名笔记';
  const blob = new Blob([el.editor.value], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('已导出 Markdown');
}

async function exportHtml() {
  const title = state.currentId || '未命名笔记';

  // 在一个隐藏容器里用「浅色主题」把流程图渲染成 SVG，导出文件在白底上才看得清
  let mermaidReset = false;
  const tmp = document.createElement('div');
  tmp.style.cssText = 'position:fixed;left:-99999px;top:0;width:900px;';
  tmp.innerHTML = mdToHtml(el.editor.value);

  if (window.mermaid && tmp.querySelector('.mermaid')) {
    document.body.appendChild(tmp);
    try {
      window.mermaid.initialize({
        startOnLoad: false,
        theme: 'default',
        securityLevel: 'strict',
        suppressErrors: true,
        fontFamily: '-apple-system, "Segoe UI", "Microsoft YaHei", sans-serif',
      });
      await window.mermaid.run({ nodes: Array.from(tmp.querySelectorAll('.mermaid')) });
    } catch { /* 画不出来就退回显示源码 */ }
    window.mermaidReady = false; // 让页面预览下次按当前主题重新初始化
    mermaidReset = true;
  }

  // 本地图片转 base64 内联，导出的单文件 HTML 拷走也不裂图（视频 / 音频 / PDF 体积大，保留原路径）
  await inlineImages(tmp);

  const body = tmp.innerHTML;
  tmp.remove();

  // 有公式就把 KaTeX 的样式和字体一起塞进导出文件，换台电脑打开也不变形
  let extraCss = '';
  if (body.includes('class="katex')) extraCss = await inlineKatexCss();

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}</style>
${extraCss ? `<style>${extraCss}</style>` : ''}
</head>
<body>
<article>
${body}
</article>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  if (mermaidReset) renderPreview(true);
  toast('已导出 HTML');
}

/** 整库备份：拉取服务端打包好的 zip（全部现存笔记 + 附件）并下载 */
const BACKUP_REMIND_DAYS = 7;
function lastBackupAt() {
  const v = Number(localStorage.getItem(LS.lastBackup));
  return Number.isFinite(v) && v > 0 ? v : 0;
}
function fmtBackupAge(ts) {
  if (!ts) return '从未备份';
  const days = (Date.now() - ts) / 86400000;
  if (days < 1) return '今天已备份';
  if (days < 30) return `上次备份 ${Math.floor(days)} 天前`;
  return `上次备份 ${(days / 30).toFixed(1)} 个月前`;
}
/** 启动时若超过阈值没备份，轻提醒一次（不打断操作） */
function checkBackupReminder() {
  const ts = lastBackupAt();
  if (!ts) return;
  if (Date.now() - ts > BACKUP_REMIND_DAYS * 86400000) {
    const days = Math.floor((Date.now() - ts) / 86400000);
    setTimeout(() => toast(`距上次备份已 ${days} 天，建议导出整库备份`), 1500);
  }
}

async function downloadBackup() {
  try {
    toast('正在打包整库备份…');
    const resp = await fetch('/api/backup');
    if (!resp.ok) {
      const e = await resp.json().catch(() => ({}));
      throw new Error(e.error || '备份失败');
    }
    const blob = await resp.blob();
    let fname = `notebook-backup-${new Date().toISOString().slice(0, 10)}.zip`;
    const disp = resp.headers.get('Content-Disposition') || '';
    const m = /filename\*=UTF-8''([^;]+)/i.exec(disp) || /filename="([^"]+)"/i.exec(disp);
    if (m) fname = decodeURIComponent(m[1]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    localStorage.setItem(LS.lastBackup, String(Date.now()));
    toast('已导出整库备份 zip');
  } catch (err) {
    toast(err.message || '备份失败', true);
  }
}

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

/* ================================================================
 *  计算器：纯本地四则运算（加减乘除 + 括号 + 一元负号）
 *  不 eval、不联网，算式只活在这个小面板里，不会写进笔记
 * ================================================================ */
(function initCalc() {
  const pop = document.getElementById('calc-pop');
  const btn = document.getElementById('btn-calc');
  const screen = document.getElementById('calc-screen');
  const result = document.getElementById('calc-result');
  const closeBtn = document.getElementById('calc-close');
  if (!pop || !btn || !screen || !result || !closeBtn) return;

  // 递归下降：加减 → 乘除 → 括号 / 一元正负 → 数字
  function evaluate(raw) {
    const s = String(raw || '')
      .replace(/[×＊]/g, '*').replace(/[÷∕]/g, '/').replace(/[−–—]/g, '-')
      .replace(/\s+/g, '');
    if (!s) return { ok: false, empty: true };
    let i = 0;
    const fail = (msg) => { throw new Error(msg); };
    function primary() {
      const c = s[i];
      if (c === '+') { i += 1; return primary(); }
      if (c === '-') { i += 1; return -primary(); }
      if (c === '(') {
        i += 1;
        const v = addSub();
        if (s[i] !== ')') fail('括号没闭合');
        i += 1;
        return v;
      }
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(i));
      if (!m) fail('这里应该是个数字');
      i += m[0].length;
      return parseFloat(m[0]);
    }
    function mulDiv() {
      let v = primary();
      while (s[i] === '*' || s[i] === '/') {
        const op = s[i];
        i += 1;
        const r = primary();
        if (op === '/') {
          if (r === 0) fail('不能除以 0');
          v /= r;
        } else {
          v *= r;
        }
      }
      return v;
    }
    function addSub() {
      let v = mulDiv();
      while (s[i] === '+' || s[i] === '-') {
        const op = s[i];
        i += 1;
        const r = mulDiv();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    try {
      const v = addSub();
      if (i < s.length) return { ok: false, error: '有多余符号' };
      if (!Number.isFinite(v)) return { ok: false, error: '结果超出范围' };
      return { ok: true, value: v };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // 收掉浮点尾巴：1.1 + 2.2 显示 3.3，而不是 3.3000000000000003
  function fmt(v) {
    const n = Number(v.toPrecision(12));
    return String(n);
  }

  let lastValue = null;   // 最近一次算出的数，给复制 / 插入用

  function refresh() {
    const r = evaluate(screen.value);
    lastValue = null;
    if (r.empty) {
      result.textContent = '';
      result.className = 'calc-result';
      return;
    }
    if (r.ok) {
      lastValue = r.value;
      result.textContent = '= ' + fmt(r.value);
      result.className = 'calc-result ok';
    } else {
      result.textContent = r.error;
      result.className = 'calc-result error';
    }
  }

  function insertKey(k) {
    const value = screen.value;
    const a = screen.selectionStart == null ? value.length : screen.selectionStart;
    const b = screen.selectionEnd == null ? a : screen.selectionEnd;
    screen.value = value.slice(0, a) + k + value.slice(b);
    const pos = a + k.length;
    screen.setSelectionRange(pos, pos);
    refresh();
  }

  function backspace() {
    const value = screen.value;
    const a = screen.selectionStart == null ? value.length : screen.selectionStart;
    const b = screen.selectionEnd == null ? a : screen.selectionEnd;
    if (a !== b) {
      screen.value = value.slice(0, a) + value.slice(b);
      screen.setSelectionRange(a, a);
    } else if (a > 0) {
      screen.value = value.slice(0, a - 1) + value.slice(a);
      screen.setSelectionRange(a - 1, a - 1);
    }
    refresh();
  }

  // 按 = 把算式换成一个数，方便接着往下算
  function commit() {
    const r = evaluate(screen.value);
    if (!r.ok) { refresh(); return; }
    screen.value = fmt(r.value);
    screen.setSelectionRange(screen.value.length, screen.value.length);
    refresh();
  }

  function openCalc() {
    pop.hidden = false;
    btn.classList.add('active');
    screen.focus();
    screen.select();
  }
  function closeCalc() {
    pop.hidden = true;
    btn.classList.remove('active');
  }

  btn.addEventListener('click', () => (pop.hidden ? openCalc() : closeCalc()));
  closeBtn.addEventListener('click', closeCalc);
  screen.addEventListener('input', refresh);
  screen.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
    else if (event.key === 'Escape') { event.preventDefault(); closeCalc(); }
  });
  for (const key of pop.querySelectorAll('.calc-key')) {
    key.addEventListener('click', () => {
      const k = key.dataset.k;
      if (k === 'C') { screen.value = ''; refresh(); }
      else if (k === 'B') backspace();
      else if (k === '=') commit();
      else insertKey(k);
      screen.focus();
    });
  }

  document.getElementById('calc-copy').addEventListener('click', async () => {
    const text = lastValue != null ? fmt(lastValue) : screen.value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(`已复制 ${text}`);
    } catch {
      toast('复制失败，请手动选中屏幕里的内容', true);
    }
  });

  document.getElementById('calc-insert').addEventListener('click', () => {
    const text = lastValue != null ? fmt(lastValue) : screen.value.trim();
    if (!text) { toast('还没有可插入的结果', true); return; }
    if (!state.currentId) { toast('先打开一篇笔记再插入', true); return; }
    const value = el.editor.value;
    const pos = el.editor.selectionStart == null ? value.length : el.editor.selectionStart;
    applyText(value.slice(0, pos) + text + value.slice(pos), pos + text.length);
    el.editor.focus();
    toast(`已插入 ${text}`);
  });

  document.addEventListener('click', (event) => {
    if (pop.hidden) return;
    if (event.target.closest('#calc-pop') || event.target.closest('#btn-calc')) return;
    closeCalc();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !pop.hidden) closeCalc();
  });
})();

/* ================================================================
 *  飘雪背景：canvas 粒子层。纯本地绘制（无图片、无第三方库），
 *  盖在界面上方但不吃任何点击；颜色跟三套主题走，别处不用改
 * ================================================================ */
const SNOW_KEY = 'nb_snow';

const snowState = {
  on: false,
  raf: 0,
  last: 0,
  tick: 0,
  flakes: [],
  w: 0,
  h: 0,
  dpr: 1,
  skyGrad: null,
  skyTheme: '',
  skyH: 0,
};

// rgba 三元组：flake = 雪花本体，sky = 那层很淡的冷空气
const SNOW_PALETTE = {
  dark: { flake: '255,255,255', sky: '120,165,230' },
  light: { flake: '126,146,176', sky: '150,196,236' },
  paper: { flake: '255,252,246', sky: '236,222,200' },
};

function snowEls() {
  return {
    canvas: document.getElementById('snow-canvas'),
    btn: document.getElementById('btn-snow'),
  };
}

function snowColors() {
  const theme = document.documentElement.dataset.theme || 'dark';
  return SNOW_PALETTE[theme] || SNOW_PALETTE.dark;
}

// depth 0 = 近处：大、亮、落得快；depth 1 = 远处：小、淡、落得慢
function snowSeed(anywhere) {
  const depth = Math.random();
  return {
    x: Math.random() * (snowState.w || window.innerWidth),
    y: anywhere ? Math.random() * (snowState.h || window.innerHeight) : -14,
    r: 1.15 + depth * 2.2,
    vy: (1.2 - depth * 0.8) * (0.7 + Math.random() * 0.55),
    amp: (0.5 + Math.random() * 1.1) * (1 - depth * 0.55),
    phase: Math.random() * Math.PI * 2,
    speed: 0.5 + Math.random() * 0.8,
    alpha: (0.9 - depth * 0.5) * (0.65 + Math.random() * 0.35),
  };
}

function snowLayout() {
  const { canvas } = snowEls();
  if (!canvas) return;
  snowState.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  snowState.w = window.innerWidth;
  snowState.h = window.innerHeight;
  canvas.width = Math.round(snowState.w * snowState.dpr);
  canvas.height = Math.round(snowState.h * snowState.dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(snowState.dpr, 0, 0, snowState.dpr, 0, 0);
  // 密度跟着窗口面积走：约每 14000 平方像素一片，最多 200 片
  const count = Math.min(200, Math.max(36, Math.round((snowState.w * snowState.h) / 14000)));
  snowState.flakes = Array.from({ length: count }, () => snowSeed(true));
  snowState.skyGrad = null;   // 尺寸变了，渐变要重建
}

// 那层"冷空气"渐变每帧都新建太浪费，按主题 + 高度缓存起来
function snowSky(ctx) {
  const theme = document.documentElement.dataset.theme || 'dark';
  if (snowState.skyGrad && snowState.skyTheme === theme && snowState.skyH === snowState.h) {
    return snowState.skyGrad;
  }
  const c = snowColors();
  const g = ctx.createLinearGradient(0, 0, 0, snowState.h * 0.9);
  g.addColorStop(0, `rgba(${c.sky},0.11)`);
  g.addColorStop(0.55, `rgba(${c.sky},0.045)`);
  g.addColorStop(1, `rgba(${c.sky},0)`);
  snowState.skyGrad = g;
  snowState.skyTheme = theme;
  snowState.skyH = snowState.h;
  return g;
}

function snowDraw(step, ctx) {
  const { w, h, flakes } = snowState;
  ctx.clearRect(0, 0, w, h);
  const c = snowColors();

  ctx.fillStyle = snowSky(ctx);
  ctx.fillRect(0, 0, w, h);

  const t = snowState.tick * 0.001;
  for (const f of flakes) {
    f.y += f.vy * step;
    f.x += Math.sin(f.phase + t * f.speed) * f.amp * step;
    if (f.y > h + 12) Object.assign(f, snowSeed(false));
    if (f.x < -14) f.x = w + 10;
    else if (f.x > w + 14) f.x = -10;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${c.flake},${f.alpha.toFixed(3)})`;
    ctx.fill();
  }
}

function snowLoop(now) {
  if (!snowState.on) return;
  const { canvas } = snowEls();
  const ctx = canvas && canvas.getContext('2d');
  const gap = now - snowState.last;
  snowState.raf = requestAnimationFrame(snowLoop);
  // 飘雪 30fps 就够顺，省下一半的整屏重绘
  if (gap < 28) return;
  const dt = Math.min(64, gap);
  snowState.last = now;
  snowState.tick += dt;
  if (ctx) snowDraw(dt / 16.67, ctx);
}

function snowStart() {
  if (snowState.raf) return;
  snowState.last = 0;
  snowState.raf = requestAnimationFrame(snowLoop);
}

function snowStop() {
  if (snowState.raf) cancelAnimationFrame(snowState.raf);
  snowState.raf = 0;
  const { canvas } = snowEls();
  const ctx = canvas && canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, snowState.w, snowState.h);
}

function setSnow(on, { persist = true } = {}) {
  const { canvas, btn } = snowEls();
  if (!canvas || !btn) return;
  snowState.on = !!on;
  canvas.hidden = !on;
  btn.classList.toggle('active', !!on);
  if (persist) localStorage.setItem(SNOW_KEY, on ? '1' : '0');
  if (on) {
    snowLayout();
    snowStart();
  } else {
    snowStop();
  }
}

(function initSnow() {
  const { canvas, btn } = snowEls();
  if (!canvas || !btn) return;
  btn.addEventListener('click', () => setSnow(!snowState.on));
  window.addEventListener('resize', () => { if (snowState.on) snowLayout(); });
  // 切到别的标签页就别 60fps 空转了
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) snowStop();
    else if (snowState.on) snowStart();
  });
  setSnow(localStorage.getItem(SNOW_KEY) === '1', { persist: false });
})();
el.btnActivity.addEventListener('click', () => toggleDrawer('activity'));
el.drawerClose.addEventListener('click', closeDrawer);

el.btnExport.addEventListener('click', (event) => {
  event.stopPropagation();
  el.exportMenu.hidden = !el.exportMenu.hidden;
});

el.exportMenu.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-export]');
  if (!btn) return;
  el.exportMenu.hidden = true;
  if (btn.dataset.export === 'html') {
    exportHtml();
  } else if (btn.dataset.export === 'md') {
    exportMarkdown();
  } else if (btn.dataset.export === 'backup') {
    downloadBackup();
  } else {
    renderPreview(true);
    setTimeout(() => window.print(), 80);
  }
});

document.addEventListener('click', (event) => {
  if (!el.exportMenu.hidden && !event.target.closest('.export-wrap')) {
    el.exportMenu.hidden = true;
  }
});

el.btnTheme.addEventListener('click', () => {
  applyTheme(nextTheme());
});

for (const btn of el.modeSwitch.querySelectorAll('button')) {
  btn.addEventListener('click', () => applyMode(btn.dataset.mode));
}

window.addEventListener('keydown', (event) => {
  const ctrl = event.ctrlKey || event.metaKey;
  if (!ctrl) return;
  const key = event.key.toLowerCase();
  if (key === 'p') {
    event.preventDefault();
    if (el.palette.hidden) openPalette();
    else closePalette();
    return;
  }
  if (!el.palette.hidden) return;       // 面板打开时，别让其他快捷键抢走按键
  if (key === 's') {
    event.preventDefault();
    saveNow().then(() => setStatus('已保存', 'ok'));
  } else if (key === 'n' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    createNote();
  } else if (key === 'f') {
    event.preventDefault();
    el.search.focus();
    el.search.select();
  } else if (event.shiftKey && key === 'm') {
    event.preventDefault();
    toggleDrawer('templates');
  } else if (event.shiftKey && key === 'd') {
    event.preventDefault();
    toggleDrawer('related');
  } else if (event.shiftKey && key === 'l') {
    event.preventDefault();
    toggleDrawer('graph');
  } else if (event.shiftKey && key === 'e') {
    event.preventDefault();
    toggleDrawer('emoji');
  } else if (key === 'g' && !event.altKey) {
    if (!searchMarks.length) return;
    event.preventDefault();
    if (event.shiftKey) prevSearchHit(); else nextSearchHit();
  }
});

window.addEventListener('beforeunload', (event) => {
  // 先把还没落盘的内容发出去（即使用户取消关闭，也只是多写一次，不会丢字）
  if (state.currentId && state.editSeq !== state.savedSeq) {
    try {
      const blob = new Blob([JSON.stringify({ content: el.editor.value })], { type: 'application/json' });
      navigator.sendBeacon(`/api/note?id=${encodeURIComponent(state.currentId)}`, blob);
    } catch { /* 兜底而已 */ }
  }
  // 通知服务窗口已关闭；服务会等 5 秒，若期间没有心跳才真退出（用户点"取消"时心跳会续命）
  try { navigator.sendBeacon('/api/shutdown'); } catch { /* 忽略 */ }

  // 只有存在未保存改动时才拦一下弹确认；已保存（或没打开笔记）直接关，不打扰
  if (state.currentId && state.editSeq !== state.savedSeq) {
    event.preventDefault();
    event.returnValue = '';
    return '';
  }
});

// 心跳：让服务知道窗口还活着（异常关闭时用于兜底退出）
setInterval(() => {
  fetch('/api/heartbeat', { method: 'POST' }).catch(() => {});
}, 4000);

/* ================================================================
 *  面板宽度 / 分屏比例（可拖动分隔条）
 * ================================================================ */

const MIN_SIDEBAR = 180;
const MAX_SIDEBAR = 560;
const MIN_SPLIT = 20;
const MAX_SPLIT = 80;

const clampNum = (v, min, max) => Math.min(max, Math.max(min, v));

function applySidebarWidth(w) {
  const winW = window.innerWidth || 1280;
  const width = clampNum(Math.round(w), MIN_SIDEBAR, Math.min(MAX_SIDEBAR, Math.round(winW * 0.55)));
  document.documentElement.style.setProperty('--sidebar-w', `${width}px`);
  document.body.classList.toggle('sidebar-narrow', width <= 210);
  return width;
}

function applySplitRatio(pct) {
  const v = clampNum(Math.round(pct * 10) / 10, MIN_SPLIT, MAX_SPLIT);
  document.documentElement.style.setProperty('--split-ratio', `${v}%`);
  return v;
}

function savePref(key, val) {
  try { localStorage.setItem(key, String(val)); } catch { /* 忽略 */ }
}

function initResizer(handle, onDrag, onDone) {
  handle.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    handle.classList.add('active');
    document.body.classList.add('resizing');
    try { handle.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }

    const move = (e) => {
      if (e.cancelable) e.preventDefault();
      onDrag(e);
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      handle.classList.remove('active');
      document.body.classList.remove('resizing');
      if (onDone) onDone();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  });
}

let sidebarW = 264;
let splitPct = 50;

initResizer(
  el.sidebarDrag,
  (ev) => { sidebarW = applySidebarWidth(ev.clientX); },
  () => savePref(LS.sidebarWidth, sidebarW),
);

initResizer(
  el.splitDrag,
  (ev) => {
    const rect = el.editorArea.getBoundingClientRect();
    if (!rect.width) return;
    splitPct = applySplitRatio(((ev.clientX - rect.left) / rect.width) * 100);
  },
  () => {
    savePref(LS.splitRatio, splitPct);
    if (typeof setupHtmlFrames === 'function') setupHtmlFrames();   // 分屏比例定下来后重算 HTML 块高度
  },
);

el.sidebarDrag.addEventListener('dblclick', () => {
  sidebarW = applySidebarWidth(264);
  savePref(LS.sidebarWidth, sidebarW);
});

el.splitDrag.addEventListener('dblclick', () => {
  splitPct = applySplitRatio(50);
  savePref(LS.splitRatio, splitPct);
});

window.addEventListener('resize', () => {
  sidebarW = applySidebarWidth(sidebarW);
  syncInsertScrollHint();
  if (typeof setupHtmlFrames === 'function') setupHtmlFrames();   // 宽度变了，按 viewBox 算的 HTML 块高度要重算
});

/* 顶栏插入组：能横向滚动时给两侧加渐隐，滚到端点就去掉那一端 */
const insertGroupEl = document.querySelector('.insert-group');
function syncInsertScrollHint() {
  if (!insertGroupEl) return;
  const can = insertGroupEl.scrollWidth > insertGroupEl.clientWidth + 1;
  insertGroupEl.classList.toggle('is-scrollable', can);
  const atStart = insertGroupEl.scrollLeft <= 1;
  const atEnd = insertGroupEl.scrollLeft + insertGroupEl.clientWidth >= insertGroupEl.scrollWidth - 1;
  insertGroupEl.classList.toggle('at-start', atStart);
  insertGroupEl.classList.toggle('at-end', atEnd);
}
insertGroupEl?.addEventListener('scroll', syncInsertScrollHint, { passive: true });

/* 读回上次的宽度 */
{
  const w = Number(localStorage.getItem(LS.sidebarWidth));
  const s = Number(localStorage.getItem(LS.splitRatio));
  if (Number.isFinite(w) && w > 0) sidebarW = applySidebarWidth(w);
  if (Number.isFinite(s) && s > 0) splitPct = applySplitRatio(s);
}

/* ================================================================
 *  主题 / 视图模式 / 初始化
 * ================================================================ */

const THEME_ORDER = ['dark', 'light', 'paper'];

function nextTheme() {
  const cur = document.documentElement.dataset.theme || 'dark';
  const i = THEME_ORDER.indexOf(cur);
  return THEME_ORDER[(i + 1) % THEME_ORDER.length];
}

function applyTheme(theme) {
  const safe = THEME_ORDER.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = safe;
  localStorage.setItem(LS.theme, safe);
  // 流程图是用主题色画成 SVG 的，换主题要重画一次
  if (state.currentId) {
    window.mermaidReady = false;
    renderPreview(true);   // 换主题：整篇重画，旧的 SVG 节点不能复用
  }
}

function applyMode(mode) {
  state.mode = mode;
  el.editorArea.className = `editor-area mode-${mode}`;
  for (const btn of el.modeSwitch.querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }
  localStorage.setItem(LS.mode, mode);
  // 从单栏切回分屏时，预览可能因隐藏被重排到顶部，按编辑器当前比例对齐回来
  if (mode === 'split') {
    requestAnimationFrame(() => {
      if (state.mode === 'split') applyScrollRatio(el.previewPane, scrollRatioOf(el.editor));
    });
  }
}

/* ---------- 分屏滚动联动：编辑 / 预览按滚动比例双向跟随 ---------- */

let scrollSyncUntil = 0;
let lastEditAt = 0;   // 最近一次正文输入时间；打字后的一小段窗口内不做任何滚动联动
let previewUserScrollAt = 0;   // 用户手动滚预览的时间戳；只有这时候才允许反向拽编辑器
let editorUserScrollAt = 0;    // 用户手动滚编辑区的时间戳；只有这时候才允许正向同步

const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** 取预览视口顶部第一个可见块的文本指纹 + 相对视口顶的偏移 */
function capturePreviewAnchor() {
  const pane = el.previewPane;
  if (!pane || !el.preview) return null;
  const box = pane.getBoundingClientRect();
  for (const node of el.preview.children) {
    const rect = node.getBoundingClientRect();
    if (rect.bottom <= box.top + 2) continue;          // 已完全在视口上方
    const key = normText(node.textContent).slice(0, 30);
    if (!key) continue;
    return { key, offset: rect.top - box.top };
  }
  return null;
}

/** 重绘后按文本指纹把原来那块对齐回原位置；找不到返回 false 交给比例兜底 */
function restorePreviewAnchor(anchor) {
  if (!anchor || !anchor.key) return false;
  const pane = el.previewPane;
  if (!pane || !el.preview) return false;
  let hit = null;
  for (const node of el.preview.children) {
    const t = normText(node.textContent);
    if (!t) continue;
    if (t.startsWith(anchor.key) || t.includes(anchor.key)) { hit = node; break; }
  }
  if (!hit) return false;
  const box = pane.getBoundingClientRect();
  const delta = (hit.getBoundingClientRect().top - box.top) - anchor.offset;
  if (Math.abs(delta) < 1) return true;
  pane.scrollTop = Math.max(0, pane.scrollTop + delta);
  return true;
}

function scrollRatioOf(node) {
  const max = node.scrollHeight - node.clientHeight;
  if (max <= 0) return 0;
  return Math.min(1, Math.max(0, node.scrollTop / max));
}

function applyScrollRatio(node, ratio) {
  const max = node.scrollHeight - node.clientHeight;
  if (max <= 0) return;
  node.scrollTop = ratio * max;
}

/* ---------------- 预览跟随光标 ----------------
 * 分屏时，把光标所在那一段在右侧对准视口；块本来就完整可见时一律不动，
 * 所以连续打字时右侧是"安静"的，只有段落跨出视口才滚一次。
 */

let cursorFollowTimer = 0;

/** 统一指纹：两侧都剥掉强调/反引号符号、去掉全部空白再比，
 *  因为预览里表格单元格文本是直接拼接的，中间没有空格 */
function mdFinger(s) {
  return String(s || '').replace(/[*_~`]/g, '').replace(/\s+/g, '').trim();
}

/** 光标所在行的可识别文本：剥掉行首 Markdown 结构标记，空行/纯符号行向上借最近的非空行 */
function cursorLineKey() {
  const text = el.editor.value;
  const pos = el.editor.selectionStart || 0;
  let start = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  let fallback = '';
  for (let n = 0; n < 3; n++) {
    const end = text.indexOf('\n', start);
    const raw = text.slice(start, end === -1 ? text.length : end);
    const rawTrim = raw.trim();
    let s = rawTrim;
    // 逐层剥行首标记：多级 #、>、列表符号、有序序号、表格竖线
    for (let k = 0; k < 4; k++) {
      const before = s;
      s = s.replace(/^#{1,6}[ \t]*/, '').replace(/^>[ \t]*/, '')
        .replace(/^[-+][ \t]+/, '').replace(/^[0-9]+[.)][ \t]+/, '')
        .replace(/^\|/, '');
      if (s === before) break;
    }
    // 表格行整行去掉竖线：预览里单元格文本是直接拼在一起的
    if (rawTrim.startsWith('|')) s = s.replace(/\|/g, ' ');
    const cleaned = mdFinger(s);
    const meaningful = /[\u4e00-\u9fa5A-Za-z0-9]/.test(cleaned);
    if (meaningful && cleaned.length >= 4) return { key: cleaned.slice(0, 24), pos };
    if (meaningful && !fallback) fallback = cleaned;
    if (start === 0) break;
    start = text.lastIndexOf('\n', start - 2) + 1;
  }
  return { key: fallback.slice(0, 24), pos };
}

/** 按字符数比例估一个起始块号，避免同名文本（"12"、"end"）从头命中错块 */
function previewSearchStart(pos) {
  const children = el.preview.children;
  if (!children.length) return 0;
  let sum = 0;
  const lens = [];
  for (const node of children) {
    const l = (node.textContent || '').length;
    lens.push(l);
    sum += l;
  }
  if (!sum) return 0;
  const total = Math.max(1, el.editor.value.length);
  const target = Math.min(1, Math.max(0, pos / total)) * sum;
  let acc = 0;
  for (let i = 0; i < lens.length; i++) {
    acc += lens[i];
    if (acc >= target) return i;
  }
  return children.length - 1;
}

function findPreviewBlock(key, start) {
  const children = el.preview.children;
  if (!key) return null;
  const hit = (node) => mdFinger(node.textContent).includes(key);
  for (let d = 0; d < children.length; d++) {
    const after = start + d;
    if (after < children.length && hit(children[after])) return children[after];
    const before = start - d;
    if (d && before >= 0 && hit(children[before])) return children[before];
  }
  return null;
}

function followCursorInPreview() {
  if (state.mode !== 'split' || !state.currentId) return;
  if (!el.preview || !el.previewPane) return;
  const { key } = cursorLineKey();
  if (!key) return;
  const hit = findPreviewBlock(key, previewSearchStart(el.editor.selectionStart || 0));
  if (!hit) return;
  const pane = el.previewPane;
  const paneRect = pane.getBoundingClientRect();
  const visH = pane.clientHeight;
  if (!visH) return;
  const r = hit.getBoundingClientRect();
  const safeTop = paneRect.top + 8;
  const safeBottom = paneRect.bottom - 8;
  const tall = r.height > visH * 0.8;          // 比视口还高的块（大表格、长代码）
  // 已经完全在视口里就不动 —— 这是"打字时右侧不抖"的关键
  if (r.top >= safeTop && r.bottom <= safeBottom) return;
  if (tall && r.top >= safeTop && r.top <= paneRect.bottom - 80) return;
  // 长块只有一小截尾巴被切掉时也别动，否则每挪一行都要蹭一下
  const overlap = Math.min(r.bottom, safeBottom) - Math.max(r.top, safeTop);
  if (overlap > 0 && overlap / Math.max(1, r.height) >= 0.85) return;
  const targetTop = visH * (tall ? 0.15 : 0.28);
  const move = (r.top - paneRect.top) - targetTop;
  scrollSyncUntil = Date.now() + 300;
  pane.scrollTop = Math.max(0, pane.scrollTop + move);
}

function scheduleCursorFollow(delay = 160) {
  clearTimeout(cursorFollowTimer);
  cursorFollowTimer = setTimeout(followCursorInPreview, delay);
}

/** 编辑区按滚动比例 → 预览按"文本比例"落块。
 *  像素比例不可靠（预览里代码块/表格/图片高度参差，同一比例可能是完全不同的段落），
 *  换成"累计字符比例"就能落到内容真对应的那一块。 */
function applyTextRatioToPreview(ratio) {
  const pane = el.previewPane;
  const children = el.preview.children;
  if (!pane || !children.length) return false;
  let sum = 0;
  const lens = [];
  for (const node of children) {
    const l = (node.textContent || '').length;
    lens.push(l);
    sum += l;
  }
  if (!sum) return false;
  const want = Math.min(1, Math.max(0, ratio)) * sum;
  let acc = 0;
  let hit = children[children.length - 1];
  for (let i = 0; i < lens.length; i++) {
    acc += lens[i];
    if (acc >= want) { hit = children[i]; break; }
  }
  const paneRect = pane.getBoundingClientRect();
  const r = hit.getBoundingClientRect();
  const move = (r.top - paneRect.top) - 20;
  scrollSyncUntil = Date.now() + 200;
  pane.scrollTop = Math.max(0, pane.scrollTop + move);
  return true;
}

function bindSplitScrollSync() {
  const editNode = el.editor;
  const previewNode = el.previewPane;
  if (!editNode || !previewNode) return;

  for (const ev of ['keyup', 'click', 'mouseup']) {
    editNode.addEventListener(ev, () => scheduleCursorFollow());
  }
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) {
    editNode.addEventListener(ev, () => { editorUserScrollAt = Date.now(); }, { passive: true });
  }

  const link = (source, target, reverse) => {
    source.addEventListener('scroll', () => {
      if (state.mode !== 'split') return;
      if (Date.now() < scrollSyncUntil) return;
      // 刚打完字的一段窗口内一律不联动：此时预览刚重排完，任何一侧的滚动事件都可能是
      // 程序写 scrollTop 的余波，去同步会把正在编辑的那一屏拽走（长文尤甚）
      if (Date.now() - lastEditAt < 320) return;
      // 反向（预览 → 编辑器）：只有用户亲手滚预览才算数，
      // 重绘后恢复锚点引起的 scroll 事件永远不该改写编辑器的滚动位置
      if (reverse && Date.now() - previewUserScrollAt > 1500) return;
      // 正向（编辑器 → 预览）：同样只认用户亲手滚编辑器。textarea 为了让光标可见
      // 会自己滚一下，镜头自动滚动也走这条，若按比例同步会把"跟随光标"的结果覆盖掉
      if (!reverse && Date.now() - editorUserScrollAt > 1500) return;
      scrollSyncUntil = Date.now() + 60;
      if (reverse) applyScrollRatio(target, scrollRatioOf(source));
      else applyTextRatioToPreview(scrollRatioOf(source));
    });
  };
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) {
    previewNode.addEventListener(ev, () => { previewUserScrollAt = Date.now(); }, { passive: true });
  }
  link(editNode, previewNode, false);
  link(previewNode, editNode, true);
}

async function init() {
  applyTheme(localStorage.getItem(LS.theme) || 'dark');
  applyMode(localStorage.getItem(LS.mode) || 'split');
  bindSplitScrollSync();
  syncInsertScrollHint();

  await refreshNotes();
  // 附件清单要在第一屏渲染之前拿到：否则打开一篇引用了已删 / 已改名附件的笔记，
  // 预览会先闪一下破图，再被 error 事件兜底换掉
  await loadAssetInventory();

  const forced = new URLSearchParams(location.search).get('open');
  const last = localStorage.getItem(LS.last);

  if (forced && state.notes.some((n) => n.id === forced)) {
    await openNote(forced);
  } else if (last && state.notes.some((n) => n.id === last)) {
    await openNote(last);
  } else if (state.notes.length) {
    await openNote(state.notes[0].id);
  } else {
    showWorkspace(false);
  }

  checkBackupReminder();
}

/* ================================================================
 *  全文搜索增强 / 查找替换 / 历史版本 / 图片放大 / 快捷键面板
 * ================================================================ */

/* ---------- 1. 全文搜索：下拉面板 + 预览内高亮跳转 ---------- */

let searchPanelTimer = null;
let searchReqSeq = 0;          // 搜索请求序号：过期的在途结果直接丢弃，避免旧响应覆盖新面板
let searchInFlight = null;     // 当前在途的搜索 Promise，Enter 可复用而不是重复发起
let searchInFlightQuery = '';  // 在途请求对应的搜索词，词变了不复用

function closeSearchPanel() {
  if (!el.searchPanel) return;
  el.searchPanel.hidden = true;
  el.searchPanel.textContent = '';
}

async function runFullSearch(query) {
  const q = String(query || '').trim();
  const seq = ++searchReqSeq;
  if (!q) {
    closeSearchPanel();
    searchQuery = '';
    clearSearchHighlight();
    searchInFlight = null;
    searchInFlightQuery = '';
    return;
  }
  let data;
  try {
    const p = api(`/api/search?q=${encodeURIComponent(q)}`);
    searchInFlight = p;
    searchInFlightQuery = q;
    data = await p;
  } catch {
    if (seq === searchReqSeq) closeSearchPanel();
    searchInFlight = null;
    searchInFlightQuery = '';
    return;
  }
  if (seq !== searchReqSeq) { searchInFlight = null; return; }   // 已有更新的搜索发起，丢弃这份旧结果
  searchInFlight = null;
  searchInFlightQuery = '';
  if (!el.searchPanel) return;
  if (!data.items || !data.items.length) {
    el.searchPanel.innerHTML = `<div class="search-empty">没有笔记包含「${escapeHtml(q)}」</div>`;
    el.searchPanel.hidden = false;
    return;
  }
  const rows = data.items.map((it, i) => `<button type="button" class="search-row" data-idx="${i}">`
    + `<span class="search-row-head"><b>${escapeHtml(it.id.split('/').pop())}</b>`
    + `<span class="search-row-hits">${it.hits} 处</span></span>`
    + `<span class="search-row-path">${escapeHtml(it.id)}</span>`
    + `<span class="search-row-snippet">${escapeHtml(it.snippet)}</span></button>`).join('');
  el.searchPanel.innerHTML = `<div class="search-head">${data.noteCount} 篇命中 · 共 ${data.total} 处`
    + '<span class="search-head-key">Enter 打开第一篇 · Esc 关闭</span></div>' + rows;
  el.searchPanel.hidden = false;
  data.items.forEach((it, i) => {
    const btn = el.searchPanel.querySelector(`.search-row[data-idx="${i}"]`);
    if (!btn) return;
    btn.addEventListener('click', () => {
      closeSearchPanel();
      openNoteWithSearch(it.id, q);
    });
  });
}

async function openNoteWithSearch(id, q) {
  await openNote(id);
  if (state.currentId !== id) return;   // 等待期间用户已切到别的笔记，旧高亮不要标过去
  searchQuery = q;
  highlightPreviewQuery(true);
}

function clearSearchHighlight() {
  searchMarks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent), mark);
    parent.normalize();
  });
  searchMarks = [];
  searchHitIndex = 0;
  const stale = el.preview ? el.preview.querySelectorAll('mark.search-hit-active') : [];
  stale.forEach((m) => m.classList.remove('search-hit-active'));
}

function scrollToSearchMark(i) {
  const mark = searchMarks[i];
  if (!mark) return;
  const pane = el.preview.parentElement;
  if (!pane) return;
  const top = mark.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - pane.clientHeight / 3.2;
  pane.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  searchMarks.forEach((m, k) => m.classList.toggle('search-hit-active', k === i));
}

function setSearchStatus() {
  const n = searchMarks.length;
  if (!n) { setStatus(`没在这篇里找到「${searchQuery}」`); return; }
  setStatus(`第 ${searchHitIndex + 1} / ${n} 处 · Enter / Ctrl+G 下一处 · Shift+Ctrl+G 上一处 · Esc 清除高亮`);
}

function highlightPreviewQuery(scrollToFirst) {
  clearSearchHighlight();
  const q = String(searchQuery || '').trim();
  if (!q || !el.preview || !el.preview.firstChild) { setSearchStatus(); return; }
  const needle = q.toLowerCase();
  const tokens = needle.split(/\s+/).filter(Boolean);

  // 收集某文本里所有词的命中区间，排序后合并重叠 / 相邻段
  function collectRanges(lower) {
    const ranges = [];
    for (const t of tokens) {
      let p = lower.indexOf(t);
      while (p >= 0) {
        ranges.push([p, p + t.length]);
        p = lower.indexOf(t, p + t.length);
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    }
    return merged;
  }

  const walker = document.createTreeWalker(el.preview, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest('.code-gutter, .katex, .mermaid, .mermaid-src, .cal-foot')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const text = node.nodeValue;
    const lower = text.toLowerCase();
    const ranges = collectRanges(lower);
    if (!ranges.length) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const [start, end] of ranges) {
      if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = text.slice(start, end);
      frag.appendChild(mark);
      last = end;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  searchMarks = Array.from(el.preview.querySelectorAll('mark.search-hit'));
  searchHitIndex = 0;
  if (scrollToFirst && searchMarks.length) scrollToSearchMark(0);
  if (searchMarks.length) searchMarks[0].classList.add('search-hit-active');
  setSearchStatus();
}

function nextSearchHit() {
  if (!searchMarks.length) { searchQuery = el.search.value.trim(); highlightPreviewQuery(true); return; }
  searchHitIndex = (searchHitIndex + 1) % searchMarks.length;
  scrollToSearchMark(searchHitIndex);
  setSearchStatus();
}

function prevSearchHit() {
  if (!searchMarks.length) { searchQuery = el.search.value.trim(); highlightPreviewQuery(true); return; }
  searchHitIndex = (searchHitIndex - 1 + searchMarks.length) % searchMarks.length;
  scrollToSearchMark(searchHitIndex);
  setSearchStatus();
}

function clearSearch() {
  clearTimeout(searchPanelTimer);
  ++searchReqSeq;            // 让在途搜索结果失效，旧响应别再弹出面板
  searchInFlight = null;
  searchInFlightQuery = '';
  closeSearchPanel();
  searchQuery = '';
  clearSearchHighlight();
  el.search.value = '';
  renderList();
  setStatus('');
}

el.search.addEventListener('input', () => {
  renderList();
  clearTimeout(searchPanelTimer);
  const q = el.search.value.trim();
  if (!q) {
    ++searchReqSeq;
    searchInFlight = null;
    searchInFlightQuery = '';
    closeSearchPanel(); searchQuery = ''; clearSearchHighlight(); return;
  }
  searchPanelTimer = setTimeout(() => { runFullSearch(q); }, 420);
});

el.search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    const q = el.search.value.trim();
    if (!q) return;
    if (el.searchPanel && !el.searchPanel.hidden) {
      const first = el.searchPanel.querySelector('.search-row');
      if (first) { first.click(); return; }
    }
    if (searchQuery && searchQuery === q && searchMarks.length) { nextSearchHit(); return; }
    clearTimeout(searchPanelTimer);
    // 同一搜索词已有在途请求就复用，避免 Enter 再发一次并发请求；词变了才重新搜
    const pending = (searchInFlight && searchInFlightQuery === q) ? searchInFlight : runFullSearch(q);
    Promise.resolve(pending).then(() => {
      const first = el.searchPanel && el.searchPanel.querySelector('.search-row');
      if (first) first.click();
    });
  } else if (event.key === 'Escape') {
    event.preventDefault();
    clearSearch();
  }
});

document.addEventListener('click', (event) => {
  if (!el.searchPanel || el.searchPanel.hidden) return;
  if (event.target.closest('.search-wrap')) return;
  closeSearchPanel();
});

/* ---------- 2. 查找与替换（只在当前这篇） ---------- */

function countOccurrences(text, find) {
  if (!find) return 0;
  let count = 0;
  let pos = text.indexOf(find);
  while (pos >= 0) {
    count += 1;
    pos = text.indexOf(find, pos + find.length);
  }
  return count;
}

function updateReplaceCount() {
  const find = el.replaceFind.value;
  if (!find) {
    el.replaceCount.textContent = '输入查找内容后显示命中数量';
    return;
  }
  const n = countOccurrences(el.editor.value, find);
  el.replaceCount.textContent = n ? `这篇里命中 ${n} 处` : '这篇里没有找到';
}

function openReplace() {
  if (!state.currentId) { toast('先打开一篇笔记', true); return; }
  el.replace.hidden = false;
  el.replaceFind.value = searchQuery || el.search.value.trim() || '';
  el.replaceWith.value = '';
  updateReplaceCount();
  el.replaceFind.focus();
  el.replaceFind.select();
}

function closeReplace() {
  el.replace.hidden = true;
  el.editor.focus();
}

function replaceNextOne() {
  const find = el.replaceFind.value;
  if (!find) { el.replaceFind.focus(); return; }
  const value = el.editor.value;
  let from = el.editor.selectionEnd || 0;
  let pos = value.indexOf(find, from);
  if (pos < 0) pos = value.indexOf(find, 0);
  if (pos < 0) { toast('没有找到了', true); updateReplaceCount(); return; }
  const withText = el.replaceWith.value;
  const next = value.slice(0, pos) + withText + value.slice(pos + find.length);
  applyText(next, pos + withText.length);
  updateReplaceCount();
}

function replaceAllOccurrences() {
  const find = el.replaceFind.value;
  if (!find) { el.replaceFind.focus(); return; }
  const n = countOccurrences(el.editor.value, find);
  if (!n) { toast('没有找到了', true); return; }
  const next = el.editor.value.split(find).join(el.replaceWith.value);
  applyText(next);
  toast(`已替换 ${n} 处`);
  updateReplaceCount();
}

el.replaceFind.addEventListener('input', updateReplaceCount);
el.replaceOne.addEventListener('click', replaceNextOne);
el.replaceAll.addEventListener('click', replaceAllOccurrences);
el.replaceCancel.addEventListener('click', closeReplace);
el.replaceFind.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); replaceNextOne(); }
  if (event.key === 'Escape') { event.preventDefault(); closeReplace(); }
});
el.replaceWith.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); replaceAllOccurrences(); }
});

/* ---------- 3. 历史版本抽屉 ---------- */

function fmtClock(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function renderHistory() {
  const body = el.drawerBody;
  body.textContent = '';
  const id = state.currentId;
  if (!id) {
    body.innerHTML = '<div class="drawer-empty">先打开一篇笔记</div>';
    return;
  }
  const loading = document.createElement('div');
  loading.className = 'drawer-empty';
  loading.textContent = '读取版本列表…';
  body.appendChild(loading);

  let data;
  try {
    data = await api(`/api/history?id=${encodeURIComponent(id)}`);
  } catch (err) {
    body.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  body.textContent = '';

  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `<b>${escapeHtml(id)}</b>`
    + `<span>每次保存前自动留一份旧版，最多留 30 个</span>`;
  body.appendChild(head);

  if (!data.items.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '还没有历史版本 —— 改完保存一次之后，旧版本就会出现在这里。';
    body.appendChild(empty);
    return;
  }

  const savedAt = el.savedAt ? el.savedAt.textContent : '';
  const list = document.createElement('div');
  list.className = 'hist-list';

  data.items.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'hist-row';
    row.innerHTML = `<button type="button" class="hist-open" data-name="${escapeHtml(item.name)}">`
      + `<span class="hist-time">${fmtClock(item.time)}</span>`
      + `<span class="hist-size">${item.size} 字</span>`
      + `<span class="hist-badge">${i === 0 ? '最近' : ''}</span></button>`;
    const panel = document.createElement('div');
    panel.className = 'hist-panel';
    panel.hidden = true;
    row.append(panel);

    row.querySelector('.hist-open').addEventListener('click', async (event) => {
      event.stopPropagation();
      if (!panel.hidden) { panel.hidden = true; return; }
      panel.hidden = false;
      panel.textContent = '读取中…';
      try {
        const snap = await api(`/api/history/read?id=${encodeURIComponent(id)}&name=${encodeURIComponent(item.name)}`);
        buildHistPanel(panel, snap, item, id);
      } catch (err) {
        panel.textContent = `读取失败：${err.message}`;
      }
    });

    list.appendChild(row);
  });

  body.appendChild(list);
  const foot = document.createElement('div');
  foot.className = 'hist-foot';
  foot.textContent = savedAt ? `当前版本：${savedAt}` : '版本保存在 notes/.history/';
  body.appendChild(foot);
}

/* ---------- 版本对比（纯前端行级 diff） ---------- */

/** 行级 diff：先剥公共前后缀，再对中间段做 LCS；太大的段落退化成整块增删 */
function diffLines(oldText, newText) {
  const a = String(oldText || '').split('\n');
  const b = String(newText || '').split('\n');

  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head
    && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;

  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const rows = [];
  for (let i = 0; i < head; i += 1) rows.push({ t: 'same', s: a[i] });

  if (am.length * bm.length > 1000000) {
    for (const s of am) rows.push({ t: 'del', s });
    for (const s of bm) rows.push({ t: 'add', s });
  } else {
    const n = am.length;
    const m = bm.length;
    const W = m + 1;
    const dp = new Int32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i * W + j] = am[i] === bm[j]
          ? dp[(i + 1) * W + j + 1] + 1
          : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) { rows.push({ t: 'same', s: am[i] }); i += 1; j += 1; }
      else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { rows.push({ t: 'del', s: am[i] }); i += 1; }
      else { rows.push({ t: 'add', s: bm[j] }); j += 1; }
    }
    while (i < n) { rows.push({ t: 'del', s: am[i] }); i += 1; }
    while (j < m) { rows.push({ t: 'add', s: bm[j] }); j += 1; }
  }

  for (let k = tail; k > 0; k -= 1) rows.push({ t: 'same', s: a[a.length - k] });
  return rows;
}

function diffHtml(oldText, newText) {
  const rows = diffLines(oldText, newText);
  let add = 0;
  let del = 0;
  const body = [];
  let run = 0;
  const flushRun = () => {
    if (run > 6) body.push(`<div class="diff-row diff-skip">⋯ 省略 ${run - 4} 行未变 ⋯</div>`);
    run = 0;
  };

  for (const r of rows) {
    if (r.t === 'same') {
      run += 1;
      // 连续未变超过 4 行的，只在头尾各留两行
      if (run > 4) continue;
      body.push(`<div class="diff-row diff-same">&#160;${escapeHtml(r.s)}</div>`);
      continue;
    }
    flushRun();
    if (r.t === 'add') { add += 1; body.push(`<div class="diff-row diff-add">+${escapeHtml(r.s)}</div>`); }
    else { del += 1; body.push(`<div class="diff-row diff-del">-${escapeHtml(r.s)}</div>`); }
  }
  flushRun();

  return `<div class="diff-head"><span class="diff-legend"><b class="diff-plus">+${add}</b> 新增行`
    + `<b class="diff-minus">−${del}</b> 删除行</span><span class="diff-note">左旧右新，逐行比对</span></div>`
    + `<pre class="diff-pre">${body.join('') || '<div class="diff-row diff-same">（两份内容完全一样）</div>'}</pre>`;
}

function buildHistPanel(panel, snap, item, id) {
  // 与 server.js 的 ASSET_REF_RE 保持一致：文件名允许中文，但不能含右括号 / 空白 / 引号 / 尖括号 / 反引号
  const HIST_ASSET_RE = /(?:^|[/\s("'(`])assets\/([^)\s"'<`\\]+)/g;

  function assetsInText(text) {
    const names = new Set();
    HIST_ASSET_RE.lastIndex = 0;
    let m;
    while ((m = HIST_ASSET_RE.exec(text))) {
      let name = m[1];
      try { name = decodeURIComponent(name); } catch { /* 含非法 % 就按原样比对 */ }
      names.add(name);
    }
    return names;
  }

  // 恢复前把快照引用的附件和 assets 现状对一遍：改名 / 删除之后从老版本恢复，
  // 那些旧文件名已经不存在，先告诉用户会裂哪几处，别等恢复完才发现
  async function findMissingAssets(text) {
    const refs = assetsInText(text);
    if (!refs.size) return [];
    const all = await api('/api/assets/orphans?all=1');
    const have = new Set(((all && all.items) || []).map((i) => i.name));
    return [...refs].filter((n) => !have.has(n));
  }

  const doRestore = async (missing) => {
    try {
      await flushSave();
      await api('/api/history/restore', jsonPost({ id, name: item.name }));
      state.currentId = null;   // 强制 openNote 重新从磁盘读回内容
      await openNote(id);
      toast(`已恢复到 ${fmtClock(item.time)} 的版本`
        + (missing.length ? `，其中 ${missing.length} 个附件已失效` : ''));
      closeDrawer();
    } catch (err) {
      toast(`恢复失败：${err.message}`, true);
    }
  };

  // 缺失附件不用原生 confirm：在面板里就地列出来，用户点「仍然恢复」才继续，
  // 「取消」退回原文预览。这样几个旧文件名都能一眼看清，也不占系统弹窗。
  const showMissing = (missing) => {
    const shown = missing.slice(0, 12).map((n) => `<li>${escapeHtml(n)}</li>`).join('');
    const more = missing.length > 12 ? `<li class="hist-more">…… 还有 ${missing.length - 12} 个</li>` : '';
    panel.innerHTML = `<div class="hist-missing">`
      + `<div class="hist-missing-head">这一版引用了 ${missing.length} 个 assets 里已经不存在的附件</div>`
      + `<div class="hist-missing-sub">它们多半被改过名或删掉了，恢复后这些位置会裂图：</div>`
      + `<ul class="hist-missing-list">${shown}${more}</ul>`
      + `<div class="hist-actions">`
      + `<button type="button" class="primary-btn hist-force">仍然恢复</button>`
      + `<button type="button" class="ghost-btn hist-cancel">取消</button>`
      + `<span class="hist-tip">可以先把附件改回原名，或在恢复后手动改这几处引用</span></div></div>`;
    panel.querySelector('.hist-force').addEventListener('click', () => doRestore(missing));
    panel.querySelector('.hist-cancel').addEventListener('click', showPreview);
  };

  const restore = async () => {
    let missing = [];
    try {
      missing = await findMissingAssets(snap.content);
    } catch { /* 检查本身失败就不拦，恢复优先 */ }
    if (missing.length) showMissing(missing);
    else doRestore([]);
  };

  const showPreview = () => {
    panel.innerHTML = `<pre class="hist-pre">${escapeHtml(snap.content.slice(0, 4000))}</pre>`
      + `<div class="hist-actions">`
      + `<button type="button" class="primary-btn hist-restore">恢复到这一版</button>`
      + `<button type="button" class="ghost-btn hist-diff">对比当前</button>`
      + `<span class="hist-tip">恢复前会把当前版本也存一份，不怕覆盖</span></div>`;
    panel.querySelector('.hist-restore').addEventListener('click', restore);
    panel.querySelector('.hist-diff').addEventListener('click', showDiff);
  };

  const showDiff = () => {
    panel.innerHTML = diffHtml(snap.content, el.editor.value)
      + `<div class="hist-actions">`
      + `<button type="button" class="ghost-btn hist-back">← 回到原文预览</button>`
      + `<button type="button" class="ghost-btn hist-restore">恢复到这一版</button>`
      + `<span class="hist-tip">对比对象是编辑区里的当前版本</span></div>`;
    panel.querySelector('.hist-back').addEventListener('click', showPreview);
    panel.querySelector('.hist-restore').addEventListener('click', restore);
  };

  showPreview();
}

if (el.btnHistory) el.btnHistory.addEventListener('click', () => toggleDrawer('history'));

/* ---------- 3.5 跨笔记待办汇总 ---------- */

async function toggleTodoItem(item, btn) {
  btn.disabled = true;
  try {
    const res = await api('/api/todo/toggle', jsonPost({ id: item.id, line: item.line }));
    if (state.currentId === item.id) {
      const lines = el.editor.value.split('\n');
      if (lines[item.line] && /\[([ xX])\]/.test(lines[item.line])) {
        lines[item.line] = lines[item.line].replace(/\[([ xX])\]/, res.done ? '[x]' : '[ ]');
        applyText(lines.join('\n'));
      }
      try {
        const stat = await api(`/api/note/stat?id=${encodeURIComponent(item.id)}`);
        state.fileStat = { mtime: stat.mtime };
      } catch { /* 忽略 */ }
    }
    toast(res.done ? '已勾选' : '已取消勾选');
    renderTodos();
  } catch (err) {
    btn.disabled = false;
    toast(`勾选失败：${err.message}`, true);
  }
}

async function jumpToTodo(item) {
  if (state.currentId !== item.id) {
    await flushSave();
    await openNote(item.id);
  }
  const lines = el.editor.value.split('\n');
  let idx = item.line;
  const needle = (item.text || '').slice(0, 30);
  if (!(lines[idx] || '').includes(needle)) {
    idx = lines.findIndex((l) => /\[([ xX])\]/.test(l) && needle && l.includes(needle));
  }
  if (idx < 0) { toast('这条待办刚被改过，刷新列表再试', true); return; }
  const start = idx === 0 ? 0 : lines.slice(0, idx).join('\n').length + 1;
  el.editor.focus();
  el.editor.setSelectionRange(start, start + lines[idx].length);
  closeDrawer();
  setStatus(`已跳到第 ${idx + 1} 行`, 'ok');
}

async function renderTodos() {
  const body = el.drawerBody;
  body.textContent = '';
  const loading = document.createElement('div');
  loading.className = 'drawer-empty';
  loading.textContent = '扫描所有笔记的待办…';
  body.appendChild(loading);

  let data;
  try {
    data = await api('/api/todos');
  } catch (err) {
    body.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  body.textContent = '';

  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `<b>${data.open} 项未完成 · ${data.done} 项已完成</b>`
    + `<span>扫的是所有 .md 里的 - [ ] 复选框，勾选会直接改文件</span>`;
  body.appendChild(head);

  if (!data.items.length) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '还没有待办。在笔记里写 `- [ ] 要做的事` 就会出现在这里。';
    body.appendChild(empty);
    return;
  }

  const buildRow = (item) => {
    const row = document.createElement('div');
    row.className = 'todo-row' + (item.done ? ' is-done' : '');

    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'todo-check';
    check.setAttribute('aria-label', item.done ? '取消勾选' : '勾选');
    check.textContent = item.done ? '✓' : '';
    check.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleTodoItem(item, check);
    });

    const main = document.createElement('div');
    main.className = 'todo-main';
    const text = document.createElement('span');
    text.className = 'todo-text';
    text.textContent = item.text || '（空待办）';
    const meta = document.createElement('span');
    meta.className = 'todo-meta';
    meta.textContent = item.id + (item.heading ? ` · ${item.heading}` : '');
    main.append(text, meta);

    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'todo-jump';
    jump.title = '打开这篇并定位到这一行';
    jump.textContent = '↗';
    jump.addEventListener('click', (event) => {
      event.stopPropagation();
      jumpToTodo(item);
    });

    row.append(check, main, jump);
    return row;
  };

  const openList = data.items.filter((it) => !it.done);
  const doneList = data.items.filter((it) => it.done);

  if (openList.length) {
    const t = document.createElement('div');
    t.className = 'todo-group-title';
    t.textContent = `未完成 · ${data.open}`;
    body.appendChild(t);
    openList.forEach((it) => body.appendChild(buildRow(it)));
  }
  if (doneList.length) {
    const t = document.createElement('div');
    t.className = 'todo-group-title';
    t.textContent = `已完成 · ${data.done}`;
    body.appendChild(t);
    doneList.forEach((it) => body.appendChild(buildRow(it)));
  }

  if (data.total > data.items.length) {
    const foot = document.createElement('div');
    foot.className = 'hist-foot';
    foot.textContent = `只显示前 ${data.items.length} 条，共 ${data.total} 条`;
    body.appendChild(foot);
  }
}

if (el.btnTodo) el.btnTodo.addEventListener('click', () => toggleDrawer('todo'));

/* ---------- Ctrl+P 命令面板 ---------- */

const PALETTE_COMMANDS = [
  { name: '新建笔记', hint: 'Ctrl+N', run: () => createNote() },
  { name: '新建分类（顶层）', hint: '知识库', run: () => newFolder(1) },
  { name: '新建分类（当前分类下）', hint: '子分类', run: () => newFolder(2) },
  { name: '写今天（日记）', hint: '当天日期', run: () => newDiaryNote() },
  { name: '保存当前笔记', hint: 'Ctrl+S', run: () => saveNow().then(() => setStatus('已保存', 'ok')) },
  { name: '查找与替换', hint: 'Ctrl+H', run: () => openReplace() },
  { name: '全文搜索', hint: 'Ctrl+F', run: () => { el.search.focus(); el.search.select(); } },
  { name: '折叠全部分类', hint: '侧栏树', run: collapseAllFolders },
  { name: '展开全部分类', hint: '侧栏树', run: expandAllFolders },
  { name: '全部待办', hint: '跨笔记复选框', run: () => openDrawer('todo') },
  { name: '小记', hint: '随手记一条，回车即存', run: () => openDrawer('jot') },
  { name: '历史版本', hint: '当前这一篇', run: () => openDrawer('history') },
  { name: '写作热力图', hint: '全年', run: () => openDrawer('activity') },
  { name: '大纲', hint: '当前这一篇', run: () => openDrawer('outline') },
  { name: '反向链接', hint: '谁引用了这篇', run: () => openDrawer('backlink') },
  { name: '回收站', hint: '已删除的笔记', run: () => openDrawer('trash') },
  { name: '最近修改', hint: '按时间倒序', run: () => openDrawer('recent') },
  { name: '收藏', hint: '星标笔记', run: () => openDrawer('stars') },
  { name: '标签', hint: '按标签筛选', run: () => openDrawer('tags') },
  { name: '库概览', hint: '篇数 / 字数 / 附件', run: () => openDrawer('stats') },
  { name: '模板库', hint: '内置骨架新建 / 插入', run: () => openDrawer('templates') },
  { name: '相关笔记', hint: '标签 / 双链推荐', run: () => openDrawer('related') },
  { name: '关系图谱', hint: '双链可视化', run: () => openDrawer('graph') },
  { name: '插入表情', hint: '常用 emoji 选插入', run: () => openDrawer('emoji') },
  { name: '复制为副本', hint: '当前笔记', run: () => cloneNote(state.currentId) },
  { name: '复制双链', hint: '当前笔记 [[链接]]', run: () => copyNoteLink(state.currentId) },
  { name: '导出 Markdown', hint: '原始 .md 文件', run: () => exportMarkdown() },
  { name: '导出 HTML', hint: '单文件、带样式', run: () => exportHtml() },
  { name: '整库备份（zip）', hint: '全部笔记 + 附件', run: () => downloadBackup() },
  { name: '快捷键面板', hint: 'Ctrl+/', run: () => openShortcuts() },
  { name: '切换主题（深 / 浅 / 暖纸）', hint: '主题', run: () => applyTheme(nextTheme()) },
  { name: '飘雪背景（开 / 关）', hint: '主题', run: () => setSnow(!snowState.on) },
];

let paletteIndex = 0;
let paletteRows = [];

/** 子序列模糊匹配，连续命中加分；不匹配返回 -1 */
function fuzzyScore(query, text) {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < t.length && qi < q.length; i += 1) {
    if (t[i] === q[qi]) {
      qi += 1;
      streak += 1;
      score += 1 + streak * 0.6 + (i === 0 ? 3 : 0);
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : -1;
}

function paletteCandidates(rawQuery) {
  const q = rawQuery.trim();
  const cmdOnly = q.startsWith('>');
  const term = cmdOnly ? q.slice(1).trim() : q;
  const list = [];

  const pushItem = (item, text, extra) => {
    const score = fuzzyScore(term, text);
    if (score < 0) return;
    list.push({ ...item, score: score + (extra || 0) });
  };

  for (const c of PALETTE_COMMANDS) {
    pushItem({ kind: 'cmd', label: c.name, hint: c.hint || '', run: c.run }, c.name, 6);
  }
  if (!cmdOnly) {
    for (const n of state.notes) {
      const base = n.id.split('/').pop();
      const parent = n.id.includes('/') ? n.id.slice(0, n.id.lastIndexOf('/')) : '';
      pushItem({ kind: 'note', label: base, hint: parent, id: n.id }, n.id, base.toLowerCase() === term.toLowerCase() ? 20 : 0);
    }
  }

  if (!term) return list.slice(0, 24);   // 空输入：保持「命令在前、笔记在后」的原始顺序
  list.sort((a, b) => b.score - a.score || a.label.length - b.label.length);
  return list.slice(0, 24);
}

function renderPalette() {
  paletteRows = paletteCandidates(el.paletteInput.value);
  if (paletteIndex >= paletteRows.length) paletteIndex = Math.max(0, paletteRows.length - 1);
  el.paletteList.textContent = '';

  if (!paletteRows.length) {
    const empty = document.createElement('div');
    empty.className = 'palette-empty';
    empty.textContent = el.paletteInput.value.trim() ? '没有匹配项' : '没有笔记';
    el.paletteList.appendChild(empty);
    return;
  }

  paletteRows.forEach((item, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'palette-row' + (i === paletteIndex ? ' active' : '');
    const icon = document.createElement('span');
    icon.className = 'palette-icon';
    icon.textContent = item.kind === 'cmd' ? '›' : '#';
    const label = document.createElement('span');
    label.className = 'palette-label';
    label.textContent = item.label;
    const hint = document.createElement('span');
    hint.className = 'palette-hint';
    hint.textContent = item.hint || '';
    row.append(icon, label, hint);
    row.addEventListener('click', () => runPaletteItem(item));
    row.addEventListener('mousemove', () => {
      if (paletteIndex !== i) { paletteIndex = i; renderPalette(); }
    });
    el.paletteList.appendChild(row);
  });

  const active = el.paletteList.querySelector('.palette-row.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function runPaletteItem(item) {
  closePalette();
  if (!item) return;
  if (item.kind === 'note') {
    openNote(item.id);
    return;
  }
  try { item.run(); } catch (err) { toast(`执行失败：${err.message}`, true); }
}

function closePalette() {
  el.palette.hidden = true;
  el.paletteInput.value = '';
  el.paletteList.textContent = '';
  paletteIndex = 0;
  paletteRows = [];
  if (state.currentId) el.editor.focus();
}

function openPalette() {
  el.palette.hidden = false;
  el.paletteInput.value = '';
  paletteIndex = 0;
  renderPalette();
  el.paletteInput.focus();
  el.paletteInput.select();
}

el.paletteInput.addEventListener('input', () => {
  paletteIndex = 0;
  renderPalette();
});

el.paletteInput.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!paletteRows.length) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    paletteIndex = (paletteIndex + step + paletteRows.length) % paletteRows.length;
    renderPalette();
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    runPaletteItem(paletteRows[paletteIndex]);
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    closePalette();
  }
});

el.palette.addEventListener('click', (event) => {
  if (event.target === el.palette) closePalette();
});

/* ---------- 4. 图片点击放大 ---------- */

let lbScale = 1;
let lbX = 0;
let lbY = 0;
let lbDrag = null;

function applyLightbox() {
  el.lightboxImg.style.transform = `translate(${lbX}px, ${lbY}px) scale(${lbScale})`;
}

function openLightbox(src) {
  if (!src) return;
  lbScale = 1;
  lbX = 0;
  lbY = 0;
  el.lightboxImg.src = src;
  applyLightbox();
  el.lightbox.hidden = false;
}

function closeLightbox() {
  el.lightbox.hidden = true;
  el.lightboxImg.src = '';
  lbDrag = null;
}

el.lightboxImg.addEventListener('wheel', (event) => {
  event.preventDefault();
  const next = lbScale * (event.deltaY > 0 ? 0.88 : 1.14);
  lbScale = Math.min(6, Math.max(0.35, next));
  applyLightbox();
}, { passive: false });

el.lightboxImg.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  lbDrag = { x: event.clientX, y: event.clientY, ox: lbX, oy: lbY, moved: false };
  try { el.lightboxImg.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
});

el.lightboxImg.addEventListener('pointermove', (event) => {
  if (!lbDrag) return;
  const dx = event.clientX - lbDrag.x;
  const dy = event.clientY - lbDrag.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) lbDrag.moved = true;
  lbX = lbDrag.ox + dx;
  lbY = lbDrag.oy + dy;
  applyLightbox();
});

el.lightboxImg.addEventListener('pointerup', (event) => {
  const wasMoved = lbDrag && lbDrag.moved;
  lbDrag = null;
  try { el.lightboxImg.releasePointerCapture(event.pointerId); } catch { /* 已释放 */ }
  if (!wasMoved) closeLightbox();
});

el.lightbox.addEventListener('click', (event) => {
  if (event.target === el.lightbox) closeLightbox();
});

/* ---------- 5. 快捷键面板 ---------- */

const SHORTCUT_ROWS = [
  ['Ctrl + P', '命令面板：模糊跳转任意笔记 / 执行命令'],
  ['Ctrl + B', '加粗选中文本（无选中插入占位词）'],
  ['Ctrl + I', '斜体'],
  ['Ctrl + K', '插入链接，光标停在 url 上'],
  ['Ctrl + Shift + 5', '行内代码'],
  ['Ctrl + S', '立即保存（平时 0.7 秒自动保存）'],
  ['Ctrl + N', '新建笔记'],
  ['Ctrl + F', '聚焦侧栏搜索框'],
  ['Ctrl + Shift + M', '模板库'],
  ['Ctrl + Shift + D', '相关笔记'],
  ['Ctrl + Shift + L', '关系图谱'],
  ['Ctrl + Shift + E', '表情面板'],
  ['Ctrl + G / Shift + Ctrl + G', '全文搜索：下一个 / 上一个命中'],
  ['Ctrl + H', '查找与替换（只在当前这篇）'],
  ['Ctrl + /', '打开这个快捷键面板'],
  ['Enter', '列表 / 任务 / 引用自动续行，表格补一行'],
  ['Tab', '表格里跳到下一格，否则插入两个空格'],
  ['Ctrl + Enter', '预览就地编辑：保存当前块'],
  ['Esc', '取消就地编辑 / 关闭弹层'],
  ['滚轮（灯箱里）', '缩放图片，拖拽平移'],
];

function openShortcuts() {
  el.shortcutsList.innerHTML = SHORTCUT_ROWS.map(([key, desc]) => `<div class="sc-row">`
    + `<kbd>${escapeHtml(key)}</kbd><span>${escapeHtml(desc)}</span></div>`).join('');
  el.shortcuts.hidden = false;
}

function closeShortcuts() {
  el.shortcuts.hidden = true;
}

el.shortcutsClose.addEventListener('click', closeShortcuts);
el.shortcuts.addEventListener('click', (event) => {
  if (event.target === el.shortcuts) closeShortcuts();
});

document.addEventListener('keydown', (event) => {
  const ctrl = event.ctrlKey || event.metaKey;

  if (event.key === 'Escape') {
    if (!el.palette.hidden) { closePalette(); return; }
    if (!el.lightbox.hidden) { closeLightbox(); return; }
    if (!el.shortcuts.hidden) { closeShortcuts(); return; }
    if (!el.replace.hidden) { closeReplace(); return; }
    if (el.searchPanel && !el.searchPanel.hidden) { closeSearchPanel(); return; }
  }

  if (!ctrl) return;
  if (!el.palette.hidden) return;   // 命令面板自己处理按键

  if (event.key === '/' || event.key === '?') {
    event.preventDefault();
    if (el.shortcuts.hidden) openShortcuts();
    else closeShortcuts();
    return;
  }

  if (event.key.toLowerCase() === 'h' && !event.shiftKey && !event.altKey) {
    if (!state.currentId) return;
    event.preventDefault();
    openReplace();
  }
});

init();

/* ===== 涂鸦板：随手画一版，不落盘，只导出 PNG ===== */
(function initSketch() {
  const box = document.getElementById('sketch');
  if (!box) return;
  const canvas = document.getElementById('sketch-canvas');
  const ctx = canvas.getContext('2d');
  const sizeEl = document.getElementById('sketch-size');
  const whiteEl = document.getElementById('sketch-white');
  const openBtn = document.getElementById('btn-sketch');

  let strokes = [];
  let undoStack = [];        // 快照栈：每一步操作前把整幅复制一份
  let redoStack = [];
  let drawing = null;
  let moveState = null;      // 选择工具拖动中的状态
  let selected = null;       // 当前选中的 stroke 下标
  let tool = 'pen';
  let color = '#1f2937';
  let dpr = 1;
  let cssW = 0;
  let cssH = 0;

  function cloneStrokes(list) {
    return list.map((s) => ({ ...s, pts: (s.pts || []).map((p) => ({ x: p.x, y: p.y })) }));
  }
  function snapshot() {
    undoStack.push(cloneStrokes(strokes));
    if (undoStack.length > 120) undoStack.shift();
    redoStack.length = 0;
  }

  function prep(target, s, scale, eraserColor) {
    target.setTransform(scale, 0, 0, scale, 0, 0);
    if (s.tool === 'eraser') {
      if (eraserColor) {
        target.globalCompositeOperation = 'source-over';
        target.strokeStyle = eraserColor;
      } else {
        target.globalCompositeOperation = 'destination-out';
        target.strokeStyle = '#000';
      }
    } else {
      target.globalCompositeOperation = 'source-over';
      target.strokeStyle = s.color;
    }
    target.lineWidth = s.size;
    target.lineCap = 'round';
    target.lineJoin = 'round';
  }

  function drawStroke(target, s, scale, eraserColor) {
    const pts = s.pts;
    if (!pts || !pts.length) return;
    if (s.type === 'text') {
      target.setTransform(scale, 0, 0, scale, 0, 0);
      target.globalCompositeOperation = 'source-over';
      target.fillStyle = s.color;
      target.font = s.size + 'px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      target.textBaseline = 'top';
      target.fillText(s.text, pts[0].x, pts[0].y);
      return;
    }
    prep(target, s, scale, eraserColor);
    const p0 = pts[0];
    const p1 = pts.length > 1 ? pts[pts.length - 1] : null;
    if (p1 && s.type === 'line') {
      target.beginPath();
      target.moveTo(p0.x, p0.y);
      target.lineTo(p1.x, p1.y);
      target.stroke();
      return;
    }
    if (p1 && s.type === 'arrow') {
      target.beginPath();
      target.moveTo(p0.x, p0.y);
      target.lineTo(p1.x, p1.y);
      target.stroke();
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const head = Math.max(8, Math.min(26, len * 0.28));
      const a1 = ang - Math.PI / 7;
      const a2 = ang + Math.PI / 7;
      target.beginPath();
      target.moveTo(p1.x, p1.y);
      target.lineTo(p1.x - head * Math.cos(a1), p1.y - head * Math.sin(a1));
      target.moveTo(p1.x, p1.y);
      target.lineTo(p1.x - head * Math.cos(a2), p1.y - head * Math.sin(a2));
      target.stroke();
      return;
    }
    if (p1 && s.type === 'rect') {
      const x = Math.min(p0.x, p1.x);
      const y = Math.min(p0.y, p1.y);
      target.beginPath();
      target.rect(x, y, Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
      target.stroke();
      return;
    }
    if (p1 && s.type === 'ellipse') {
      target.beginPath();
      target.ellipse(
        (p0.x + p1.x) / 2, (p0.y + p1.y) / 2,
        Math.max(0.5, Math.abs(p1.x - p0.x) / 2), Math.max(0.5, Math.abs(p1.y - p0.y) / 2),
        0, 0, Math.PI * 2,
      );
      target.stroke();
      return;
    }
    // 自由笔迹 / 橡皮
    target.beginPath();
    target.moveTo(p0.x, p0.y);
    if (pts.length === 1) target.lineTo(p0.x + 0.01, p0.y);
    for (let i = 1; i < pts.length; i += 1) target.lineTo(pts[i].x, pts[i].y);
    target.stroke();
  }

  /** 一个 stroke 的外接框（判断点选、画选中虚线框都用它） */
  function strokeBounds(s) {
    const pts = s.pts || [];
    if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
    if (s.type === 'text') {
      let w = 0;
      try {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = s.size + 'px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
        w = ctx.measureText(s.text || '').width;
      } catch { w = (s.text || '').length * s.size * 0.6; }
      return { x: pts[0].x, y: pts[0].y, w: Math.max(8, w), h: s.size * 1.28 };
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach((p) => {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    });
    const pad = (s.size || 3) / 2;
    return { x: x0 - pad, y: y0 - pad, w: Math.max(2, x1 - x0 + pad * 2), h: Math.max(2, y1 - y0 + pad * 2) };
  }

  /** 从最上层往下找命中的 stroke */
  function hitTest(p) {
    for (let i = strokes.length - 1; i >= 0; i -= 1) {
      const b = strokeBounds(strokes[i]);
      const slack = 7;
      if (p.x >= b.x - slack && p.x <= b.x + b.w + slack && p.y >= b.y - slack && p.y <= b.y + b.h + slack) return i;
    }
    return -1;
  }

  /** 在画布上叠一层选中框（虚线 + 四角小方块），只画不存 */
  function drawSelection() {
    if (selected == null) return;
    const s = strokes[selected];
    if (!s) { selected = null; return; }
    const b = strokeBounds(s);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(109, 92, 231, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(109, 92, 231, 0.95)';
    const cs = 5;
    [[b.x - 5, b.y - 5], [b.x + b.w + 5, b.y - 5], [b.x - 5, b.y + b.h + 5], [b.x + b.w + 5, b.y + b.h + 5]]
      .forEach(([x, y]) => ctx.fillRect(x - cs / 2, y - cs / 2, cs, cs));
  }

  function redraw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    strokes.forEach((s) => drawStroke(ctx, s, dpr, null));
    drawSelection();
  }

  function syncSize() {
    if (box.hidden) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.round(rect.width);
    cssH = Math.round(rect.height);
    dpr = nextDpr;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    redraw();
  }

  function pos(ev) {
    const rect = canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType !== 'touch') return;
    ev.preventDefault();
    if (tool === 'select') {
      const p = pos(ev);
      const idx = hitTest(p);
      selected = idx >= 0 ? idx : null;
      if (idx >= 0) {
        snapshot();
        moveState = { idx, start: p, orig: cloneStrokes([strokes[idx]])[0] };
        canvas.style.cursor = 'grabbing';
      } else {
        canvas.style.cursor = 'default';
      }
      redraw();
      return;
    }
    if (tool === 'text') { askText(pos(ev)); return; }
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
    snapshot();
    const type = tool === 'eraser' ? 'pen' : tool;
    drawing = { type, tool, color, size: Number(sizeEl.value) || 3, pts: [pos(ev)] };
    strokes.push(drawing);
    if (type === 'pen') redraw();
  });

  canvas.addEventListener('pointermove', (ev) => {
    const p = pos(ev);
    if (moveState) {
      const dx = p.x - moveState.start.x;
      const dy = p.y - moveState.start.y;
      const s = strokes[moveState.idx];
      if (s) {
        s.pts = moveState.orig.pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
        redraw();
      }
      return;
    }
    if (!drawing) {
      if (tool === 'select') canvas.style.cursor = hitTest(p) >= 0 ? 'grab' : 'default';
      return;
    }
    if (drawing.type === 'pen') {
      const last = drawing.pts[drawing.pts.length - 1];
      if (!last) return;
      if (Math.hypot(p.x - last.x, p.y - last.y) < 1.2) return;
      drawing.pts.push(p);
      drawStroke(ctx, { tool: drawing.tool, type: 'pen', color: drawing.color, size: drawing.size, pts: [last, p] }, dpr, null);
      return;
    }
    // 形状：拖动时整幅重画，让预览跟手
    const p0 = drawing.pts[0];
    let p1 = p;
    if (ev.shiftKey && (drawing.type === 'line' || drawing.type === 'arrow')) {
      const ang = Math.atan2(p.y - p0.y, p.x - p0.x);
      const snap = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(p.x - p0.x, p.y - p0.y);
      p1 = { x: p0.x + Math.cos(snap) * len, y: p0.y + Math.sin(snap) * len };
    } else if (ev.shiftKey) {
      const d = Math.min(Math.abs(p.x - p0.x), Math.abs(p.y - p0.y));
      p1 = { x: p0.x + (p.x >= p0.x ? d : -d), y: p0.y + (p.y >= p0.y ? d : -d) };
    }
    drawing.pts[1] = p1;
    redraw();
  });

  const endDraw = () => {
    if (moveState) {
      moveState = null;
      canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
      return;
    }
    if (drawing && drawing.type !== 'pen') {
      const p0 = drawing.pts[0];
      const p1 = drawing.pts[1] || p0;
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 3) {
        strokes.pop();     // 只是点了一下，没拖出形状，别留个空对象
        undoStack.pop();   // 这次快照也一并撤掉，免得撤销栈被点空白填满
        redraw();
      }
    }
    drawing = null;
  };
  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);

  /* ---- 文字：点一下弹输入框，回车落字 ---- */
  let textInput = null;
  function finishText(commit) {
    if (!textInput) return;
    const input = textInput.el;
    const meta = textInput.meta;
    textInput = null;
    input.remove();
    const value = input.value.trim();
    if (!commit || !value) return;
    snapshot();
    strokes.push({ type: 'text', tool: 'text', color: meta.color, size: meta.size, text: value, pts: [{ x: meta.x, y: meta.y }] });
    redraw();
  }

  function askText(p) {
    finishText(true);
    const boxRect = box.getBoundingClientRect();
    const cRect = canvas.getBoundingClientRect();
    const size = 10 + (Number(sizeEl.value) || 3) * 2;
    const input = document.createElement('input');
    input.className = 'sketch-text-input';
    input.type = 'text';
    input.style.left = (cRect.left - boxRect.left + p.x) + 'px';
    input.style.top = (cRect.top - boxRect.top + p.y) + 'px';
    input.style.fontSize = size + 'px';
    input.style.color = color;
    box.appendChild(input);
    textInput = { el: input, meta: { x: p.x, y: p.y, color, size } };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finishText(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishText(false); }
    });
    input.addEventListener('blur', () => finishText(true));
    requestAnimationFrame(() => input.focus());
  }

  function undo() {
    if (!undoStack.length) { toast('没有可撤销的操作'); return; }
    redoStack.push(cloneStrokes(strokes));
    strokes = undoStack.pop();
    selected = null;
    redraw();
  }
  function redo() {
    if (!redoStack.length) { toast('没有可重做的操作'); return; }
    undoStack.push(cloneStrokes(strokes));
    strokes = redoStack.pop();
    selected = null;
    redraw();
  }

  function deleteSelected() {
    if (selected == null) return false;
    if (!strokes[selected]) { selected = null; return false; }
    snapshot();
    strokes.splice(selected, 1);
    selected = null;
    redraw();
    return true;
  }
  function nudgeSelected(dx, dy) {
    if (selected == null) return false;
    const s = strokes[selected];
    if (!s) { selected = null; return false; }
    if (!nudgeSelected.armed) { snapshot(); nudgeSelected.armed = true; setTimeout(() => { nudgeSelected.armed = false; }, 600); }
    s.pts = s.pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
    redraw();
    return true;
  }

  let clearArmedAt = 0;
  document.getElementById('sketch-undo').addEventListener('click', undo);
  document.getElementById('sketch-redo').addEventListener('click', redo);
  document.getElementById('sketch-clear').addEventListener('click', () => {
    if (!strokes.length) { toast('画布已经是空的'); return; }
    if (performance.now() - clearArmedAt > 2500) {
      clearArmedAt = performance.now();
      toast('再点一次「清空」确认清掉整幅');
      return;
    }
    clearArmedAt = 0;
    snapshot();
    strokes = [];
    selected = null;
    redraw();
    toast('已清空');
  });

  document.querySelectorAll('.sketch-btn[data-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      tool = b.dataset.tool;
      if (tool !== 'select') { selected = null; }
      canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
      document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x === b));
      redraw();
    });
  });

  document.querySelectorAll('.swatch').forEach((b) => {
    b.addEventListener('click', () => {
      color = b.dataset.color;
      document.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
    });
  });

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function exportBlob() {
    const scale = 2;
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cssW * scale));
    out.height = Math.max(1, Math.round(cssH * scale));
    const octx = out.getContext('2d');
    const white = whiteEl.checked;
    if (white) { octx.fillStyle = '#fff'; octx.fillRect(0, 0, out.width, out.height); }
    strokes.forEach((s) => drawStroke(octx, s, scale, white ? '#fff' : null));
    return new Promise((res) => out.toBlob((b) => res(b), 'image/png'));
  }

  document.getElementById('sketch-insert').addEventListener('click', async () => {
    if (!strokes.length) { toast('画布还是空的，先画点什么'); return; }
    if (!state.currentId) { toast('先打开一篇笔记，再插入', true); return; }
    const btn = document.getElementById('sketch-insert');
    btn.disabled = true;
    try {
      finishText(true);
      const blob = await exportBlob();
      if (!blob) { toast('生成图片失败：浏览器没给出数据', true); return; }
      const file = new File([blob], `涂鸦-${stamp()}.png`, { type: 'image/png' });
      const data = await uploadAssetFile(file);
      if (!data) return;
      const value = el.editor.value;
      const start = el.editor.selectionStart;
      const prefix = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
      const markdown = `![涂鸦 ${stamp()}](${data.path})`;
      applyText(value.slice(0, start) + prefix + markdown + '\n' + value.slice(start),
        start + prefix.length + markdown.length + 1);
      el.editor.focus();
      toast('已插入到当前笔记光标处');
      closeSketch();
    } catch (err) {
      toast(`插入失败：${err.message}`, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('sketch-export').addEventListener('click', async () => {
    if (!strokes.length) { toast('画布还是空的，先画点什么'); return; }
    const blob = await exportBlob();
    if (!blob) { toast('导出失败：浏览器没给出图片数据', true); return; }
    const name = '涂鸦-' + stamp() + '.png';
    // 能弹保存对话框就先弹，用户能看见存哪儿；不支持再退回普通下载
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'PNG 图片', accept: { 'image/png': ['.png'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        toast('已保存（' + Math.round(cssW * 2) + '×' + Math.round(cssH * 2) + '）');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;   // 用户点了取消
        // 其它错误（比如容器里禁用了）继续走下载
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('已导出 PNG（' + Math.round(cssW * 2) + '×' + Math.round(cssH * 2) + '）');
  });

  document.getElementById('sketch-copy').addEventListener('click', async () => {
    if (!strokes.length) { toast('画布还是空的，先画点什么'); return; }
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('unsupported');
      const blob = await exportBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('已复制到剪贴板，可直接粘贴');
    } catch {
      toast('这个环境不允许直接写剪贴板，请用「导出 PNG」', true);
    }
  });

  function openSketch() {
    box.hidden = false;
    syncSize();
    requestAnimationFrame(syncSize);
  }
  function closeSketch() {
    finishText(true);
    if (drawing) drawing = null;
    box.hidden = true;
  }
  openBtn.addEventListener('click', openSketch);
  document.getElementById('sketch-close').addEventListener('click', closeSketch);
  window.addEventListener('resize', () => { if (!box.hidden) syncSize(); });

  // 画板打开时，键盘归画板管：Esc 关闭、Ctrl+Z/Y 撤销重做，别让编辑器抢走
  window.addEventListener('keydown', (ev) => {
    if (box.hidden) return;
    const ctrl = ev.ctrlKey || ev.metaKey;
    const key = String(ev.key || '').toLowerCase();
    if (key === 'escape') {
      if (textInput) return;     // 正在写字，Esc 交给输入框自己取消
      ev.preventDefault();
      ev.stopPropagation();
      closeSketch();
      return;
    }
    if (ctrl && (key === 'z' || key === 'y')) {
      ev.preventDefault();
      ev.stopPropagation();
      if (key === 'y' || (key === 'z' && ev.shiftKey)) redo();
      else undo();
      return;
    }
    if (textInput) return;       // 输入框里按键归输入框
    if (selected != null && (key === 'delete' || key === 'backspace')) {
      ev.preventDefault();
      ev.stopPropagation();
      deleteSelected();
      return;
    }
    if (selected != null && (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown')) {
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.shiftKey ? 10 : 1;
      if (key === 'arrowleft') nudgeSelected(-step, 0);
      else if (key === 'arrowright') nudgeSelected(step, 0);
      else if (key === 'arrowup') nudgeSelected(0, -step);
      else nudgeSelected(0, step);
    }
  }, true);
})();
