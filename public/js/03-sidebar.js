/* NoteBook 前端｜侧栏树 / 预览重建调度
 * 原 app.js 第 1146–1935 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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

/** 所有分类是不是都已经折叠了（没有分类时按「没折叠」算，点一下先折叠） */
function allFoldersCollapsed() {
  return state.folders.length > 0 && state.folders.every((f) => state.collapsed.has(f));
}

/** 按钮是「折叠/展开」二合一：图标和提示按当前状态换，点一下总是做「另一件事」 */
function syncFoldAllButton() {
  const btn = el.btnFoldAll;
  if (!btn) return;
  const collapsed = allFoldersCollapsed();
  const label = collapsed ? '展开全部分类' : '折叠全部分类';
  if (btn.title !== label) btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.dataset.state = collapsed ? 'collapsed' : 'expanded';
  const icoCollapse = btn.querySelector('.ico-collapse');
  const icoExpand = btn.querySelector('.ico-expand');
  // 注意：svg 不是 HTMLElement，`svg.hidden = true` 只是挂了个普通 JS 属性，不会变成 hidden 特性，
  // 样式一点也不变（实测两个图形同时存在、永远只看到第一个）。必须走特性。
  if (icoCollapse) toggleHiddenAttr(icoCollapse, collapsed);
  if (icoExpand) toggleHiddenAttr(icoExpand, !collapsed);
}

/** 用 hidden 特性而不是 .hidden 属性（SVG 元素没有反射的 hidden 属性） */
function toggleHiddenAttr(node, hide) {
  if (hide) node.setAttribute('hidden', '');
  else node.removeAttribute('hidden');
}

function toggleFoldAll() {
  if (allFoldersCollapsed()) expandAllFolders();
  else collapseAllFolders();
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
        setNoteName(noteBase(res.id));
      }
      if (state.selectedFolder === noteParent(drag.id)) state.selectedFolder = toFolder;
      expandTo(toFolder);
      await refreshNotes();
      toast(`已移动到「${where}」${linksTail(res)}`);
    } else {
      const res = await api('/api/folder/move', jsonPost({ path: drag.id, toFolder }));
      if (state.currentId && state.currentId.startsWith(`${drag.id}/`)) {
        state.currentId = res.path + state.currentId.slice(drag.id.length);
        localStorage.setItem(LS.last, state.currentId);
        setNoteName(noteBase(state.currentId));
      }
      if (state.selectedFolder === drag.id || state.selectedFolder.startsWith(`${drag.id}/`)) {
        state.selectedFolder = res.path + state.selectedFolder.slice(drag.id.length);
      } else {
        state.selectedFolder = res.path;
      }
      expandTo(res.path);
      await refreshNotes();
      toast(`分类已移动到「${where}」${linksTail(res)}`);
    }
  } catch (err) {
    toast(`移动失败：${err.message}`, true);
  }
}

/** 收藏状态变了：把所有渲染了这篇笔记的地方（左侧列表行 + 抽屉行）一次对齐 */
function syncStarUI(id) {
  if (!id) return;
  const on = isStarred(id);
  const label = on ? '取消收藏' : '收藏';
  const glyph = on ? '★' : '☆';
  // 顶栏右上角那颗星也跟着走（同一篇笔记）
  if (typeof syncNoteStar === 'function' && id === state.currentId) syncNoteStar();
  document.querySelectorAll('.note-item[data-id]').forEach((row) => {
    if (row.dataset.id !== id) return;
    row.classList.toggle('is-starred', on);
    const s = row.querySelector('.star-btn');
    if (!s) return;
    s.classList.toggle('on', on);
    s.textContent = glyph;
    s.title = label;
  });
  document.querySelectorAll('.drawer-note-row[data-id]').forEach((row) => {
    if (row.dataset.id !== id) return;
    const s = row.querySelector('.star-btn');
    if (!s) return;
    s.classList.toggle('on', on);
    s.textContent = glyph;
    s.title = label;
  });
}

