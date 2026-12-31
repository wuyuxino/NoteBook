/* NoteBook 前端｜搜索替换 / 历史 / 灯箱 / 涂鸦板等
 * 原 app.js 第 6754–8299 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

/* ================================================================
 *  全文搜索增强 / 查找替换 / 历史版本 / 图片放大 / 快捷键面板
 * ================================================================ */

/* ---------- 1. 全文搜索：下拉面板 + 预览内高亮跳转 ---------- */

let searchPanelTimer = null;
let searchReqSeq = 0;          // 搜索请求序号：过期的在途结果直接丢弃，避免旧响应覆盖新面板
let searchInFlight = null;     // 当前在途的搜索 Promise，Enter 可复用而不是重复发起
let searchInFlightQuery = '';  // 在途请求对应的搜索词，词变了不复用

let searchHistOpen = false;

/* ---------- 搜索语法（与 server.js 的 parseSearchQuery 同口径） ----------
 * tag:工作  path:分类  title:笔记名  before:2026-12  after:2026-01
 * date:2026-12  has:image  todo:open|done  link:笔记名  orphan:  "精确短语"  -排除词
 * 前端这份只干两件事：挑出该高亮的自由词、把生效的过滤条件显示成小标签。
 */
const SEARCH_SYNTAX_KEYS = new Set(['tag', 'path', 'in', 'title', 'before', 'after', 'date', 'has', 'todo', 'link', 'orphan']);

function parseSearchInput(raw) {
  const terms = [];      // 需要高亮的自由词（不含过滤项）
  const chips = [];      // 面板顶部展示的生效条件
  const src = String(raw || '').trim();
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[1] != null) {
      const p = m[1].trim();
      if (p) { terms.push(p.toLowerCase()); chips.push({ kind: 'phrase', text: `“${p}”`, neg: false }); }
      continue;
    }
    let word = m[2];
    let neg = false;
    if (word.length > 1 && word.startsWith('-')) { neg = true; word = word.slice(1); }
    const kv = /^([A-Za-z]+):(.*)$/.exec(word);
    const key = kv ? kv[1].toLowerCase() : '';
    if (kv && SEARCH_SYNTAX_KEYS.has(key)) {
      // orphan: 后面可以什么都不写，标签就显示成 `orphan:` 本身
      chips.push({ kind: key, text: kv[2] ? `${key}:${kv[2]}` : `${key}:`, neg });
      continue;
    }
    if (neg) { chips.push({ kind: 'neg', text: `−${word}`, neg: true }); continue; }
    terms.push(word.toLowerCase());
  }
  return { terms, chips };
}

/** 面板顶部：把生效的过滤条件画成一排小标签（纯自由词查询不显示） */
function renderSearchChips(chips) {
  const visible = chips.filter((c) => c.kind !== 'text');
  if (!visible.length) return '';
  return '<div class="search-chips">' + visible.map((c) => `<span class="search-chip${c.neg ? ' neg' : ''}">`
    + `${escapeHtml(c.text)}</span>`).join('') + '</div>';
}

function closeSearchPanel() {
  if (!el.searchPanel) return;
  el.searchPanel.hidden = true;
  el.searchPanel.textContent = '';
  searchHistOpen = false;
}

/* ---------- 1b. 最近搜索：空白时点搜索框就列出来 ---------- */

const SEARCH_HISTORY_KEY = 'nb.searchHistory';
const SEARCH_HISTORY_MAX = 5;

function loadSearchHistory() {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter((x) => typeof x === 'string' && x.trim()).slice(0, SEARCH_HISTORY_MAX);
  } catch {
    return [];                       // 隐私模式 / 坏数据：当成没有历史
  }
}

function saveSearchHistory(list) {
  try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list)); } catch { /* 忽略 */ }
}

/** 记一条查询：去重后插到最前，只留 5 条 */
function rememberSearch(query) {
  const q = String(query || '').trim();
  if (!q) return;
  const list = loadSearchHistory().filter((x) => x !== q);
  list.unshift(q);
  saveSearchHistory(list.slice(0, SEARCH_HISTORY_MAX));
}

/* 搜索语法速查：以前全塞在 placeholder 里（88 个字，框内只有 237px，尾部直接被截掉），
 * 现在改成聚焦时才铺出来的小面板，点一下就插进输入框 */
const SEARCH_SYNTAX_HINTS = [
  ['tag:', '标签'],
  ['path:', '分类'],
  ['title:', '标题'],
  ['before:', '早于'],
  ['after:', '晚于'],
  ['has:image', '有图'],
  ['todo:open', '未完成'],
  ['link:', '链接到'],
  ['orphan:', '孤立'],
  ['"', '短语'],
  ['-', '排除'],
];

function searchSyntaxHtml() {
  return '<div class="search-head search-head-syn"><span>搜索语法</span>'
    + '<span class="search-head-hint">点一下插进输入框</span></div>'
    + '<div class="search-syn">'
    + SEARCH_SYNTAX_HINTS.map(([k, label]) => '<button type="button" class="search-syn-item"'
      + ` data-syn="${escapeHtml(k)}"><code>${escapeHtml(k)}</code>${label}</button>`).join('')
    + '</div>';
}

function renderSearchHistory() {
  if (!el.searchPanel) return false;
  const list = loadSearchHistory();
  // 没有历史时只有「正在用搜索框」才铺语法速查，免得清空输入就弹一块东西出来
  const focused = document.activeElement === el.search;
  if (!list.length && !focused) return false;
  const hist = list.length
    ? '<div class="search-head search-head-hist"><span>最近搜索</span>'
      + '<button type="button" class="search-head-act" data-act="clear">清空</button></div>'
      + list.map((q, i) => `<button type="button" class="search-row" data-hist="${i}">`
        + `<span class="search-row-head"><b>${escapeHtml(q)}</b>`
        + '<span class="search-row-hint">最近</span></span>'
        + '</button>').join('')
    : '';
  el.searchPanel.innerHTML = hist + searchSyntaxHtml();
  el.searchPanel.hidden = false;
  searchHistOpen = list.length > 0;
  return true;
}

el.searchPanel.addEventListener('click', (event) => {
  const syn = event.target.closest('[data-syn]');
  if (syn) {
    event.preventDefault();
    const text = syn.dataset.syn || '';
    const q = el.search.value;
    const start = el.search.selectionStart ?? q.length;
    const end = el.search.selectionEnd ?? q.length;
    el.search.value = q.slice(0, start) + text + q.slice(end);
    const caret = start + text.length;
    el.search.focus();
    el.search.setSelectionRange(caret, caret);
    // 走一遍 input 的既有逻辑（重新筛列表 / 起全文搜索），不要自己再算一遍
    el.search.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const clear = event.target.closest('[data-act="clear"]');
  if (clear) {
    saveSearchHistory([]);
    closeSearchPanel();
    setStatus('已清空最近搜索');
    return;
  }
  const row = event.target.closest('[data-hist]');
  if (!row) return;
  const q = loadSearchHistory()[Number(row.dataset.hist)];
  if (!q) return;
  el.search.value = q;
  renderList();
  closeSearchPanel();
  runFullSearch(q);
});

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
    el.searchPanel.innerHTML = renderSearchChips(parseSearchInput(q).chips)
      + `<div class="search-empty">没有笔记包含「${escapeHtml(q)}」</div>`;
    el.searchPanel.hidden = false;
    return;
  }
  const rows = data.items.map((it, i) => `<button type="button" class="search-row" data-idx="${i}">`
    + `<span class="search-row-head"><b>${escapeHtml(it.id.split('/').pop())}</b>`
    + `<span class="search-row-hits">${it.hits} 处</span></span>`
    + `<span class="search-row-path">${escapeHtml(it.id)}</span>`
    + `<span class="search-row-snippet">${escapeHtml(it.snippet)}</span></button>`).join('');
  el.searchPanel.innerHTML = `<div class="search-head">${data.noteCount} 篇命中 · 共 ${data.total} 处`
    + '<span class="search-head-key">Enter 打开第一篇 · Esc 关闭</span></div>'
    + renderSearchChips(parseSearchInput(q).chips) + rows;
  el.searchPanel.hidden = false;
  data.items.forEach((it, i) => {
    const btn = el.searchPanel.querySelector(`.search-row[data-idx="${i}"]`);
    if (!btn) return;
    btn.addEventListener('click', () => {
      rememberSearch(q);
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
  if (!n) {
    if (!parseSearchInput(searchQuery).terms.length) {
      setStatus('这是过滤查询（tag: / path: 之类），正文里没有字面词要高亮');
      return;
    }
    setStatus(`没在这篇里找到「${searchQuery}」`);
    return;
  }
  setStatus(`第 ${searchHitIndex + 1} / ${n} 处 · Enter / Ctrl+G 下一处 · Shift+Ctrl+G 上一处 · Esc 清除高亮`);
}

function highlightPreviewQuery(scrollToFirst) {
  clearSearchHighlight();
  const q = String(searchQuery || '').trim();
  if (!q || !el.preview || !el.preview.firstChild) { setSearchStatus(); return; }
  // 只拿自由词高亮：tag: / path: / before: 这类过滤项在正文里没有字面量，
  // 短语（引号）按整串高亮，排除词（-词）不标
  const tokens = parseSearchInput(q).terms.filter(Boolean);
  if (!tokens.length) { setSearchStatus(); return; }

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
    closeSearchPanel(); searchQuery = ''; clearSearchHighlight();
    renderSearchHistory();          // 清空输入就回到「最近搜索」
    return;
  }
  searchPanelTimer = setTimeout(() => { runFullSearch(q); }, 420);
});

// 点进搜索框、里面还是空的：直接把最近 5 次查询摆出来
el.search.addEventListener('focus', () => {
  if (el.search.value.trim()) return;
  renderSearchHistory();
});

el.search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    const q = el.search.value.trim();
    if (!q) {
      if (searchHistOpen) {        // 空输入按 Enter：直接搜最近那一条
        const first = el.searchPanel.querySelector('[data-hist="0"]');
        if (first) first.click();
      }
      return;
    }
    if (el.searchPanel && !el.searchPanel.hidden) {
      const first = el.searchPanel.querySelector('.search-row');
      if (first) { first.click(); return; }
    }
    if (searchQuery && searchQuery === q && searchMarks.length) { nextSearchHit(); return; }
    rememberSearch(q);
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
  applyText(next, pos + withText.length, { force: true });
  updateReplaceCount();
}

