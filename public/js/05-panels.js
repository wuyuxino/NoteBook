/* NoteBook 前端｜插入模板图片 / 抽屉
 * 原 app.js 第 2706–3950 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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
  applyText(next, start + prefix.length + snippet.length, { force: true });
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
  applyText(value.slice(0, start) + prefix + markdown + '\n' + value.slice(start), start + prefix.length + markdown.length + 1, { force: true });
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
  const titles = { trash: '回收站', activity: '写作热力图', history: '历史版本', todo: '全部待办', outline: '大纲', backlink: '反向链接', assets: '附件清理', recent: '最近修改', stars: '收藏', tags: '标签', stats: '库概览', templates: '模板库', related: '相关笔记', graph: '关系图谱', emoji: '表情', jot: '小记', orphans: '孤立笔记' };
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
  else if (mode === 'orphans') renderOrphans();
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

/** 反向链接：哪些笔记用 [[双链]] 引用了当前这篇；下面再列「提到但没链接」的行 */
async function renderBacklinks() {
  const body = el.drawerBody;
  body.textContent = '';
  const id = state.currentId;
  if (!id) {
    body.innerHTML = '<div class="drawer-empty">先打开一篇笔记</div>';
    return;
  }
  const targetBase = noteBase(id);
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
    empty.textContent = `还没有其他笔记链接到这篇。在别的笔记里写 [[${targetBase}]] 就会出现在这里。`;
    body.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'backlink-list';
    for (const item of data.items) {
      const row = makeRefRow(item.text || '（双链）', item.id + (item.heading ? ` · ${item.heading}` : ''), null);
      row.style.cursor = 'pointer';
      row.title = '打开这篇并定位到引用行';
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'todo-jump';
      jump.title = '打开这篇并定位到引用行';
      jump.textContent = '↗';
      jump.addEventListener('click', (event) => {
        event.stopPropagation();
        jumpToBacklink(item);
      });
      row.appendChild(jump);
      row.addEventListener('click', () => jumpToBacklink(item));
      list.appendChild(row);
    }
    body.appendChild(list);
  }

  const mentions = data.mentions && data.mentions.items ? data.mentions : { count: 0, items: [] };
  if (!mentions.count) return;

  const mhead = document.createElement('div');
  mhead.className = 'hist-head';
  mhead.style.marginTop = '14px';
  mhead.innerHTML = `<b>${mentions.count} 处提到了这篇，但没写成双链</b>`
    + '<span>点行尾的 ⛓ 把那处包成 <code>[[…]]</code>，点行本身跳到原文</span>';
  body.appendChild(mhead);

  const mlist = document.createElement('div');
  mlist.className = 'backlink-list';
  const shown = mentions.items.slice(0, 60);
  for (const item of shown) {
    const row = makeRefRow(item.text, item.id + (item.heading ? ` · ${item.heading}` : ''), () => jumpToMention(item));
    row.style.cursor = 'pointer';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'todo-jump';
    btn.title = `把这里转成 [[${targetBase}]]`;
    btn.textContent = '⛓';
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      linkMention(item, targetBase);
    });
    row.appendChild(btn);
    mlist.appendChild(row);
  }
  body.appendChild(mlist);

  if (mentions.count > shown.length) {
    const foot = document.createElement('div');
    foot.className = 'hist-foot';
    foot.textContent = `只显示前 ${shown.length} 处，共 ${mentions.count} 处`;
    body.appendChild(foot);
  }
}

/** 一行引用 / 提及的通用骨架：左边片段 + 来源，右边按钮由调用方补 */
function makeRefRow(snippet, metaText, onJump) {
  const row = document.createElement('div');
  row.className = 'backlink-row todo-row';
  const main = document.createElement('div');
  main.className = 'todo-main';
  const text = document.createElement('span');
  text.className = 'todo-text';
  text.textContent = snippet || '（空行）';
  const meta = document.createElement('span');
  meta.className = 'todo-meta';
  meta.textContent = metaText;
  main.append(text, meta);
  row.appendChild(main);
  if (onJump) row.addEventListener('click', onJump);
  return row;
}

/** 跳到「提到但没链接」的那一行 */
async function jumpToMention(item) {
  if (state.currentId !== item.id) {
    await flushSave();
    await openNote(item.id);
  }
  jumpToLine(item.line);
}