function noteRow(note, depth) {
  const row = document.createElement('div');
  row.className = 'note-item tree-note' + (note.id === state.currentId ? ' active' : '');
  row.dataset.id = note.id;
  // 紧凑模式会把日期/字数那行收起来，所以这两项始终挂在悬停提示里
  row.title = `${note.id}\n${fmtTime(note.mtime)} · ${note.size} 字`;
  // 目录行的文字起点 = padding(4+d*16) + 箭头 14 + 间隔 + 图标 15 + 间隔 ≈ 41 + d*16，
  // 所以笔记标题用「父目录文字 + 16px」对齐，子项不再比父目录更靠左（以前是 10+d*16，反了 13px）
  row.style.paddingLeft = `${depth > 0 ? 41 + depth * 16 : 10}px`;
  if (depth > 0) {
    row.classList.add('has-guide');
    row.style.setProperty('--guide', `${11 + (depth - 1) * 16}px`);
  }

  const title = document.createElement('div');
  title.className = 'note-item-title';
  title.textContent = noteBase(note.id);

  const meta = document.createElement('div');
  meta.className = 'note-item-meta';
  // 日期靠左、字数靠右：两段各占一头，扫列表时数位对齐、不会因为字数位数不同而参差
  const metaDate = document.createElement('span');
  metaDate.className = 'note-item-date';
  metaDate.textContent = fmtTime(note.mtime);
  const metaWords = document.createElement('span');
  metaWords.className = 'note-item-words';
  metaWords.textContent = `${note.size} 字`;
  meta.append(metaDate, metaWords);

  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'star-btn' + (isStarred(note.id) ? ' on' : '');
  star.title = isStarred(note.id) ? '取消收藏' : '收藏';
  star.textContent = isStarred(note.id) ? '★' : '☆';
  // 收藏态另给行一个类：列表里用左侧一小条琥珀色细线表示「这篇收藏了」，
  // 比一整列空心星星安静得多（星本身只在 hover / 选中时露出来）
  row.classList.toggle('is-starred', isStarred(note.id));
  star.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    toggleStar(note.id); // 内部会调用 syncStarUI，列表和抽屉一起刷新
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

  row.addEventListener('click', (ev) => {
    // Ctrl/⌘ 点＝逐个加减选，Shift 点＝从上一个锚点连选一段
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      toggleSel(note.id);
      return;
    }
    if (ev.shiftKey) {
      ev.preventDefault();
      selectRangeTo(note.id);
      return;
    }
    if (state.sel.size) clearSel();
    openNote(note.id);
  });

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
    el.tagPanel.classList.remove('expanded');
    return;
  }
  el.tagPanel.hidden = false;
  const expanded = state.tagsExpanded === true;
  el.tagPanel.classList.toggle('expanded', expanded);

  // 收起态只露两行：本篇用到的标签 + 正在筛的那个排前面，其余收进「＋N」
  // （展开态仍按频次全量铺开；state.tags 始终是全量，搜索的 tag: 补全不受影响）
  const curNote = state.currentId ? state.notes.find((n) => n.id === state.currentId) : null;
  const mine = new Set((curNote && Array.isArray(curNote.tags) ? curNote.tags : []).map((t) => String(t).toLowerCase()));
  let ordered = state.tags;
  if (!expanded) {
    const activeArr = [];
    const mineArr = [];
    const back = [];
    for (const t of state.tags) {
      const k = t.tag.toLowerCase();
      if (k === active) activeArr.push(t);
      else if (mine.has(k)) mineArr.push(t);
      else back.push(t);
    }
    ordered = [...activeArr, ...mineArr, ...back];
  }

  const frag = document.createDocumentFragment();
  for (const t of ordered) {
    const k = t.tag.toLowerCase();
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip' + (k === active ? ' active' : '');
    // 打标记：本篇用到的 / 正在筛的，折叠时优先保住
    if (!expanded && (k === active || mine.has(k))) chip.dataset.keep = '1';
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

  const moreChip = (text, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tag-chip tag-more';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  };

  // 展开态：全部铺开、限高自己滚，末尾给个「收起」
  if (expanded) {
    el.tagList.appendChild(moreChip('收起', '把标签行收回两行', () => {
      state.tagsExpanded = false;
      renderTags();
    }));
    return;
  }

  // 收起态：两行（24×2 + gap 5 = 53），超出的收进「＋N」
  // 折叠顺序是先丢「非本篇」的，本篇标签和正在筛的那个尽量保住
  const LIMIT = 54;
  const dropTail = () => {
    const kids = el.tagList.children;
    for (let i = kids.length - 1; i >= 0; i -= 1) {
      const c = kids[i];
      if (c.classList.contains('tag-more')) continue;
      if (c.dataset.keep !== '1') { c.remove(); return true; }
    }
    const tail = el.tagList.lastElementChild;
    if (tail && !tail.classList.contains('tag-more') && kids.length > 1) { tail.remove(); return true; }
    return false;
  };
  while (el.tagList.scrollHeight > LIMIT && dropTail()) { /* 继续裁 */ }
  const hiddenCount = state.tags.length - el.tagList.children.length;
  if (hiddenCount > 0) {
    const more = moreChip(`+${hiddenCount}`, `还有 ${hiddenCount} 个标签，点开展开全部`, () => {
      state.tagsExpanded = true;
      renderTags();
    });
    el.tagList.appendChild(more);
    while (el.tagList.scrollHeight > LIMIT && dropTail()) {
      more.textContent = `+${state.tags.length - (el.tagList.children.length - 1)}`;
    }
  }
}

/** 顶栏面包屑：当前笔记所在分类逐级列出，点某级就跳到那个分类
 *  只在分类层级 ≥1 时显示，根目录笔记留空（少一行噪音） */
function renderNoteCrumb() {
  const box = el.noteCrumb;
  if (!box) return;
  const finish = () => { if (typeof fitNoteTitle === 'function') fitNoteTitle(); };
  const id = state.currentId;
  if (!id) { box.textContent = ''; box.hidden = true; finish(); return; }
  const dir = noteParent(id);
  if (!dir) { box.textContent = ''; box.hidden = true; finish(); return; }
  const segs = dir.split('/');
  const frag = document.createDocumentFragment();
  segs.forEach((name, i) => {
    if (i) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '›';
      frag.appendChild(sep);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'crumb-part';
    b.textContent = name;
    b.title = `定位到分类「${segs.slice(0, i + 1).join(' / ')}」`;
    b.dataset.folder = segs.slice(0, i + 1).join('/');
    frag.appendChild(b);
  });
  box.textContent = '';
  box.appendChild(frag);
  box.hidden = false;
  finish();
}

function renderList() {
  renderNoteCrumb();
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
  syncSelAfterRender();
  setDocTitle(state.currentId);
  syncFoldAllButton();
}

/* ================================================================
 *  侧栏多选 + 批量操作
 * ================================================================ */

function selAliveIds() {
  const alive = new Set(state.notes.map((n) => n.id));
  for (const id of [...state.sel]) if (!alive.has(id)) state.sel.delete(id);
  return [...state.sel];
}

function toggleSel(id) {
  if (state.sel.has(id)) state.sel.delete(id);
  else state.sel.add(id);
  state.selAnchor = id;
  paintSel();
}

function selectRangeTo(id) {
  const ids = state.notes.map((n) => n.id);
  const a = ids.indexOf(state.selAnchor);
  const b = ids.indexOf(id);
  if (a < 0 || b < 0) {
    toggleSel(id);
    return;
  }
  const [lo, hi] = a < b ? [a, b] : [b, a];
  for (let i = lo; i <= hi; i += 1) state.sel.add(ids[i]);
  state.selAnchor = id;
  paintSel();
}

function clearSel() {
  if (!state.sel.size) return;
  state.sel.clear();
  state.selAnchor = null;
  paintSel();
}

function paintSel() {
  for (const row of el.list.querySelectorAll('.note-item')) {
    row.classList.toggle('sel', state.sel.has(row.dataset.id));
  }
  renderSelBar();
}

/** 列表重建后：清掉已不存在的选中项，把高亮和计数补回去 */
function syncSelAfterRender() {
  selAliveIds();
  paintSel();
}

function selBar() {
  let bar = document.getElementById('sel-bar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'sel-bar';
  bar.className = 'sel-bar';
  bar.hidden = true;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', '批量操作');
  bar.innerHTML = '<span class="sel-count" aria-live="polite"></span>'
    + '<button type="button" data-batch="move" title="移动到某个分类">移动到…</button>'
    + '<button type="button" data-batch="tag" title="给每篇追加一个 #标签">加标签</button>'
    + '<button type="button" data-batch="del" class="danger" title="移到回收站">删除</button>'
    + '<button type="button" data-batch="clear" class="ghost">取消</button>';
  bar.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-batch]');
    if (!btn) return;
    ev.stopPropagation();
    onSelAction(btn.dataset.batch);
  });
  document.body.appendChild(bar);
  return bar;
}

