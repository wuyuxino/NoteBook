/* NoteBook 前端｜面板宽度 / 主题 / 滚动同步
 * 原 app.js 第 6342–6753 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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

const THEME_ORDER = ['dark', 'light', 'paper', 'green', 'slate'];

const THEME_LABEL = { dark: '深色', light: '浅色', paper: '暖纸', green: '护眼绿', slate: '灰蓝' };

function nextTheme() {
  const cur = document.documentElement.dataset.theme || 'dark';
  const i = THEME_ORDER.indexOf(cur);
  return THEME_ORDER[(i + 1) % THEME_ORDER.length];
}

/** 主题按钮用 title + data-theme 驱动三个图标显隐（图标在 CSS 里切，别用 svg.hidden） */
function syncThemeButton() {
  const btn = el.btnTheme;
  if (!btn) return;
  const cur = document.documentElement.dataset.theme || 'dark';
  btn.dataset.theme = cur;
  btn.title = `主题：${THEME_LABEL[cur] || cur}（点一下切到${THEME_LABEL[nextTheme()]}）`;
  btn.setAttribute('aria-label', btn.title);
}

function applyTheme(theme) {
  const safe = THEME_ORDER.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = safe;
  localStorage.setItem(LS.theme, safe);
  syncThemeButton();
  // 底栏的主题浮层里打勾的那一项要跟着换（浮层在 09-extras 里，没加载就跳过）
  try { if (typeof window.nbThemeSync === 'function') window.nbThemeSync(); } catch { /* 忽略 */ }
  // 流程图是用主题色画成 SVG 的，换主题要重画一次
  if (state.currentId) {
    window.mermaidReady = false;
    renderPreview(true);   // 换主题：整篇重画，旧的 SVG 节点不能复用
  }
}

/* ---------- 紧凑列表：行高压到约 34px，日期/字数收进 title 悬停 ---------- */

const LS_COMPACT = 'nb_compact';

function applyCompact(on) {
  const on2 = !!on;
  document.body.classList.toggle('compact-list', on2);
  localStorage.setItem(LS_COMPACT, on2 ? '1' : '0');
  if (el.btnCompact) {
    el.btnCompact.classList.toggle('on', on2);
    el.btnCompact.setAttribute('aria-pressed', on2 ? 'true' : 'false');
    el.btnCompact.title = on2 ? '紧凑列表：已开启（再点恢复舒适行高）' : '紧凑列表：行高更小，日期和字数收进悬停提示';
  }
  renderList();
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
  applyCompact(localStorage.getItem(LS_COMPACT) === '1');
  applyMode(localStorage.getItem(LS.mode) || 'split');
  bindSplitScrollSync();
  bindTodayGoal();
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