/** 把某一行的提及就地包成 [[双链]] */
async function linkMention(item, targetBase) {
  if (state.currentId !== item.id) {
    await flushSave();
    await openNote(item.id);
  }
  const lines = el.editor.value.split('\n');
  const raw = lines[item.line];
  if (raw == null) { toast('这一行刚被改过，刷新列表再试', true); return; }
  if (raw.includes(`[[${targetBase}]]`)) { toast('这一行已经链上了', true); return; }
  let idx = item.index;
  if (raw.slice(idx, idx + targetBase.length) !== targetBase) idx = raw.indexOf(targetBase);
  if (idx < 0) { toast('没找到这个词，可能刚被改过', true); return; }
  // item.index 是「行内偏移」，替换要的是全文偏移，得加上前面所有行
  const lineStart = item.line === 0 ? 0 : lines.slice(0, item.line).join('\n').length + 1;
  const start = lineStart + idx;
  const linked = `[[${targetBase}]]`;
  // 走 replaceEditorText：execCommand 路径能进原生 undo 栈，Ctrl+Z 撤得掉
  replaceEditorText(linked, start, start + targetBase.length, start + linked.length, start + linked.length);
  markEdited();
  closeDrawer();
  setStatus(`已链到《${targetBase}》`, 'ok');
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

/* ---------- 孤立笔记：既没链接也常没标签的那批 ---------- */

const ORPHAN_GROUPS = [
  { key: 'isolated', title: '完全孤立', desc: '没有出链、没有入链、没有标签' },
  { key: 'noLink', title: '有标签但没链接', desc: '靠标签还能搜到，但不在双链网络里' },
  { key: 'noTag', title: '有链接但没标签', desc: '顺双链走得到，按标签却搜不出来' },
];

async function renderOrphans() {
  const body = el.drawerBody;
  body.textContent = '';
  const loading = document.createElement('div');
  loading.className = 'drawer-empty';
  loading.textContent = '扫描链接与标签…';
  body.appendChild(loading);

  let data;
  try {
    data = await api('/api/notes/orphans');
  } catch (err) {
    body.innerHTML = `<div class="drawer-empty">读取失败：${escapeHtml(err.message)}</div>`;
    return;
  }
  body.textContent = '';

  const totalHits = ORPHAN_GROUPS.reduce((n, g) => n + (data[g.key] || []).length, 0);
  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `<b>${data.total} 篇里有 ${totalHits} 篇需要整理</b>`
    + '<span>口算口径：出链 = 本篇写了 [[别的笔记]]；入链 = 别的笔记写了 [[本篇]]</span>';
  body.appendChild(head);

  if (!totalHits) {
    const empty = document.createElement('div');
    empty.className = 'drawer-empty';
    empty.textContent = '很干净——每篇笔记至少有链接或有标签。';
    body.appendChild(empty);
    return;
  }

  for (const g of ORPHAN_GROUPS) {
    const items = data[g.key] || [];
    if (!items.length) continue;
    const section = document.createElement('div');
    section.className = 'hist-head';
    section.style.marginTop = '14px';
    section.innerHTML = `<b>${g.title}（${items.length}）</b><span>${g.desc}</span>`;
    body.appendChild(section);

    const list = document.createElement('div');
    list.className = 'backlink-list';
    for (const item of items.slice(0, 80)) {
      const meta = `出 ${item.out} · 入 ${item.in} · 标签 ${item.tags} · ${fmtTime(item.mtime)}`;
      const row = makeRefRow(item.id, meta, async () => {
        await flushSave();
        await openNote(item.id);
        closeDrawer();
      });
      row.style.cursor = 'pointer';
      row.title = `打开《${item.id}》`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'todo-jump';
      btn.title = '打开这篇';
      btn.textContent = '↗';
      btn.addEventListener('click', async (event) => {
        event.stopPropagation();
        await flushSave();
        await openNote(item.id);
        closeDrawer();
      });
      row.appendChild(btn);
      list.appendChild(row);
    }
    body.appendChild(list);
    if (items.length > 80) {
      const foot = document.createElement('div');
      foot.className = 'hist-foot';
      foot.textContent = `只显示前 80 篇，共 ${items.length} 篇`;
      body.appendChild(foot);
    }
  }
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
  tip.textContent = '内置骨架：「新建」按模板开一篇，「插入」追加到当前笔记光标处。{{date}} {{time}} {{weekday}} {{title}} {{folder}} 会自动换成实际值，{{cursor}} 决定光标落点。';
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
    while ((m = WIKI_FRONT_RE.exec(clean))) {
      // [[笔记#小节]] 算链接到「笔记」，锚点不参与目标匹配
      const t = m[1].trim();
      const i = t.indexOf('#');
      const name = (i >= 0 ? t.slice(0, i) : t).trim();
      if (name) set.add(name);
    }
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