function renderSelBar() {
  const bar = selBar();
  const n = state.sel.size;
  bar.hidden = n === 0;
  if (n) bar.querySelector('.sel-count').textContent = `已选 ${n} 篇`;
}

async function onSelAction(act) {
  const ids = [...state.sel];
  if (!ids.length) return;
  if (act === 'clear') { clearSel(); return; }
  if (act === 'del') {
    if (!window.confirm(`确定删除这 ${ids.length} 篇吗？\n\n都会被移到 notes\\.trash 回收站，可以手动找回。`)) return;
    let ok = 0;
    let fail = 0;
    await flushSave();
    for (const id of ids) {
      try {
        await api(`/api/note?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        ok += 1;
        if (id === state.currentId) {
          state.currentId = null;
          state.editSeq = 0;
          state.savedSeq = 0;
          localStorage.removeItem(LS.last);
          showWorkspace(false);
        }
      } catch { fail += 1; }
    }
    state.sel.clear();
    await refreshNotes();
    toast(`已删除 ${ok} 篇${fail ? `，${fail} 篇失败` : ''}`);
    return;
  }
  if (act === 'move') {
    const target = await askText({
      title: `把 ${ids.length} 篇移动到哪里？`,
      value: '',
      hint: '填分类路径（如 智慧转播/激光测距）；填 / 表示根目录',
      okText: '移动',
    });
    if (target === null) return;
    const to = target.trim() === '/' ? '' : target.trim();
    let ok = 0;
    let fail = 0;
    let links = 0;
    await flushSave();
    for (const id of ids) {
      try {
        const res = await api('/api/note/move', jsonPost({ id, toFolder: to }));
        ok += 1;
        links += res.links || 0;
        if (state.currentId === id && res.id) state.currentId = res.id;
      } catch { fail += 1; }
    }
    state.sel.clear();
    await refreshNotes();
    toast(`已移动 ${ok} 篇到「${to || '根目录'}」${fail ? `，${fail} 篇失败` : ''}${links ? `，同步 ${links} 处双链` : ''}`);
    return;
  }
  if (act === 'tag') {
    const raw = await askText({
      title: `给 ${ids.length} 篇加标签`,
      value: '',
      hint: '标签名，不用带 #；已有的会跳过',
      okText: '添加',
    });
    if (raw === null) return;
    const tag = raw.trim().replace(/^#+/, '');
    if (!tag) return;
    await flushSave();
    try {
      const res = await api('/api/notes/tag', jsonPost({ ids, tag }));
      state.sel.clear();
      await refreshNotes();
      // 当前笔记被改过就重载一次，别让编辑器里还是旧正文
      if (res.changed && res.changed.includes(state.currentId)) {
        const data = await api(`/api/note?id=${encodeURIComponent(state.currentId)}`);
        el.editor.value = data.content;
        resetCharsBaseline(state.currentId, data.content);
        state.fileStat = { mtime: data.mtime };
        state.editSeq = 0;
        state.savedSeq = 0;
        renderPreview(true);
        updateWordCount();
      }
      toast(`已给 ${res.ok} 篇加上 #${tag}${res.skipped ? `，${res.skipped} 篇本来就有` : ''}${res.failed ? `，${res.failed} 篇失败` : ''}`);
    } catch (err) {
      toast(`加标签失败：${err.message}`, true);
    }
  }
}

// Esc 取消多选（其它面板自己也会处理 Esc，这里只在有选中时动手）
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && state.sel.size) clearSel();
});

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

  // SVG 按 viewBox 比例估的高度，只当作下限：图下面还挂着说明文字 / 图例时，
  // 只按 viewBox 算会把整块压矮，结果就是块里出现内部滚动条（导出的 PDF 里更是直接看不全）
  let svgTarget = 0;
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
      svgTarget = Math.round(avail * vb[3] / vb[2]) + Math.round(padY) + 6;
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
    if (svgTarget) {
      setFrameHeight(frame, svgTarget);
      return;
    }
    const restore = (keep && keep !== '0px') ? keep : '300px';
    frame.style.height = restore;
    fittedFrames.set(frame, parseInt(restore, 10) || 300);
    return;
  }
  setFrameHeight(frame, Math.max(h + 6, svgTarget));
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

