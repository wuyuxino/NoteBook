/* NoteBook 前端｜Markdown 渲染
 * 原 app.js 第 282–1145 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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

/** 图片尺寸后缀：![alt](assets/x.png =400) / =400x300 / =x300 → 内联 style */
function imgSizeAttr(w, h) {
  const W = w ? Math.min(4000, Math.max(1, Number(w))) : 0;
  const H = h ? Math.min(4000, Math.max(1, Number(h))) : 0;
  if (!W && !H) return '';
  const parts = [];
  if (W) parts.push(`width:${W}px`);
  if (H) parts.push(`height:${H}px`);
  if (W && H) parts.push('max-width:100%');   // 两个都给时别撑破版面
  return ` style="${parts.join(';')}"`;
}

/** 附件图片的真实像素宽高（服务端 /api/assets/meta 给的），用于消掉「图加载完页面跳一下」 */
function imgMetaAttr(src) {
  const key = String(src || '').replace(/^(?:\.\/)?assets\//i, '');
  const wh = state.assetMeta && state.assetMeta[key];
  if (!wh || !(wh[0] > 0) || !(wh[1] > 0)) return '';
  return ` width="${wh[0]}" height="${wh[1]}"`;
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
    // 不用 iframe 内嵌（浏览器内置阅读器在 iframe 里会反复重载，实测每秒两次、页面失联）；
    // 改成卡片 + 内置 pdf.js 阅读器（离线、按需加载）
    return `<div class="pdf-card"><div class="pdf-head"><span class="pdf-icon">📕</span>`
      + `<span class="pdf-main"><span class="pdf-name">${escapeHtml(label)}</span>`
      + `<span class="pdf-path">${escapeHtml(String(src))}</span></span>`
      + `<span class="pdf-tag">PDF</span></div>`
      + `<div class="pdf-acts"><button type="button" class="pdf-btn" data-pdf="${escapeHtml(href)}" data-pdf-name="${escapeHtml(label)}">在页面内看</button>`
      + `<a class="pdf-btn" href="${href}" target="_blank" rel="noopener">新窗口打开</a>`
      + `<a class="pdf-btn" href="${href}" download="${escapeHtml(label)}">下载</a></div></div>`;
  }
  return `<a class="file-card" href="${href}" target="_blank" rel="noopener" download="${escapeHtml(label)}">`
    + `<span class="file-icon">📄</span>`
    + `<span class="file-main"><span class="file-name">${escapeHtml(label)}</span>`
    + `<span class="file-path">${escapeHtml(String(src))}</span></span>`
    + `<span class="file-dl">下载</span></a>`;
}

const BADGE_COLORS = ['purple', 'blue', 'green', 'orange', 'red', 'gray'];