function replaceAllOccurrences() {
  const find = el.replaceFind.value;
  if (!find) { el.replaceFind.focus(); return; }
  const n = countOccurrences(el.editor.value, find);
  if (!n) { toast('没有找到了', true); return; }
  const next = el.editor.value.split(find).join(el.replaceWith.value);
  applyText(next, undefined, { force: true });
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
        applyText(lines.join('\n'), undefined, { force: true });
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
  { name: '插入日期', hint: 'Ctrl+;', run: () => insertDateTime(false) },
  { name: '插入时间', hint: 'Ctrl+Shift+;', run: () => insertDateTime(true) },
  { name: '折叠 / 展开全部分类', hint: '侧栏树', run: toggleFoldAll },
  { name: '全部待办', hint: '跨笔记复选框', run: () => openDrawer('todo') },
  { name: '小记', hint: '随手记一条，回车即存', run: () => openDrawer('jot') },
  { name: '历史版本', hint: '当前这一篇', run: () => openDrawer('history') },
  { name: '写作热力图', hint: '全年', run: () => openDrawer('activity') },
  { name: '大纲', hint: '当前这一篇', run: () => openDrawer('outline') },
  { name: '反向链接', hint: '谁引用了这篇', run: () => openDrawer('backlink') },
  { name: '孤立笔记', hint: '没有链接和标签的笔记', run: () => openDrawer('orphans') },
  { name: '回收站', hint: '已删除的笔记', run: () => openDrawer('trash') },
  { name: '最近修改', hint: '按时间倒序', run: () => openDrawer('recent') },
  { name: '收藏', hint: '星标笔记', run: () => openDrawer('stars') },
  { name: '标签', hint: '按标签筛选', run: () => openDrawer('tags') },
  { name: '库概览', hint: '篇数 / 字数 / 附件', run: () => openDrawer('stats') },
  { name: '模板库', hint: '内置骨架新建 / 插入', run: () => openDrawer('templates') },
  { name: '相关笔记', hint: '标签 / 双链推荐', run: () => openDrawer('related') },
  { name: '关系图谱', hint: '双链可视化', run: () => openDrawer('graph') },
  { name: '插入表情', hint: '常用 emoji 选插入', run: () => openDrawer('emoji') },
  { name: '上标', hint: '^文字^ · 化学式 / 幂次', run: () => runInsert('sup') },
  { name: '下标', hint: '~文字~ · H~2~O', run: () => runInsert('sub') },
  { name: '复制为副本', hint: '当前笔记', run: () => cloneNote(state.currentId) },
  { name: '复制双链', hint: '当前笔记 [[链接]]', run: () => copyNoteLink(state.currentId) },
  { name: '导出 Markdown', hint: '原始 .md 文件', run: () => exportMarkdown() },
  { name: '导出 HTML', hint: '单文件、带样式', run: () => exportHtml() },
  { name: '整库备份（zip）', hint: '全部笔记 + 附件', run: () => downloadBackup() },
  { name: '导入备份（还原 zip）', hint: '从备份包还原，可选同名怎么处理', run: () => pickBackupZip() },
  { name: '对齐当前表格', hint: '把竖线排整齐', run: () => { if (alignTableAt(el.editor.selectionStart)) { markEdited(); toast('表格已对齐'); } else toast('光标不在表格里，或本来就已经对齐'); } },
  { name: '优化排版（整篇）', hint: '先看 diff 再应用', run: () => openTidy() },
  { name: '撤销', hint: '作用在编辑器 · Ctrl+Z', run: () => { el.editor.focus(); document.execCommand('undo'); } },
  { name: '重做', hint: '作用在编辑器 · Ctrl+Y', run: () => { el.editor.focus(); document.execCommand('redo'); } },
  { name: '清理 HTML 标签', hint: '网页粘贴来的 <font> 还原成纯文本', run: () => cleanHtmlInNote() },
  { name: '打开涂鸦板', hint: '随手画，导出 PNG 或插入笔记', run: () => openSketch() },
  { name: '中英文加空格', hint: '中文写作 · 有选区只改选区', run: () => applyWritingTool('pangu') },
  { name: '标点改成全角', hint: '中文写作 · , ; : ? !', run: () => applyWritingTool('punct') },
  { name: '清除行内颜色', hint: '选区外那层 {red:…}', run: () => clearInlineColor() },
  { name: '快捷键面板', hint: 'Ctrl+/', run: () => openShortcuts() },
  { name: '切换主题（深 / 浅 / 暖纸）', hint: '主题', run: () => applyTheme(nextTheme()) },
  { name: '飘雪背景（开 / 关）', hint: '主题', run: () => setSnow(!snowState.on) },
  { name: '正文字号调大', hint: '字号 · 看不清楚时用', run: () => nbFont.bigger() },
  { name: '正文字号调小', hint: '字号', run: () => nbFont.smaller() },
  { name: '正文字号恢复标准', hint: '字号 · 14.5px', run: () => nbFont.setBody(14.5) },
  { name: '界面字号：标准', hint: '字号 · 侧栏 / 菜单', run: () => nbFont.setUi('base') },
  { name: '界面字号：大', hint: '字号 · 侧栏 / 菜单', run: () => nbFont.setUi('lg') },
  { name: '界面字号：特大', hint: '字号 · 侧栏 / 菜单', run: () => nbFont.setUi('xl') },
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
  ['Ctrl + Shift + P', '同上（内嵌浏览器把 Ctrl+P 当打印时用这个）'],
  ['Ctrl + K', '编辑器外：命令面板；编辑器里：插入链接'],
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
  ['Tab', '表格里跳到下一格；否则缩进（代码块 4 空格、正文 2 空格）'],
  ['Shift+Tab', '减少缩进（表格里往回跳一格）'],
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
  /* 墨层：笔迹先画在这张同尺寸的离屏 canvas 上，再整体贴到主画布。
     这样橡皮的 destination-out 只擦掉墨层，透出来的是底图（截图），
     而不是在底图上打出一个透明洞 */
  const ink = document.createElement('canvas');
  const inkCtx = ink.getContext('2d');
  const sizeEl = document.getElementById('sketch-size');
  const whiteEl = document.getElementById('sketch-white');
  const openBtn = document.getElementById('btn-sketch');

  let strokes = [];
  let undoStack = [];        // 快照栈：每一步操作前把整幅复制一份
  let redoStack = [];
  let drawing = null;
  let moveState = null;      // 选择工具拖动中的状态
  let transform = null;      // 拖四角缩放 / 拖顶上圆点旋转中的状态
  let fillShapes = false;    // 新画的矩形 / 圆是否填充
  let bgMode = 'none';       // 画布背景：none 无 / dots 点阵 / grid 网格
  let bgImage = null;        // 底图（粘贴 / 挑一张截图当底图做批注）
  let bgDataUrl = '';        // 底图的 dataURL，导出 SVG 时内嵌用
  let bgBox = null;          // 底图在逻辑坐标里的落点（等比 contain 居中）
  let fillBtn = null;        // 形状填充开关按钮
  let snapOn = false;        // 网格吸附（画线 / 箭头 / 矩形 / 圆 对齐 24px 格）
  let eraseWhole = false;    // 橡皮「整笔擦」模式
  let insertScale = 1;       // 插入笔记时的图片宽度比例（1 / 0.75 / 0.5）
  let lineStyle = 'solid';   // 形状线型：solid 实线 / dashed 虚线 / dotted 点线
  let dashBtn = null;        // 线型按钮
  let selected = [];         // 选中的 stroke 下标（可多选，Shift 加选 / Ctrl+A 全选）
  let tool = 'pen';
  let color = '#1f2937';
  let dpr = 1;
  /* 逻辑画布（笔迹坐标都活在这个空间里）与屏幕缩放分开：
     以前笔迹坐标 = 画布 CSS px，窗口一缩画布变小、内容就被裁掉了 */
  let logical = { w: 0, h: 0 };
  let viewScale = 1;
  let aspect = 'fit';        // 'fit'（按窗口可用区比例） | '4:3' | '16:9'
  let fitRatio = 0;          // 「适应」档的比例：单独存，不能用 logical 反推（切到固定比例后 logical 已被改掉）
  let strokeScale = 1;       // 换比例时笔迹被缩过的累计倍数，回大画布时据此缩回去（不然越切越小）
  let textSize = 20;         // 新文字的字号（跟笔粗脱钩）
  const TEXT_SIZES = [14, 20, 28, 38];
  let tsizeWrap = null;      // 字号控件的容器（下面初始化时再指向 DOM）
  let tsizeBtns = [];
  let tsizeKey = '';         // 上次同步过的状态，避免每次 redraw 都动 DOM

  function cloneStrokes(list) {
    return list.map((s) => ({ ...s, pts: (s.pts || []).map((p) => ({ x: p.x, y: p.y })) }));
  }

  /** 点绕 c 旋转 da 弧度 */
  function rotatePoint(p, c, da) {
    const cos = Math.cos(da);
    const sin = Math.sin(da);
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
  }
  function snapshot() {
    undoStack.push(cloneStrokes(strokes));
    if (undoStack.length > 120) undoStack.shift();
    redoStack.length = 0;
    scheduleDraft();
  }

  /* 高亮笔：同样的画法，但整条带半透明，盖在文字/图片上也看得清底下 */
  const HL_ALPHA = 0.35;
  /** 描边线型：实线 / 虚线 / 点线（点线用极小实线段 + 圆头端点画成圆点） */
  function dashArray(s) {
    const w = s.size || 3;
    if (s.dash === 'dashed') return [w * 3, w * 2.4];
    if (s.dash === 'dotted') return [0.01, w * 2.2];
    return [];
  }

  function prep(target, s, scale, eraserColor) {
    target.setTransform(scale, 0, 0, scale, 0, 0);
    if (s.tool === 'eraser') {
      target.globalAlpha = 1;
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
      target.globalAlpha = s.tool === 'highlight' ? HL_ALPHA : 1;
    }
    target.lineWidth = s.size;
    target.lineCap = 'round';
    target.lineJoin = 'round';
    target.setLineDash(dashArray(s));
  }

  function drawStroke(target, s, scale, eraserColor) {
    const pts = s.pts;
    if (!pts || !pts.length) return;
    if (s.type === 'text') {
      target.setTransform(scale, 0, 0, scale, 0, 0);
      target.globalCompositeOperation = 'source-over';
      target.globalAlpha = 1;
      target.setLineDash([]);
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
      const w = Math.abs(p1.x - p0.x);
      const h = Math.abs(p1.y - p0.y);
      if (s.fill) {
        target.globalAlpha = 0.18;
        target.fillStyle = s.color;
        target.fillRect(x, y, w, h);
        target.globalAlpha = 1;
      }
      target.beginPath();
      target.rect(x, y, w, h);
      target.stroke();
      return;
    }
    if (p1 && s.type === 'ellipse') {
      const cx = (p0.x + p1.x) / 2;
      const cy = (p0.y + p1.y) / 2;
      const rx = Math.max(0.5, Math.abs(p1.x - p0.x) / 2);
      const ry = Math.max(0.5, Math.abs(p1.y - p0.y) / 2);
      target.beginPath();
      target.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      if (s.fill) {
        target.globalAlpha = 0.18;
        target.fillStyle = s.color;
        target.fill();
        target.globalAlpha = 1;
      }
      target.stroke();
      return;
    }
    // 自由笔迹 / 橡皮：过中点的二次贝塞尔，比逐点 lineTo 少许多折角（画圈、写字更顺）
    target.beginPath();
    target.moveTo(p0.x, p0.y);
    if (pts.length === 1) {
      target.lineTo(p0.x + 0.01, p0.y);
    } else if (pts.length === 2) {
      target.lineTo(pts[1].x, pts[1].y);
    } else {
      for (let i = 1; i < pts.length - 1; i += 1) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        target.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const pre = pts[pts.length - 2];
      const last = pts[pts.length - 1];
      target.quadraticCurveTo(pre.x, pre.y, last.x, last.y);
    }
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
  const HANDLE_R = 6;          // 四角手柄的命中半径（逻辑坐标）
  function selIndices() {
    return selected.filter((i) => strokes[i]);
  }
  function selStrokes() {
    return selIndices().map((i) => strokes[i]);
  }
  function isSel(i) {
    return selected.includes(i);
  }
  function clearSel() {
    selected = [];
  }
  /** 选中集合的外接框（没选中返回 null） */
  function selBounds() {
    const list = selStrokes();
    if (!list.length) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    list.forEach((s) => {
      const b = strokeBounds(s);
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    });
    return { x: x0, y: y0, w: Math.max(2, x1 - x0), h: Math.max(2, y1 - y0) };
  }

  /** 选中框四角 + 顶上旋转手柄的坐标（逻辑坐标） */
  function selHandles(b) {
    return {
      corners: [
        { x: b.x, y: b.y, corner: 'nw' },
        { x: b.x + b.w, y: b.y, corner: 'ne' },
        { x: b.x, y: b.y + b.h, corner: 'sw' },
        { x: b.x + b.w, y: b.y + b.h, corner: 'se' },
      ],
      rotate: { x: b.x + b.w / 2, y: b.y - 26 },
      center: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    };
  }

  /** 点在缩放手柄 / 旋转手柄上了吗 */
  function handleHit(p) {
    const b = selBounds();
    if (!b) return null;
    const h = selHandles(b);
    const near = (q, r) => Math.hypot(p.x - q.x, p.y - q.y) <= r;
    if (near(h.rotate, HANDLE_R + 3)) return { kind: 'rotate', box: b };
    for (const c of h.corners) if (near(c, HANDLE_R)) return { kind: 'scale', corner: c.corner, box: b };
    return null;
  }

  function drawSelection() {
    const list = selStrokes();
    if (!list.length) { if (selected.length) clearSel(); return; }
    const b = selBounds();
    ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.5 / viewScale;
    ctx.lineDashOffset = 0;
    if (list.length > 1) {
      // 多选：每条各自一个淡框，外面再套一个总框
      ctx.strokeStyle = 'rgba(109, 92, 231, 0.45)';
      ctx.setLineDash([3, 3]);
      list.forEach((s) => {
        const sb = strokeBounds(s);
        ctx.strokeRect(sb.x - 3, sb.y - 3, sb.w + 6, sb.h + 6);
      });
    }
    ctx.strokeStyle = 'rgba(109, 92, 231, 0.95)';
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10);
    ctx.setLineDash([]);
    const h = selHandles(b);
    // 旋转手柄：一根短线 + 一个小圆
    ctx.strokeStyle = 'rgba(109, 92, 231, 0.75)';
    ctx.beginPath();
    ctx.moveTo(h.rotate.x, b.y - 5);
    ctx.lineTo(h.rotate.x, h.rotate.y + 4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.beginPath();
    ctx.arc(h.rotate.x, h.rotate.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(109, 92, 231, 0.95)';
    ctx.stroke();
    // 四角：白底 + 紫边，跟旋转手柄统一
    const cs = 5;
    ctx.fillStyle = 'rgba(109, 92, 231, 0.95)';
    h.corners.forEach((c) => ctx.fillRect(c.x - cs / 2, c.y - cs / 2, cs, cs));
  }

  /** 底图按等比缩放进画布、居中（换比例 / 窗口变化都重新算） */
  function fitBgBox() {
    if (!bgImage || !logical.w || !logical.h) { bgBox = null; return; }
    const natW = bgImage.naturalWidth || bgImage.width;
    const natH = bgImage.naturalHeight || bgImage.height;
    const r = natH ? natW / natH : 1;
    let w = logical.w;
    let h = w / r;
    if (h > logical.h) { h = logical.h; w = h * r; }
    bgBox = { x: (logical.w - w) / 2, y: (logical.h - h) / 2, w, h };
  }

  function drawBg(target, scale) {
    if (!bgImage || !bgBox) return;
    target.setTransform(scale, 0, 0, scale, 0, 0);
    target.globalAlpha = 1;
    target.globalCompositeOperation = 'source-over';
    target.setLineDash([]);
    target.drawImage(bgImage, bgBox.x, bgBox.y, bgBox.w, bgBox.h);
  }

  /** 把墨层贴到主画布上层（底图在下、笔迹在上） */
  function composite() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBg(ctx, dpr * viewScale);
    if (ink.width > 1 && ink.height > 1) ctx.drawImage(ink, 0, 0);
  }

  function redraw() {
    inkCtx.setTransform(1, 0, 0, 1, 0, 0);
    inkCtx.globalAlpha = 1;
    inkCtx.globalCompositeOperation = 'source-over';
    inkCtx.clearRect(0, 0, ink.width, ink.height);
    strokes.forEach((s) => drawStroke(inkCtx, s, dpr * viewScale, null));
    composite();
    drawSelection();
    syncHistoryButtons();
    syncTextSizeUI();
    syncFillUI();
    syncDashUI();
    syncPicBtn();
  }

  /* 撤销/重做栈空了就把按钮灰掉——不用点了才知道没得撤 */
  const undoBtn = document.getElementById('sketch-undo');
  const redoBtn = document.getElementById('sketch-redo');
  function syncHistoryButtons() {
    undoBtn.disabled = !undoStack.length;
    redoBtn.disabled = !redoStack.length;
  }

  /* ---- 画布尺寸：逻辑尺寸固定，屏幕尺寸按比例塞进可用区 ---- */
  const stage = canvas.parentElement;

  function stageBox() {
    const cs = getComputedStyle(stage);
    const w = Math.max(40, stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    const h = Math.max(40, stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom));
    return { w, h };
  }

  /** 当前比例：固定档返回数字；'fit' 返回单独记住的窗口比例（0 = 首屏直接铺满） */
  function ratioOf() {
    if (aspect === '4:3') return 4 / 3;
    if (aspect === '16:9') return 16 / 9;
    return fitRatio || 0;
  }

  /** 此刻舞台可用区的宽高比 */
  function stageRatio() {
    const a = stageBox();
    return a.h > 0 ? a.w / a.h : 0;
  }

  function layoutBox() {
    const avail = stageBox();
    const r = ratioOf();
    if (!r) return { w: Math.round(avail.w), h: Math.round(avail.h) };
    let w = avail.w;
    let h = w / r;
    if (h > avail.h) { h = avail.h; w = h * r; }
    return { w: Math.round(w), h: Math.round(h) };
  }

  /** 打开画板 / 换比例时重新定逻辑尺寸（此时 1:1，笔迹坐标 = 屏幕 px） */
  function applyLogical() {
    const b = layoutBox();
    logical = { w: Math.max(40, b.w), h: Math.max(40, b.h) };
    viewScale = 1;
    fitBgBox();          // 底图跟着新画布重新等比铺一遍
  }

  /** 换比例时把已有笔迹等比缩进新画布（撤销可回退） */
  function rescaleStrokes(k) {
    if (!k || !Number.isFinite(k) || Math.abs(k - 1) < 0.001) return;
    strokes.forEach((s) => {
      s.pts = (s.pts || []).map((p) => ({ x: p.x * k, y: p.y * k }));
      if (s.size) s.size *= k;
    });
  }

  /** 笔迹当前占到的右下角范围（左上贴 0），用来算还该不该缩 */
  function contentExtent() {
    let mx = 0;
    let my = 0;
    strokes.forEach((s) => (s.pts || []).forEach((p) => {
      if (p.x > mx) mx = p.x;
      if (p.y > my) my = p.y;
    }));
    return { w: mx, h: my };
  }

  /** 换比例时按「设计尺寸」重新算缩放：画布不够大就缩，回到大画布能放大回原样 */
  function fitStrokesToLogical() {
    const e = contentExtent();
    if (!strokes.length || e.w < 1 || e.h < 1) return;
    const d = { w: e.w / strokeScale, h: e.h / strokeScale };   // 1 倍时的原始尺寸
    const next = Math.min(1, logical.w / d.w, logical.h / d.h);
    rescaleStrokes(next / strokeScale);
    strokeScale = next;
  }

  function syncSize() {
    if (box.hidden || !logical.w) return;
    const b = layoutBox();
    canvas.style.width = b.w + 'px';
    canvas.style.height = b.h + 'px';
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ink.width = canvas.width;
    ink.height = canvas.height;
    viewScale = rect.width / logical.w;
    redraw();
  }

  /* 吸附只作用于「拖出来的几何图形」，手绘 / 文字 / 选择拖动不受影响，
     否则笔尖每 24px 一跳，写字画画会变成折线 */
  const SNAP_TOOLS = new Set(['line', 'arrow', 'rect', 'ellipse']);
  const SNAP_GRID = 24;      // 和画布背景网格的 background-size 一致

  function pos(ev) {
    const rect = canvas.getBoundingClientRect();
    let sx = ev.clientX - rect.left;
    let sy = ev.clientY - rect.top;
    if (snapOn && SNAP_TOOLS.has(tool)) {
      sx = Math.round(sx / SNAP_GRID) * SNAP_GRID;
      sy = Math.round(sy / SNAP_GRID) * SNAP_GRID;
    }
    return { x: sx / viewScale, y: sy / viewScale };
  }

  /* 比例三选一：适应 / 4:3 / 16:9 */
  const ratioBtns = [...document.querySelectorAll('.ratio-btn')];
  const ASPECT_KEY = 'notebook.sketchAspect';
  try {
    const saved = localStorage.getItem(ASPECT_KEY);
    if (saved === 'fit' || saved === '4:3' || saved === '16:9') aspect = saved;
  } catch { /* 隐私模式忽略 */ }

  function syncRatioButtons() {
    ratioBtns.forEach((b) => b.classList.toggle('on', b.dataset.ratio === aspect));
  }

  function setAspect(next) {
    if (!next || next === aspect) return;
    if (box.hidden) { aspect = next; syncRatioButtons(); return; }
    const old = { ...logical };
    if (next === 'fit') fitRatio = stageRatio();   // 回「适应」= 按此刻窗口重新铺满
    aspect = next;
    syncRatioButtons();
    try { localStorage.setItem(ASPECT_KEY, aspect); } catch { /* 忽略 */ }
    applyLogical();
    if (strokes.length && old.w && old.h) {
      snapshot();
      fitStrokesToLogical();
      clearSel();
    }
    syncSize();
    scheduleDraft();
  }

  ratioBtns.forEach((b) => b.addEventListener('click', () => setAspect(b.dataset.ratio)));
  syncRatioButtons();

  /* ---- 背景：无 / 点阵 / 网格，只画在 canvas 的 CSS 背景上，不进导出图 ---- */
  const BG_KEY = 'notebook.sketchBg';
  const bgBtn = document.getElementById('sketch-bg');
  const BG_MODES = ['none', 'dots', 'grid'];
  const BG_LABEL = { none: '背景', dots: '背景·点阵', grid: '背景·网格' };
  try {
    const sv = localStorage.getItem(BG_KEY);
    if (BG_MODES.includes(sv)) bgMode = sv;
  } catch { /* 隐私模式忽略 */ }
  function applyBg() {
    canvas.classList.toggle('bg-dots', bgMode === 'dots');
    canvas.classList.toggle('bg-grid', bgMode === 'grid');
    if (bgBtn) {
      bgBtn.textContent = BG_LABEL[bgMode];
      bgBtn.classList.toggle('on', bgMode !== 'none');
    }
  }
  if (bgBtn) {
    bgBtn.addEventListener('click', () => {
      bgMode = BG_MODES[(BG_MODES.indexOf(bgMode) + 1) % BG_MODES.length];
      try { localStorage.setItem(BG_KEY, bgMode); } catch { /* 忽略 */ }
      applyBg();
      toast(bgMode === 'none' ? '画布背景：无' : (bgMode === 'dots' ? '画布背景：点阵' : '画布背景：网格'));
    });
  }
  applyBg();

  /* ---- 形状填充：矩形 / 圆画成半透明实心 ---- */
  fillBtn = document.getElementById('sketch-fill');
  function syncFillUI() {
    if (!fillBtn) return;
    const shapes = selStrokes().filter((s) => s.type === 'rect' || s.type === 'ellipse');
    fillBtn.classList.toggle('is-dim', !(tool === 'rect' || tool === 'ellipse' || shapes.length));
    fillBtn.classList.toggle('on', shapes.length ? shapes.every((s) => s.fill) : fillShapes);
  }
  if (fillBtn) {
    fillBtn.addEventListener('click', () => {
      const shapes = selStrokes().filter((s) => s.type === 'rect' || s.type === 'ellipse');
      if (shapes.length) {
        const next = !shapes.every((s) => s.fill);
        snapshot();
        shapes.forEach((s) => { s.fill = next; });
        fillShapes = next;
        redraw();
        toast(next ? '已填充选中的形状' : '已改成只描边');
      } else {
        fillShapes = !fillShapes;
        redraw();
        toast(fillShapes ? '新画的形状会半透明填充' : '新画的形状只描边');
      }
      saveToolState();
    });
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType !== 'touch') return;
    ev.preventDefault();
    if (tool === 'select') {
      const p = pos(ev);
      const h = handleHit(p);
      if (h) {                       // 拖四角缩放 / 拖顶上小圆旋转
        snapshot();
        const list = selStrokes();
        transform = {
          kind: h.kind,
          corner: h.corner,
          box: h.box,
          center: selHandles(h.box).center,
          start: p,
          ang0: Math.atan2(p.y - selHandles(h.box).center.y, p.x - selHandles(h.box).center.x),
          orig: list.map((s) => ({ s, copy: cloneStrokes([s])[0] })),
        };
        canvas.style.cursor = h.kind === 'rotate' ? 'grabbing' : 'nwse-resize';
        return;
      }
      const idx = hitTest(p);
      if (idx < 0) {
        clearSel();
        canvas.style.cursor = 'default';
        redraw();
        return;
      }
      if (ev.shiftKey) {
        selected = isSel(idx) ? selected.filter((i) => i !== idx) : [...selected, idx].sort((a, b) => a - b);
        if (!selected.length) { redraw(); return; }
      } else if (!isSel(idx)) {
        selected = [idx];
      }
      snapshot();
      moveState = { start: p, indices: selIndices(), orig: selStrokes().map((s) => cloneStrokes([s])[0]) };
      canvas.style.cursor = 'grabbing';
      redraw();
      return;
    }
    if (tool === 'text') { askText(pos(ev)); return; }
    /* 橡皮「整笔擦」：点中哪条就整条删掉，不再留像素级残渣 */
    if (tool === 'eraser' && eraseWhole) {
      const hit = hitTest(pos(ev));
      if (hit < 0) { toast('这一下没点中笔迹'); return; }
      snapshot();
      strokes.splice(hit, 1);
      clearSel();
      redraw();
      toast('删掉一条笔迹（Ctrl+Z 可撤回）');
      return;
    }
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* 忽略 */ }
    snapshot();
    const type = (tool === 'eraser' || tool === 'highlight') ? 'pen' : tool;
    const baseSize = Number(sizeEl.value) || 3;
    // 高亮笔按笔粗放大到 4 倍（最少 12px），否则半透明细线看着像没画上
    const strokeSize = tool === 'highlight' ? Math.max(12, baseSize * 4) : baseSize;
    drawing = {
      type, tool, color, size: strokeSize, pts: [pos(ev)], fill: fillShapes,
      dash: (tool === 'line' || tool === 'arrow' || tool === 'rect' || tool === 'ellipse') ? lineStyle : 'solid',
    };
    strokes.push(drawing);
    if (type === 'pen') redraw();
  });

  canvas.addEventListener('pointermove', (ev) => {
    const p = pos(ev);
    if (transform) {
      if (transform.kind === 'rotate') {
        const ang = Math.atan2(p.y - transform.center.y, p.x - transform.center.x);
        const da = ang - transform.ang0;
        transform.orig.forEach(({ s, copy }) => {
          s.pts = copy.pts.map((q) => rotatePoint(q, transform.center, da));
        });
      } else {
        const b = transform.box;
        const c = transform.center;
        // 用「对角不动、拖角移动」的方式算缩放比，X/Y 各自独立
        const fixed = { x: transform.corner.includes('w') ? b.x + b.w : b.x, y: transform.corner.includes('n') ? b.y + b.h : b.y };
        const baseX = transform.corner.includes('w') ? c.x - b.x : b.x + b.w - c.x;
        const baseY = transform.corner.includes('n') ? c.y - b.y : b.y + b.h - c.y;
        const nowX = transform.corner.includes('w') ? c.x - p.x : p.x - c.x;
        const nowY = transform.corner.includes('n') ? c.y - p.y : p.y - c.y;
        let sx = baseX > 1 ? nowX / baseX : 1;
        let sy = baseY > 1 ? nowY / baseY : 1;
        const keep = ev.shiftKey;              // Shift：等比缩放
        if (keep) {
          const k = Math.max(sx, sy);
          sx = k;
          sy = k;
        }
        if (!Number.isFinite(sx) || sx < 0.02) sx = 0.02;
        if (!Number.isFinite(sy) || sy < 0.02) sy = 0.02;
        transform.fixed = fixed;
        transform.orig.forEach(({ s, copy }) => {
          s.pts = copy.pts.map((q) => ({ x: c.x + (q.x - c.x) * sx, y: c.y + (q.y - c.y) * sy }));
          if (copy.size && s.type === 'text') s.size = Math.max(6, copy.size * Math.min(sx, sy));
        });
      }
      redraw();
      return;
    }
    if (moveState) {
      const dx = p.x - moveState.start.x;
      const dy = p.y - moveState.start.y;
      moveState.indices.forEach((idx, k) => {
        const s = strokes[idx];
        const orig = moveState.orig[k];
        if (s && orig) s.pts = orig.pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      });
      redraw();
      return;
    }
    if (!drawing) {
      if (tool === 'select') {
        const h = handleHit(p);
        canvas.style.cursor = h ? (h.kind === 'rotate' ? 'grab' : 'nwse-resize') : (hitTest(p) >= 0 ? 'grab' : 'default');
      }
      return;
    }
    if (drawing.type === 'pen') {
      const last = drawing.pts[drawing.pts.length - 1];
      if (!last) return;
      if (Math.hypot(p.x - last.x, p.y - last.y) < 1.2) return;
      drawing.pts.push(p);
      // 高亮笔是半透明的：不能像画笔那样只补画新的一段，否则段与段接缝处会叠成两倍深
      if (drawing.tool === 'highlight') { redraw(); return; }
      drawStroke(inkCtx, { tool: drawing.tool, type: 'pen', color: drawing.color, size: drawing.size, pts: [last, p] }, dpr * viewScale, null);
      composite();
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
    if (transform) {
      transform = null;
      canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
      return;
    }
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

  /* ---- 文字：点一下弹输入框，回车落字；字号独立（默认中号 20），双击已有的字可就地改 ---- */
  let textInput = null;
  tsizeWrap = document.getElementById('sketch-textsize');
  tsizeBtns = tsizeWrap ? [...tsizeWrap.querySelectorAll('.tsize-btn')] : [];

  /* 字号控件只在「文字工具」或「选中了文字」时露出来 */
  function syncTextSizeUI() {
    if (!tsizeWrap) return;
    const texts = selStrokes().filter((s) => s.type === 'text');
    const selText = texts.length ? texts[0] : null;
    const cur = selText ? selText.size : textSize;
    const key = (tool === 'text' || selText ? '1' : '0') + '|' + cur + '|' + texts.length;
    if (key === tsizeKey) return;
    tsizeKey = key;
    tsizeWrap.hidden = !(tool === 'text' || selText);
    let nearest = TEXT_SIZES[1];
    tsizeBtns.forEach((b) => {
      if (Math.abs(Number(b.dataset.tsize) - cur) < Math.abs(nearest - cur)) nearest = Number(b.dataset.tsize);
    });
    tsizeBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.tsize) === nearest));
  }

  tsizeBtns.forEach((b) => {
    b.addEventListener('click', () => {
      const n = Number(b.dataset.tsize);
      textSize = n;
      const texts = selStrokes().filter((s) => s.type === 'text' && s.size !== n);
      if (texts.length) {
        snapshot();
        texts.forEach((s) => { s.size = n; });
        redraw();
      } else {
        syncTextSizeUI();
      }
      saveToolState();
    });
  });

  function finishText(commit) {
    if (!textInput) return;
    const input = textInput.el;
    const meta = textInput.meta;
    textInput = null;
    input.remove();
    const value = input.value.trim();
    if (!commit || !value) return;
    if (meta.index != null) {
      const old = strokes[meta.index];
      if (!old || old.type !== 'text') return;
      if (old.text === value) return;      // 没改就不压撤销
      snapshot();
      old.text = value;
      redraw();
      return;
    }
    snapshot();
    strokes.push({ type: 'text', tool: 'text', color: meta.color, size: meta.size, text: value, pts: [{ x: meta.x, y: meta.y }] });
    redraw();
  }

  /** editIndex 给了就是编辑已有的那条文字，否则新建 */
  function askText(p, editIndex) {
    finishText(true);
    const target = editIndex != null ? strokes[editIndex] : null;
    const size = target ? target.size : textSize;
    const col = target ? target.color : color;
    const at = target && target.pts[0] ? target.pts[0] : p;
    const boxRect = box.getBoundingClientRect();
    const cRect = canvas.getBoundingClientRect();
    const input = document.createElement('input');
    input.className = 'sketch-text-input';
    input.type = 'text';
    input.style.left = (cRect.left - boxRect.left + at.x * viewScale) + 'px';
    input.style.top = (cRect.top - boxRect.top + at.y * viewScale) + 'px';
    input.style.fontSize = (size * viewScale) + 'px';
    input.style.color = col;
    if (target) input.value = target.text || '';
    box.appendChild(input);
    textInput = { el: input, meta: { x: at.x, y: at.y, color: col, size, index: target ? editIndex : null } };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finishText(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishText(false); }
    });
    input.addEventListener('blur', () => {
      // 失焦只提醒、不提交：免得误点工具栏或画布别处就把半截词落字
      if (textInput) toast('文字还没落字：回车确认，Esc 取消');
    });
    requestAnimationFrame(() => {
      input.focus();
      const end = input.value.length;
      try { input.setSelectionRange(end, end); } catch { /* 忽略 */ }
    });
  }

  /* 双击一条已有的字 → 就地改内容（字号/颜色沿用这条自己的） */
  canvas.addEventListener('dblclick', (ev) => {
    if (ev.button !== 0 && ev.pointerType !== 'touch') return;
    const idx = hitTest(pos(ev));
    if (idx < 0 || strokes[idx].type !== 'text') return;
    ev.preventDefault();
    selected = [idx];
    tool = 'select';
    document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === 'select'));
    askText(pos(ev), idx);
    redraw();
  });

  function undo() {
    if (!undoStack.length) { toast('没有可撤销的操作'); return; }
    redoStack.push(cloneStrokes(strokes));
    strokes = undoStack.pop();
    clearSel();
    redraw();
    scheduleDraft();
  }
  function redo() {
    if (!redoStack.length) { toast('没有可重做的操作'); return; }
    undoStack.push(cloneStrokes(strokes));
    strokes = redoStack.pop();
    clearSel();
    redraw();
    scheduleDraft();
  }

  function deleteSelected() {
    const idxs = selIndices();
    if (!idxs.length) return false;
    snapshot();
    idxs.sort((a, b) => b - a).forEach((i) => strokes.splice(i, 1));
    clearSel();
    redraw();
    return true;
  }
  /* ---- 画板内复制 / 粘贴所选的笔（不碰系统剪贴板，纯内存） ---- */
  let sketchClip = [];        // 复制下来的一组 stroke
  let pasteCount = 0;         // 连续粘贴往右下错开的次数

  function copySelected() {
    const list = selStrokes();
    if (!list.length) { toast('先切到选择工具点中笔迹再 Ctrl+C'); return false; }
    sketchClip = cloneStrokes(list);
    pasteCount = 0;
    toast(list.length > 1 ? ('已复制 ' + list.length + ' 条，Ctrl+V 粘一份') : '已复制这一笔，Ctrl+V 粘一份');
    return true;
  }

  function pasteClip() {
    if (!sketchClip.length) { toast('还没复制过笔迹'); return false; }
    // 每次往下错开一点，连按 Ctrl+V 不会完全叠在一起
    const step = 16 * (pasteCount + 1);
    const copies = cloneStrokes(sketchClip);
    copies.forEach((s) => { s.pts = s.pts.map((q) => ({ x: q.x + step, y: q.y + step })); });
    // 别飘出画布：整组按最外沿超出的量一起拉回来
    let x1 = -Infinity;
    let y1 = -Infinity;
    copies.forEach((s) => {
      const b = strokeBounds(s);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    });
    const dx = x1 > logical.w ? logical.w - x1 : 0;
    const dy = y1 > logical.h ? logical.h - y1 : 0;
    if (dx || dy) copies.forEach((s) => { s.pts = s.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })); });
    snapshot();
    const first = strokes.length;
    copies.forEach((s) => strokes.push(s));
    pasteCount += 1;
    selected = copies.map((_, k) => first + k);
    tool = 'select';
    document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === 'select'));
    canvas.style.cursor = 'default';
    redraw();
    toast(copies.length > 1 ? ('已粘贴 ' + copies.length + ' 条（可拖动或方向键挪位置）') : '已粘贴一份（可拖动或方向键挪位置）');
    return true;
  }

  function nudgeSelected(dx, dy) {
    const list = selStrokes();
    if (!list.length) return false;
    if (!nudgeSelected.armed) { snapshot(); nudgeSelected.armed = true; setTimeout(() => { nudgeSelected.armed = false; }, 600); }
    list.forEach((s) => { s.pts = s.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })); });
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
    strokeScale = 1;
    clearSel();
    redraw();
    saveDraftNow();        // 主动清空 = 明确丢弃草稿
    toast('已清空');
  });

  document.querySelectorAll('.sketch-btn[data-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      tool = b.dataset.tool;
      if (tool !== 'select') { clearSel(); }
      canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
      document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x === b));
      syncEraseAllUI();
      redraw();
      saveToolState();
    });
  });

  document.querySelectorAll('.swatch').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.classList.contains('swatch-custom')) return;   // 自定义那格交给 input 自己
      color = b.dataset.color;
      colorInput.value = color;
      document.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b));
      saveToolState();
    });
  });

  /* 自定义取色：input[type=color] 铺满那格圆点，取完把圆点本身染成新颜色并置为选中 */
  const colorInput = document.getElementById('sketch-color');
  const colorWrap = document.getElementById('sketch-color-wrap');
  if (colorInput && colorWrap) {
    colorInput.addEventListener('input', () => {
      color = colorInput.value;
      colorWrap.style.background = color;       // 取完色这格就变成当前颜色
      document.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === colorWrap));
      saveToolState();
    });
  }

  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  /** 所有笔迹并起来的外接框：导出时按它裁掉四周空白（有底图时把整张底图算进去） */
  function contentBox() {
    if (!strokes.length && !bgBox) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (bgBox) {
      x0 = bgBox.x; y0 = bgBox.y;
      x1 = bgBox.x + bgBox.w; y1 = bgBox.y + bgBox.h;
    }
    strokes.forEach((s) => {
      const b = strokeBounds(s);
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w);
      y1 = Math.max(y1, b.y + b.h);
    });
    return { x0, y0, x1, y1 };
  }

  let exportSize = { w: 0, h: 0 };

  /** 导出用的裁剪框（PNG / SVG 共用）：内容外接框 + 16px，再夹在画布内 */
  function exportBox() {
    const b = contentBox();
    const pad = 16;
    const x = Math.max(0, Math.floor((b ? b.x0 : 0) - pad));
    const y = Math.max(0, Math.floor((b ? b.y0 : 0) - pad));
    const right = Math.min(logical.w, Math.ceil((b ? b.x1 : logical.w) + pad));
    const bottom = Math.min(logical.h, Math.ceil((b ? b.y1 : logical.h) + pad));
    return { x, y, w: Math.max(8, right - x), h: Math.max(8, bottom - y) };
  }

  function exportBlob() {
    const scale = 2;
    // 以前是整幅画布导出：点两笔也带一大片白边，插进笔记特别占版面。
    // 现在按内容外接框裁，四边留 16px，再夹在画布范围内。
    const { x, y, w, h } = exportBox();

    const full = document.createElement('canvas');
    full.width = Math.max(1, Math.round(logical.w * scale));
    full.height = Math.max(1, Math.round(logical.h * scale));
    const fctx = full.getContext('2d');
    const white = whiteEl.checked;
    if (white) { fctx.fillStyle = '#fff'; fctx.fillRect(0, 0, full.width, full.height); }
    // 底图在下、笔迹在上；橡皮是墨层上的 destination-out，所以擦掉的地方露出的是底图
    drawBg(fctx, scale);
    if (ink.width > 1 && ink.height > 1) {
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      fctx.globalAlpha = 1;
      fctx.globalCompositeOperation = 'source-over';
      fctx.drawImage(ink, 0, 0, full.width, full.height);
    }

    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w * scale));
    out.height = Math.max(1, Math.round(h * scale));
    const octx = out.getContext('2d');
    octx.drawImage(full,
      Math.round(x * scale), Math.round(y * scale), out.width, out.height,
      0, 0, out.width, out.height);
    exportSize = { w: out.width, h: out.height };
    return new Promise((res) => out.toBlob((b) => res(b), 'image/png'));
  }

  /* ---- 导出 SVG：矢量，能放大不糊；橡皮擦的痕迹无从表达，跳过 ---- */
  function svgEsc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function buildSvg() {
    const b = exportBox();
    exportSize = { w: b.w, h: b.h };
    const font = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    const out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + b.w + '" height="' + b.h + '" viewBox="' + b.x + ' ' + b.y + ' ' + b.w + ' ' + b.h + '">');
    if (whiteEl.checked) out.push('<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" fill="#ffffff"/>');
    if (bgImage && bgBox && bgDataUrl) {
      out.push('<image x="' + bgBox.x + '" y="' + bgBox.y + '" width="' + bgBox.w + '" height="' + bgBox.h + '" href="' + bgDataUrl + '" preserveAspectRatio="none"/>');
    }
    strokes.forEach((s) => {
      const pts = s.pts || [];
      if (!pts.length || s.tool === 'eraser') return;
      const dashAttr = s.dash === 'dashed'
        ? ' stroke-dasharray="' + (s.size * 3) + ' ' + (s.size * 2.4) + '"'
        : (s.dash === 'dotted' ? ' stroke-dasharray="0.01 ' + (s.size * 2.2) + '"' : '');
      const opacity = s.tool === 'highlight' ? ' stroke-opacity="' + HL_ALPHA + '"' : '';
      const stroke = 'stroke="' + s.color + '" stroke-width="' + s.size + '" fill="none" stroke-linecap="round" stroke-linejoin="round"' + dashAttr + opacity;
      if (s.type === 'text') {
        out.push('<text x="' + pts[0].x + '" y="' + (pts[0].y + s.size * 0.82) + '" font-family=\'' + font + '\' font-size="' + s.size + '" fill="' + s.color + '">' + svgEsc(s.text || '') + '</text>');
        return;
      }
      if (s.type === 'line' || s.type === 'arrow') {
        if (pts.length < 2) return;
        const p0 = pts[0];
        const p1 = pts[pts.length - 1];
        out.push('<line x1="' + p0.x + '" y1="' + p0.y + '" x2="' + p1.x + '" y2="' + p1.y + '" ' + stroke + '/>');
        if (s.type === 'arrow') {
          const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          const head = Math.max(8, Math.min(26, len * 0.28));
          const a1 = ang - Math.PI / 7;
          const a2 = ang + Math.PI / 7;
          out.push('<line x1="' + p1.x + '" y1="' + p1.y + '" x2="' + (p1.x - head * Math.cos(a1)) + '" y2="' + (p1.y - head * Math.sin(a1)) + '" ' + stroke + '/>');
          out.push('<line x1="' + p1.x + '" y1="' + p1.y + '" x2="' + (p1.x - head * Math.cos(a2)) + '" y2="' + (p1.y - head * Math.sin(a2)) + '" ' + stroke + '/>');
        }
        return;
      }
      if (pts.length < 2) return;
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      if (s.type === 'rect') {
        const x = Math.min(p0.x, p1.x);
        const y = Math.min(p0.y, p1.y);
        const w = Math.abs(p1.x - p0.x);
        const h = Math.abs(p1.y - p0.y);
        out.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" ' + stroke + (s.fill ? ' fill="' + s.color + '" fill-opacity="0.18"' : '') + '/>');
        return;
      }
      if (s.type === 'ellipse') {
        const cx = (p0.x + p1.x) / 2;
        const cy = (p0.y + p1.y) / 2;
        const rx = Math.max(0.5, Math.abs(p1.x - p0.x) / 2);
        const ry = Math.max(0.5, Math.abs(p1.y - p0.y) / 2);
        out.push('<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" ' + stroke + (s.fill ? ' fill="' + s.color + '" fill-opacity="0.18"' : '') + '/>');
        return;
      }
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
      out.push('<path d="' + d + '" ' + stroke + '/>');
    });
    out.push('</svg>');
    return out.join('\n');
  }

  document.getElementById('sketch-svg').addEventListener('click', () => {
    if (!strokes.length && !bgImage) { toast('画布还是空的，先贴张图或画点什么'); return; }
    const svg = buildSvg();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '涂鸦 ' + stamp() + '.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('已导出 SVG（' + exportSize.w + '×' + exportSize.h + '，矢量）');
  });

  document.getElementById('sketch-insert').addEventListener('click', async () => {
    if (!strokes.length && !bgImage) { toast('画布还是空的，先贴张图或画点什么'); return; }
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
      /* 宽度：PNG 是 2 倍图，按 1:1 逻辑尺寸落到正文里（顶多占满正文列宽 812px），
         再按「原宽 / 75% / 50%」打折，写成 markdown 的 =N 尺寸后缀 */
      const wpx = insertWidthPx(exportSize.w);
      const markdown = `![涂鸦 ${stamp()}](${data.path} =${wpx})`;
      applyText(value.slice(0, start) + prefix + markdown + '\n' + value.slice(start),
        start + prefix.length + markdown.length + 1, { force: true });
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
    if (!strokes.length && !bgImage) { toast('画布还是空的，先贴张图或画点什么'); return; }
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
        toast('已保存（' + exportSize.w + '×' + exportSize.h + '）');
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
    toast('已导出 PNG（' + exportSize.w + '×' + exportSize.h + '）');
  });

  document.getElementById('sketch-copy').addEventListener('click', async () => {
    if (!strokes.length && !bgImage) { toast('画布还是空的，先贴张图或画点什么'); return; }
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('unsupported');
      const blob = await exportBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('已复制到剪贴板，可直接粘贴');
    } catch {
      toast('这个环境不允许直接写剪贴板，请用「导出 PNG」', true);
    }
  });

  /* ---------- 吸附 / 整笔擦 / 插入宽度 / 工具栏记忆 ---------- */

  /** 整笔擦按钮只在橡皮工具时露出来 */
  function syncEraseAllUI() {
    const btn = document.getElementById('sketch-erase-all');
    if (!btn) return;
    btn.classList.toggle('is-dim', tool !== 'eraser');
    btn.classList.toggle('on', eraseWhole);
  }

  const TOOL_KEY = 'notebook.sketchTool';

  /** 把这次用的工具 / 颜色 / 笔粗 / 填充 / 吸附 / 白底 记下来，下次打开照旧 */
  function saveToolState() {
    try {
      localStorage.setItem(TOOL_KEY, JSON.stringify({
        tool, color, size: Number(sizeEl.value) || 3, fill: fillShapes,
        text: textSize, snap: snapOn, eraseWhole, insertScale, white: whiteEl.checked, dash: lineStyle,
      }));
    } catch { /* 隐私模式忽略 */ }
  }

  function restoreToolState() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(TOOL_KEY) || 'null'); } catch { saved = null; }
    if (!saved || typeof saved !== 'object') { syncEraseAllUI(); return; }

    if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) color = saved.color;
    if (Number.isFinite(saved.size)) sizeEl.value = String(Math.min(36, Math.max(1, Math.round(saved.size))));
    if (typeof saved.fill === 'boolean') fillShapes = saved.fill;
    if (Number.isFinite(saved.text) && TEXT_SIZES.includes(saved.text)) textSize = saved.text;
    if (typeof saved.snap === 'boolean') snapOn = saved.snap;
    if (typeof saved.eraseWhole === 'boolean') eraseWhole = saved.eraseWhole;
    if ([1, 0.75, 0.5].includes(Number(saved.insertScale))) insertScale = Number(saved.insertScale);
    if (['solid', 'dashed', 'dotted'].includes(saved.dash)) lineStyle = saved.dash;
    if (typeof saved.white === 'boolean') whiteEl.checked = saved.white;

    // 工具按钮：允许恢复成任何工具，但「橡皮 / 文字」以外都算画画工具
    if (typeof saved.tool === 'string' && document.querySelector('.sketch-btn[data-tool="' + saved.tool + '"]')) {
      tool = saved.tool;
    }
    document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === tool));

    // 颜色：先用预设色板对号，对不上就落到自定义那格
    const ci = document.getElementById('sketch-color');
    const cw = document.getElementById('sketch-color-wrap');
    if (ci && cw) {
      ci.value = color;
      let matched = false;
      document.querySelectorAll('.swatch').forEach((x) => {
        const isMine = x.dataset.color && x.dataset.color.toLowerCase() === color.toLowerCase();
        if (isMine) matched = true;
        x.classList.toggle('on', isMine);
      });
      cw.style.background = matched ? '' : color;
      cw.classList.toggle('on', !matched);
    }

    canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
    const snapBtn = document.getElementById('sketch-snap');
    if (snapBtn) snapBtn.classList.toggle('on', snapOn);
    syncEraseAllUI();
    syncTextSizeUI();
    syncFillUI();
    syncDashUI();
  }

  const snapBtn = document.getElementById('sketch-snap');
  if (snapBtn) {
    snapBtn.addEventListener('click', () => {
      snapOn = !snapOn;
      snapBtn.classList.toggle('on', snapOn);
      saveToolState();
      toast(snapOn ? '吸附已开：画形状会落到 24px 网格上' : '吸附已关：按鼠标实际位置画');
    });
  }

  const eraseAllBtn = document.getElementById('sketch-erase-all');
  if (eraseAllBtn) {
    eraseAllBtn.addEventListener('click', () => {
      eraseWhole = !eraseWhole;
      syncEraseAllUI();
      saveToolState();
      toast(eraseWhole ? '整笔擦：点一下删掉整条笔迹' : '像素擦：按住涂掉（现在的样子）');
    });
  }

  /** 插入笔记时图片宽度：按 1:1 逻辑尺寸（PNG 是 2 倍图）算，压到正文列宽 812px 以内再乘比例 */
  function insertWidthPx(w2x) {
    const cssW = Math.round((Number(w2x) || 0) / 2);
    return Math.max(40, Math.round(Math.min(812, cssW || 812) * insertScale));
  }

  dashBtn = document.getElementById('sketch-dash');
  const DASH_MODES = ['solid', 'dashed', 'dotted'];
  const DASH_LABEL = { solid: '实线', dashed: '虚线', dotted: '点线' };
  const DASHABLE = new Set(['line', 'arrow', 'rect', 'ellipse']);
  function syncDashUI() {
    if (!dashBtn) return;
    const list = selStrokes().filter((s) => DASHABLE.has(s.type));
    dashBtn.classList.toggle('is-dim', !(DASHABLE.has(tool) || list.length));
    const cur = list.length ? (list.every((s) => (s.dash || 'solid') === (list[0].dash || 'solid')) ? (list[0].dash || 'solid') : '') : lineStyle;
    dashBtn.textContent = DASH_LABEL[cur] || '线型';
    dashBtn.classList.toggle('on', cur !== 'solid' && cur !== '');
  }
  if (dashBtn) {
    dashBtn.addEventListener('click', () => {
      const list = selStrokes().filter((s) => DASHABLE.has(s.type));
      if (list.length) {
        const cur = list.every((s) => (s.dash || 'solid') === (list[0].dash || 'solid')) ? (list[0].dash || 'solid') : 'solid';
        const next = DASH_MODES[(DASH_MODES.indexOf(cur) + 1) % DASH_MODES.length];
        snapshot();
        list.forEach((s) => { s.dash = next; });
        lineStyle = next;
        redraw();
        toast('选中形状改成' + DASH_LABEL[next]);
      } else {
        lineStyle = DASH_MODES[(DASH_MODES.indexOf(lineStyle) + 1) % DASH_MODES.length];
        redraw();
        toast('新画的形状用' + DASH_LABEL[lineStyle]);
      }
      syncDashUI();
      saveToolState();
    });
  }

  /* ---- 底图：粘贴系统截图或挑一张图当底图，直接在图上批注 ---- */
  const picBtn = document.getElementById('sketch-pic');
  const picFile = document.getElementById('sketch-pic-file');
  function syncPicBtn() {
    if (!picBtn) return;
    picBtn.textContent = bgImage ? '去底图' : '贴图';
    picBtn.classList.toggle('on', !!bgImage);
    picBtn.title = bgImage
      ? '去掉底图（笔迹保留，Ctrl+Z 不管它）'
      : '底图：按 Ctrl+V 直接贴系统截图，或点这里挑一张图片，然后在图上做批注';
  }
  function setBgImage(src, silent) {
    const apply = (url) => {
      const img = new Image();
      img.onload = () => {
        bgImage = img;
        bgDataUrl = url;
        fitBgBox();
        syncPicBtn();
        redraw();
        scheduleDraft();
        if (!silent) toast('底图已铺上：' + img.naturalWidth + '×' + img.naturalHeight + '，直接在图上批注');
      };
      img.onerror = () => toast('这张图读不出来，换一张试试', true);
      img.src = url;
    };
    if (typeof src === 'string') { apply(src); return; }
    const fr = new FileReader();
    fr.onload = () => apply(String(fr.result));
    fr.onerror = () => toast('读图失败，换一张试试', true);
    fr.readAsDataURL(src);
  }
  function clearBgImage(silent) {
    bgImage = null;
    bgDataUrl = '';
    bgBox = null;
    syncPicBtn();
    redraw();
    scheduleDraft();
    if (!silent) toast('底图已去掉，笔迹留着');
  }
  if (picBtn) {
    picBtn.addEventListener('click', () => {
      if (bgImage) { clearBgImage(false); return; }
      if (picFile) picFile.click();
    });
  }
  if (picFile) {
    picFile.addEventListener('change', () => {
      const f = picFile.files && picFile.files[0];
      picFile.value = '';
      if (!f) return;
      setBgImage(f);
    });
  }

  const insertSel = document.getElementById('sketch-insert-w');
  if (insertSel) {
    insertSel.value = String(insertScale);
    insertSel.addEventListener('change', () => {
      insertScale = Number(insertSel.value) || 1;
      saveToolState();
    });
  }

  sizeEl.addEventListener('input', saveToolState);
  whiteEl.addEventListener('change', saveToolState);

  restoreToolState();

  /* ---- 草稿自动暂存：误关画板 / 刷新 / 崩溃，重开时笔迹还在 ---- */
  const DRAFT_KEY = 'notebook.sketchDraft';
  const DRAFT_LIMIT = 2 * 1024 * 1024;   // 一条 localStorage 的安全上限（底图超了就不存底图）
  let draftTimer = 0;
  let draftWarned = false;

  function draftText(withBg) {
    return JSON.stringify({
      v: 1,
      at: Date.now(),
      strokeScale,
      strokes: cloneStrokes(strokes),
      bg: withBg && bgDataUrl && bgDataUrl.length < DRAFT_LIMIT ? bgDataUrl : '',
    });
  }

  function saveDraftNow() {
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = 0; }
    if (!strokes.length && !bgImage) {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* 隐私模式忽略 */ }
      return;
    }
    let text = '';
    try { text = draftText(true); } catch { text = ''; }
    if (text.length > DRAFT_LIMIT) {
      // 底图太大：退回只存笔迹
      try { text = draftText(false); } catch { text = ''; }
      if (!draftWarned && bgImage) { draftWarned = true; toast('底图太大，这次只暂存了笔迹', true); }
    }
    try {
      if (text && text.length <= DRAFT_LIMIT) localStorage.setItem(DRAFT_KEY, text);
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // 配额满了（或隐私模式）：不静默失败，说一声
      if (!draftWarned) { draftWarned = true; toast('本地存不下了，这次的草稿没暂存', true); }
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
    }
  }
  function scheduleDraft() {
    if (draftTimer) return;
    draftTimer = setTimeout(saveDraftNow, 600);   // 连着画很多笔时只落一次盘
  }

  /** 打开画板时把上次的草稿接回来（没有就什么都不做） */
  function restoreDraft() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { d = null; }
    if (!d || d.v !== 1 || !Array.isArray(d.strokes)) return false;
    const hasBg = typeof d.bg === 'string' && d.bg.length > 32;
    if (!d.strokes.length && !hasBg) return false;
    strokes = cloneStrokes(d.strokes);
    strokeScale = Number(d.strokeScale) || 1;
    if (hasBg) setBgImage(d.bg, true);
    fitStrokesToLogical();
    toast('已接着上次的草稿（不想留就点两次「清空」）');
    return true;
  }

  function openSketch() {
    box.hidden = false;
    const prev = { ...logical };
    if (aspect === 'fit') {
      // 适应窗口：每次打开都按当时的可用区重定逻辑尺寸（铺满），比例锁在这一版
      const b = stageBox();
      fitRatio = b.h > 0 ? b.w / b.h : 0;
      logical = { w: Math.max(40, b.w), h: Math.max(40, b.h) };
      viewScale = 1;
      fitBgBox();
    } else {
      applyLogical();
    }
    // 上次没导出的笔迹还留在内存里：等比缩进新画布，别让内容跑偏
    if (strokes.length && prev.w && prev.h) {
      fitStrokesToLogical();
    }
    syncSize();
    if (!strokes.length && !bgImage) restoreDraft();   // 内存空就看本地有没有草稿
    requestAnimationFrame(syncSize);
  }
  function closeSketch() {
    finishText(true);
    if (drawing) drawing = null;
    saveDraftNow();      // 关板即落盘，别等 600ms 的防抖
    box.hidden = true;
  }
  openBtn.addEventListener('click', openSketch);
  /* 只给测试/调试用：数笔迹条数、拿导出 blob（不在界面上暴露） */
  window.nbSketch = {
    count: () => strokes.length,
    exportBlob,
    svg: () => buildSvg(),
    extent: () => contentExtent(),
    point: (i) => { const s = strokes[i]; return s && s.pts[0] ? { x: Math.round(s.pts[0].x), y: Math.round(s.pts[0].y) } : null; },
    textAt: (i) => { const s = strokes[i]; return s && s.type === 'text' ? { text: s.text, size: s.size, x: Math.round(s.pts[0].x), y: Math.round(s.pts[0].y) } : null; },
    sel: () => selected.slice(),
    size: () => ({ w: logical.w, h: logical.h }),
    strokeBox: (i) => { const s = strokes[i]; if (!s) return null; const b = strokeBounds(s); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }; },
    shapeAt: (i) => { const s = strokes[i]; return s ? { type: s.type, tool: s.tool, fill: !!s.fill, dash: s.dash || 'solid', x: Math.round(s.pts[0].x), y: Math.round(s.pts[0].y), size: s.size } : null; },
    toolState: () => ({ tool, color, size: Number(sizeEl.value), fill: fillShapes, snap: snapOn, eraseWhole, insertScale, white: whiteEl.checked, dash: lineStyle }),
    insertWidth: (w2x) => insertWidthPx(w2x),
    bg: () => (bgImage && bgBox ? { has: true, x: Math.round(bgBox.x), y: Math.round(bgBox.y), w: Math.round(bgBox.w), h: Math.round(bgBox.h), nat: [bgImage.naturalWidth, bgImage.naturalHeight] } : { has: false }),
    setBg: (url) => setBgImage(url),
    draft: () => { try { return localStorage.getItem('notebook.sketchDraft') || ''; } catch { return ''; } },
    saveDraft: () => saveDraftNow(),
    canvasInfo: () => ({ w: logical.w, h: logical.h, scale: viewScale, dpr, px: [canvas.width, canvas.height] }),
  };
  /* 画板里的粘贴：剪贴板里有截图就先当底图（A8），否则粘贴画板内复制过的笔迹 */
  window.addEventListener('paste', (ev) => {
    if (box.hidden || textInput) return;
    const dt = ev.clipboardData;
    if (!dt) return;
    const item = [...(dt.items || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    if (item) {
      ev.preventDefault();
      ev.stopPropagation();
      if (bgImage) toast('底图换成了新贴的这张（笔迹保留）');
      setBgImage(item.getAsFile());
      return;
    }
    if (sketchClip.length) {
      ev.preventDefault();
      ev.stopPropagation();
      pasteClip();
    }
  }, true);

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
    if (ctrl && key === 'a') {   // 全选
      ev.preventDefault();
      ev.stopPropagation();
      selected = strokes.map((_, i) => i);
      if (selected.length) {
        if (tool !== 'select') {
          tool = 'select';
          document.querySelectorAll('.sketch-btn[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === 'select'));
        }
        toast('已全选 ' + selected.length + ' 条');
      }
      redraw();
      return;
    }
    if (ctrl && key === 'c' && selected.length) {
      ev.preventDefault();
      ev.stopPropagation();
      copySelected();
      return;
    }
    if (ctrl && key === 'v') {
      // 粘贴由下面的 paste 事件统一处理：优先贴系统剪贴板里的截图当底图，
      // 剪贴板里没有图才粘贴画板内复制过的笔迹（这里不能拦，拦了就没有 paste 事件）
      return;
    }
    if (selected.length && (key === 'delete' || key === 'backspace')) {
      ev.preventDefault();
      ev.stopPropagation();
      deleteSelected();
      return;
    }
    if (selected.length && (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown')) {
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

/* ---------- 导出 PDF：把带滚动条的 HTML 块整段铺开 ----------
 * 屏幕上是「高度自适应」的 iframe，但打印时页面变窄（A4 可打印宽度约 700–720 CSS px），
 * 内容重新排版后变高，于是 PDF 里那块出现滚动条、下半截被切掉。
 * 做法：打印前按打印宽度量一遍真实内容高，把高度写死成内联 px（留 4% + 10px 余量，
 * 免得打印机实际宽度比预想的再窄一点又冒滚动条）；
 * 超过一页（约 1000px，A4 + 12mm 页边）就等比缩小到一页以内——iframe 在浏览器打印里不会跨页，
 * 高度超过一页只能被截断，所以宁可缩小也要让内容整块可见。 */
const PRINT_MEASURE_WIDTH = 700;   // 量高用的宽度：比实际打印宽度略窄，宁多给点高度
const PRINT_FRAME_MAX = 1000;
let printFrameRestore = [];

/** 按打印宽度量 iframe 内容高度（量的时候把高度压到 0，否则量到的永远是自己当前高度） */
function measureFramePrintHeight(frame) {
  const doc = frame.contentDocument;
  if (!doc) return 0;
  const keepH = frame.style.height;
  frame.style.height = '0px';
  // 宽度只在量的时候临时改成打印宽度；量完立刻还原，不改页面横向布局
  const keepW = frame.style.width;
  frame.style.width = PRINT_MEASURE_WIDTH + 'px';
  const h = Math.max(
    doc.body ? doc.body.scrollHeight : 0,
    doc.documentElement ? doc.documentElement.scrollHeight : 0,
  );
  frame.style.width = keepW;
  frame.style.height = keepH;
  return h;
}

function preparePrintFrames() {
  restorePrintFrames();
  if (!el.preview) return;
  Array.from(el.preview.querySelectorAll('.html-frame')).forEach((frame) => {
    const wrap = frame.parentElement;
    const h = measureFramePrintHeight(frame);
    if (h <= 8) return; // 100% / 100vh 这类内容量不出真高，保持原样
    printFrameRestore.push({
      frame,
      width: frame.style.width,
      height: frame.style.height,
      transform: frame.style.transform,
      origin: frame.style.transformOrigin,
      wrapHeight: wrap ? wrap.style.height : '',
      wrapOverflow: wrap ? wrap.style.overflow : '',
    });
    const boxH = Math.ceil(h * 1.04) + 10; // 留一点余量，避免打印宽度再窄一点又冒滚动条
    const scale = boxH > PRINT_FRAME_MAX ? PRINT_FRAME_MAX / boxH : 1;
    // 高度给足（内容不滚），超高再整体等比缩小，外层容器按缩放后的高度收口
    frame.style.height = `${boxH}px`;
    if (scale < 1) {
      frame.style.transformOrigin = 'top left';
      frame.style.transform = `scale(${scale})`;
      if (wrap) {
        wrap.style.height = `${Math.round(boxH * scale)}px`;
        wrap.style.overflow = 'hidden';
      }
    }
  });
}

function restorePrintFrames() {
  printFrameRestore.forEach((it) => {
    it.frame.style.width = it.width;
    it.frame.style.height = it.height;
    it.frame.style.transform = it.transform;
    it.frame.style.transformOrigin = it.origin;
    const wrap = it.frame.parentElement;
    if (wrap) {
      wrap.style.height = it.wrapHeight;
      wrap.style.overflow = it.wrapOverflow;
    }
  });
  printFrameRestore = [];
}

window.addEventListener('beforeprint', preparePrintFrames);
window.addEventListener('afterprint', restorePrintFrames);