/** 把节点克隆一份、剥掉「渲染后由脚本补上去」的东西，再拿去做签名比较。
 *  这些运行时装饰只存在于当前 DOM 里，新渲染出来的节点没有，直接比 outerHTML 必然不等：
 *  - .tbl-tools / .tbl-del（表格的「＋行/＋列」和「×」按钮）＋ data-nb-tools 标记
 *  - img.img-block（独立成段图片补的 class；classList.remove 还会留下空的 class=""）
 *  - iframe 上量出来的 height 样式、mermaid 的 data-processed */
function cleanNodeForSig(node) {
  const c = node.cloneNode(true);
  c.querySelectorAll('.tbl-tools, .tbl-del').forEach((n) => n.remove());
  c.querySelectorAll('[data-nb-tools]').forEach((n) => n.removeAttribute('data-nb-tools'));
  if (c.removeAttribute) c.removeAttribute('data-nb-tools');   // 根节点自己也可能带
  c.querySelectorAll('img.img-block').forEach((im) => {
    im.classList.remove('img-block');
    if (!im.classList.length) im.removeAttribute('class');
  });
  c.querySelectorAll('iframe[style]').forEach((f) => f.removeAttribute('style'));
  c.querySelectorAll('[data-processed]').forEach((n) => n.removeAttribute('data-processed'));
  // 图片加载态是运行时状态（data-img = load/ok/fail），不能进块签名，
  // 否则每张图刚加载完签名就变，增量渲染会误判成「这块变了」而整块重建、图片重新解码闪一下
  c.querySelectorAll('[data-img]').forEach((n) => n.removeAttribute('data-img'));
  c.querySelectorAll('[class=""]').forEach((n) => n.removeAttribute('class'));
  if (c.getAttribute && c.getAttribute('class') === '') c.removeAttribute('class');
  return c;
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
  let s = cleanNodeForSig(node).outerHTML || '';
  s = s.replace(/ style="height:[^"]*"/g, '');          // iframe 量出来的高度
  s = s.replace(/ data-processed="[^"]*"/g, '');        // mermaid 渲染标记
  s = s.replace(/ class=""/g, '');                      // classList.remove 之后留下的空 class
  return s.length + '|' + s.slice(0, 96) + '|' + s.slice(-96);
}