/** 行内文字色 / 底色可用的颜色名（{red:文字} / {bg:red:文字}） */
const TEXT_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
const TEXT_COLOR_NAMES = { red: '红', orange: '橙', yellow: '黄', green: '绿', blue: '蓝', purple: '紫', gray: '灰' };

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
  // 图片：![alt](assets/x.png) 或带尺寸 ![alt](assets/x.png =400) / =400x300 / =x300
  //        也支持图注：![alt](assets/x.png "图注文字")
  //        注意此时整行已经过 escapeHtml，标题两侧的引号可能是 &quot;
  s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]+)(?:\s*=\s*(\d{0,4})(?:x(\d{0,4}))?)?(?:\s+(&quot;|")([^"\n]*?)\5)?\)/g,
    (_, alt, src, w, h, q, cap) => {
      if (assetIsMissing(src)) return missingFileHtml('image', alt, src);
      const sizeAttr = imgSizeAttr(w, h);
      const img = `<img src="${resolveAsset(src)}" alt="${alt}"${sizeAttr}${sizeAttr ? '' : imgMetaAttr(src)} loading="lazy" decoding="async">`;
      return cap && cap.trim()
        ? `<figure class="img-fig">${img}<figcaption>${cap}</figcaption></figure>`
        : img;
    });
  s = s.replace(/\[\[([^\]\n]+)\]\]/g, (_, rawName) => {
    // [[笔记#小节标题]]：链接目标是 # 之前那段，# 之后是标题锚点；[[#小节]] 表示本篇内跳转
    const raw = rawName.trim();
    const hash = raw.indexOf('#');
    const name = hash >= 0 ? raw.slice(0, hash).trim() : raw;
    const anchor = hash >= 0 ? raw.slice(hash + 1).trim() : '';
    const exists = name ? knownNotes.has(name) : !!state.currentId;
    const cls = `wiki-link${exists ? '' : ' missing'}${anchor ? ' has-anchor' : ''}`;
    const target = ` data-note="${name}"`;
    const anchorAttr = anchor ? ` data-anchor="${anchor}"` : '';
    const label = name
      ? `${name}${anchor ? `<span class="wiki-sec"># ${anchor}</span>` : ''}`
      : `<span class="wiki-sec"># ${anchor}</span>`;
    return `<a class="${cls}"${target}${anchorAttr}>${label}</a>`;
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
  // 文字色 {red:文字} / 底色 {bg:yellow:文字}：只认白名单里的颜色名，
  // 免得把正文里手写的 {key:value}、JSON 片段当成语法
  s = s.replace(/\{(bg:)?([a-z]+):([^{}\n]+)\}/g, (whole, bg, name, body) => (
    TEXT_COLORS.indexOf(name) >= 0 ? `<span class="${bg ? 'tb-' : 'tc-'}${name}">${body}</span>` : whole
  ));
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

function tableHtml(header, aligns, rows, cols) {
  const th = header.map((c, k) => `<th data-cell-r="0" data-cell-c="${k}"${alignAttr(aligns[k])}>${inlineMd(c)}</th>`).join('');
  const trs = rows.map((r, i) => `<tr>${header
    .map((_, k) => `<td data-cell-r="${i + 1}" data-cell-c="${k}"${alignAttr(aligns[k])}>${inlineMd(r[k] || '')}</td>`)
    .join('')}</tr>`).join('');
  // 列宽指令存在时才输出 colgroup + 标记，预览里据此开放拖拽（否则保持原来的自适应宽度）
  if (!Array.isArray(cols)) {
    return `<div class="table-wrap" data-nb-tbl="1"><table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
  }
  const colgroup = `<colgroup>${cols.map((w) => (w ? `<col style="width:${w}">` : '<col>')).join('')}</colgroup>`;
  return `<div class="table-wrap" data-nb-tbl="1" data-nb-cols="1"><table>${colgroup}<thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

/**
 * 表格下方的列宽指令：`<!-- nb:cols 30%,25%,auto -->`
 * 放在表格最后一行之后（单独一行），Markdown 原生语法没有列宽位置，用它补上。
 * 渲染时转成 <colgroup>，预览里拖列边界会回写这一行；导出到别的编辑器只是个注释，不影响阅读。
 * 百分比优先（跟着预览宽度自适应）；早期写过的纯数字按 px 兼容。
 */
const COLS_DIRECTIVE_RE = /^\s*<!--\s*nb:cols\s+(.*?)\s*-->\s*$/i;

function parseColWidths(raw, count) {
  const parts = String(raw || '').split(',').map((s) => s.trim()).filter((s) => s !== '');
  if (!parts.length) return null;
  const out = [];
  for (let k = 0; k < count; k += 1) {
    const v = parts[k];
    if (!v || /^auto$/i.test(v)) { out.push(null); continue; }
    if (/%$/.test(v)) {
      const p = parseFloat(v);
      out.push(Number.isFinite(p) && p >= 2 && p <= 96 ? `${Math.round(p * 10) / 10}%` : null);
      continue;
    }
    const n = parseInt(v, 10);
    out.push(Number.isFinite(n) && n >= 24 ? `${n}px` : null);
  }
  return out;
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

/** ```html 块的主题变量桥：从网上抄来的交互片段基本都写 shadcn/Tailwind 的变量名
 *  （--muted / --muted-foreground / --foreground / --border-radius-md / --status-success…），
 *  NoteBook 里没有这几号，var() 一取空，字色边框全退回默认，看着像"样式没生效"。
 *  这里按当前主题把 NoteBook 的 token 映射过去，片段贴进来就长得对。 */
function htmlThemeVars() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => (cs.getPropertyValue(name) || fallback).trim() || fallback;
  const text = v('--text', '#222222');
  const dim = v('--text-dim', '#666666');
  const muted = v('--bg-hover', '#f0f0f4');
  const border = v('--border', '#e2e2e7');
  const accent = v('--accent', '#6d5ce7');
  const ok = v('--tc-green', '#2e9e5b');
  const danger = v('--danger', '#f0645c');
  return ':root{'
    + '--font-sans:ui-sans-serif,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;'
    + `--foreground:${text};--background:${v('--bg', '#ffffff')};`
    + `--muted:${muted};--muted-foreground:${dim};--text-dim:${dim};`
    + `--border:${border};--border-soft:${v('--border-soft', border)};`
    + `--accent:${accent};--primary:${accent};`
    + '--border-radius-md:8px;--border-radius-lg:12px;--radius-md:8px;--radius-lg:12px;'
    + `--status-success:${ok};--status-danger:${danger};`
    + '}'
    + `body{color:${text};font-family:var(--font-sans);}`;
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
    // 片段补一层基础外壳；本身已是完整 <html> 文档就原样用（只补主题变量桥）
    const framed = /<html[\s>]/i.test(code);
    const bridge = htmlThemeVars();
    const base = 'html,body{margin:0;padding:0;box-sizing:border-box;overflow:hidden;font-family:Roboto,"PingFang SC","Segoe UI",Arial,sans-serif;}body{padding:12px;}';
    let srcdoc;
    if (framed) {
      // 完整文档：能塞进 <head> 就塞，塞不进去也不硬来
      const injected = code.replace(/<head([^>]*)>/i, (m) => `${m}<style>${bridge}</style>`);
      srcdoc = injected;
    } else {
      srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${base}${bridge}</style></head><body>${code}</body></html>`;
    }
    return `<div class="code-block html-block">`
      + `<div class="code-head"><span class="code-lang">html</span>`
      + `<button type="button" class="html-run" title="在这个块里执行脚本（跑在无同源沙箱里，拿不到笔记数据）">运行</button>`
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
    ? `<figure class="grid-item"><img src="${resolveAsset(it.src)}" alt="${escapeHtml(it.alt)}"${imgMetaAttr(it.src)} loading="lazy" decoding="async">`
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
      let endNo = lines[j - 1].no;
      // 紧跟一行 <!-- nb:cols … --> 就吃进来，按它给列宽
      let cols = null;
      const dir = lines[j] ? COLS_DIRECTIVE_RE.exec(lines[j].text) : null;
      if (dir) {
        cols = parseColWidths(dir[1], header.length);
        if (cols) endNo = lines[j].no;
        if (cols) j += 1;
      }
      i = j;
      out.push(withRange(tableHtml(header, aligns, rows, cols), cur.no, endNo));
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