/** 按块增量更新预览：只重建真正变了的块，其余节点原地保留。
 *  全量 innerHTML 重建会让 html iframe 重新加载、图片重新解码、表格重新排版，
 *  连续输入时右侧就会一直闪。
 *  注意：比对前**不要**去改当前 DOM（比如摘 img-block 的 class）——那会顺手改出新状态，
 *  自己跟自己打架；运行时装饰统一由 cleanNodeForSig 在克隆体上剥掉。 */
function patchPreview(nextHtml) {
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

let lastColsSig = null;

function renderPreview(full = false) {
  if (blockEditState || cellEditState || inlineEditState) return;   // 正在就地编辑时不要重绘，否则编辑框会被冲掉
  // 表格列宽指令行（<!-- nb:cols … -->）变了必须整篇重建：patchPreview 的签名比较
  // 认不出 colgroup 的变化，撤销/手改指令行后列宽会停在旧值
  const colsSig = (el.editor.value.match(/<!--\s*nb:cols\s+[^>]*-->/gi) || []).join('|');
  if (colsSig !== lastColsSig) { lastColsSig = colsSig; full = true; }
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
  if (typeof decorateTables === 'function') decorateTables();   // 管道表挂上「＋行 / ＋列 / ×」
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
  renderTodayGoal();
}

/* ---------- 今日写作进度（本地累计，只记「新增」字数） ----------
 * 每次保存时对比这篇上一次保存的字数，正数差值累加进当天的桶；
 * 存在 localStorage（`nb_today_chars`），跨刷新 / 重开还在，换天自动清零。
 * 目标默认 2000 字，双击状态栏那条进度可以改。 */
const TODAY_GOAL_KEY = 'nb_goal_chars';
const TODAY_CHARS_KEY = 'nb_today_chars';

function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function todayGoalChars() {
  const v = Number(localStorage.getItem(TODAY_GOAL_KEY));
  return Number.isFinite(v) && v > 0 ? v : 2000;
}

function readTodayBucket() {
  try {
    const raw = JSON.parse(localStorage.getItem(TODAY_CHARS_KEY) || '{}');
    if (raw && raw.date === todayKey() && Number.isFinite(raw.chars)) return raw;
  } catch { /* 坏数据当没有 */ }
  return { date: todayKey(), chars: 0 };
}

function addTodayChars(delta) {
  if (!delta || delta < 0) return;
  const bucket = readTodayBucket();
  bucket.chars += delta;
  try { localStorage.setItem(TODAY_CHARS_KEY, JSON.stringify(bucket)); } catch { /* 配额满了就算了 */ }
  renderTodayGoal();
}

/* 每篇「上一次保存时的字数」基线：只有比它多出来的部分才算今天新写的。
 * 整篇换内容（打开另一篇 / 磁盘重载 / 历史回滚）时要重置，避免把旧内容算成今天写的。 */
const charsBaseline = new Map();

function plainCharCount(text) {
  return (text || '').replace(/\s/g, '').length;
}

function resetCharsBaseline(id, content) {
  if (!id) return;
  charsBaseline.set(id, plainCharCount(content));
}

function bumpTodayFromSave(id, content) {
  if (!id) return;
  const now = plainCharCount(content);
  const prev = charsBaseline.get(id);
  if (typeof prev === 'number' && now > prev) addTodayChars(now - prev);
  charsBaseline.set(id, now);
}

function renderTodayGoal() {
  if (!el.todayGoal) return;
  const bucket = readTodayBucket();
  const goal = todayGoalChars();
  const pct = Math.max(0, Math.min(100, (bucket.chars / goal) * 100));
  el.todayGoal.hidden = false;
  el.todayGoal.classList.toggle('done', bucket.chars >= goal);
  if (el.todayGoalBar) el.todayGoalBar.style.width = `${pct}%`;
  if (el.todayGoalText) el.todayGoalText.textContent = `今日 ${bucket.chars} / ${goal} 字`;
  el.todayGoal.title = `今日累计新增 ${bucket.chars} 字，目标 ${goal} 字（双击改目标）`;
}

/** 双击状态栏那条进度改目标字数；留空恢复默认 2000 */
function bindTodayGoal() {
  if (!el.todayGoal) return;
  el.todayGoal.addEventListener('dblclick', () => {
    const cur = String(todayGoalChars());
    const input = window.prompt('今日写作目标（字数，留空恢复 2000）', cur);
    if (input === null) return;
    const n = Number(input.replace(/[^\d]/g, ''));
    if (input.trim() === '' || !Number.isFinite(n) || n <= 0) localStorage.removeItem(TODAY_GOAL_KEY);
    else localStorage.setItem(TODAY_GOAL_KEY, String(Math.min(99999, Math.round(n))));
    renderTodayGoal();
    toast(`今日目标：${todayGoalChars()} 字`);
  });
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

/** 程序化改写正文并保持光标位置
 *  opts.force = true：这次的改动一定要进撤销栈（点按钮插入内容块 / 表情 / 计算器结果等，
 *  此时焦点在按钮上，不强制的话会退化成整段赋值，Ctrl+Z 就撤不掉） */
function applyText(newValue, caret, opts) {
  const ed = el.editor;
  const oldValue = ed.value;
  // 尽量走「最小差异 + execCommand('insertText')」：整段赋值 el.editor.value 会清空浏览器原生撤销栈，
  // 结果就是刚敲完一句话按回车（列表续行、加粗、粘贴转表等）之后，Ctrl+Z 一点反应都没有。
  // 焦点在编辑区、预览区（点表格格内编辑 / 点预览里的块）或空焦点时都可以这样写；
  // 焦点在命令面板等输入框里时默认仍走整段赋值，免得抢焦点。
  const force = !!(opts && opts.force);
  const ae = document.activeElement;
  const focusOk = force || ae === ed || !ae || ae === document.body || (el.preview && el.preview.contains(ae));
  if (newValue !== oldValue && focusOk && typeof replaceEditorText === 'function') {
    const max = Math.min(oldValue.length, newValue.length);
    let p = 0;
    while (p < max && oldValue[p] === newValue[p]) p += 1;
    let tail = 0;
    while (tail < max - p && oldValue[oldValue.length - 1 - tail] === newValue[newValue.length - 1 - tail]) tail += 1;
    const oldMid = oldValue.length - p - tail;
    const newMid = newValue.length - p - tail;
    const text = newValue.slice(p, newValue.length - tail);
    // 改动太大（清理 HTML、整篇替换）就不折腾撤销栈了，直接赋值更快
    if (newMid < 20000) {
      if (Array.isArray(caret)) {
        if (replaceEditorText(text, p, p + oldMid, caret[0], caret[1])) { markEdited(); return; }
      } else if (typeof caret === 'number') {
        if (replaceEditorText(text, p, p + oldMid, caret, caret)) { markEdited(); return; }
      } else if (replaceEditorText(text, p, p + oldMid)) {
        markEdited();
        return;
      }
    }
  }
  el.editor.value = newValue;
  if (Array.isArray(caret)) {
    el.editor.setSelectionRange(caret[0], caret[1]);
  } else if (typeof caret === 'number') {
    el.editor.setSelectionRange(caret, caret);
  }
  markEdited();
}

/* ================================================================
 *  侧栏底栏「更多」：19 个图标收进一个浮层，按 内容 / 工具 / 视图 分组
 * ================================================================ */

(() => {
  const btn = document.getElementById('btn-foot-more');
  const menu = document.getElementById('foot-more-menu');
  if (!btn || !menu) return;

  const open = () => {
    menu.hidden = false;
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
  };
  const close = () => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.classList.remove('on');
    btn.setAttribute('aria-expanded', 'false');
  };

  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (menu.hidden) open(); else close();
  });
  // 菜单项本身还有各自的点击处理（开抽屉 / 弹面板），先让它跑完再关浮层
  menu.addEventListener('click', (ev) => {
    if (ev.target.closest('button')) setTimeout(close, 0);
  });
  document.addEventListener('click', close);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
})();

/* ================================================================
 *  顶栏面包屑：点某一级 → 侧栏定位到该分类并展开
 * ================================================================ */

(() => {
  const box = document.getElementById('note-crumb');
  if (!box) return;
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('.crumb-part');
    if (!b) return;
    const folder = b.dataset.folder || '';
    if (!folder) return;
    state.selectedFolder = folder;
    expandTo(folder);
    renderList();
    const row = el.list && el.list.querySelector(`.tree-row[data-path="${folder.replace(/"/g, '\\"')}"]`);
    if (row) {
      el.list.scrollTop = Math.max(0, row.offsetTop - el.list.clientHeight / 3);
      row.classList.add('flash');
      setTimeout(() => row.classList.remove('flash'), 900);
    }
  });
})();
