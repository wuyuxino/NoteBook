/* NoteBook 前端｜附件清理 / 导出
 * 原 app.js 第 3951–4420 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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

/* ------------------------------------------------------------------ *
 *  导入备份 zip：选文件 → 服务端干跑预览 → 选冲突策略 → 真正写入
 * ------------------------------------------------------------------ */

let restoreFile = null;
let restoreEls = null;

function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

function restoreModal() {
  if (restoreEls) return restoreEls;
  const mask = document.getElementById('restore');
  if (!mask) return null;
  restoreEls = {
    mask,
    file: document.getElementById('restore-file'),
    summary: document.getElementById('restore-summary'),
    conflict: document.getElementById('restore-conflict'),
    modes: document.getElementById('restore-modes'),
    apply: document.getElementById('restore-apply'),
    cancel: document.getElementById('restore-cancel'),
    input: document.getElementById('restore-file-input'),
  };
  return restoreEls;
}

function pickBackupZip() {
  const ui = restoreModal();
  if (!ui) { toast('导入弹窗没加载出来', true); return; }
  ui.input.value = '';
  ui.input.click();
}

function restoreMode() {
  const ui = restoreModal();
  const picked = ui.mask.querySelector('input[name="restore-mode"]:checked');
  return picked ? picked.value : 'skip';
}

async function previewBackupZip(file) {
  const ui = restoreModal();
  restoreFile = file;
  ui.file.textContent = `${file.name} · ${fmtBytes(file.size)}`;
  ui.summary.textContent = '正在读取备份…';
  ui.apply.disabled = true;
  ui.modes.hidden = true;
  ui.conflict.hidden = true;
  ui.mask.hidden = false;
  try {
    const data = await api(`/api/restore?dry=1&mode=skip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: file,
    }, 120000);
    const total = (data.manifest && data.manifest.noteCount) || 0;
    const newNotes = data.notes.added;
    const conflictCount = data.notes.skipped;
    const rows = [
      `备份里共 ${data.files} 个条目`,
      total ? `（导出时 ${total} 篇笔记）` : '',
      `：新增 ${newNotes} 篇`,
      conflictCount ? `，${conflictCount} 篇同名` : '',
      `，附件新增 ${data.assets.added} 个`,
      data.notes.invalid ? `，${data.notes.invalid} 个文件名不合法已跳过` : '',
    ];
    ui.summary.textContent = rows.filter(Boolean).join('');
    if (conflictCount) {
      ui.conflict.hidden = false;
      const head = document.createElement('div');
      head.className = 'restore-conflict-head';
      head.textContent = '同名的笔记（默认原样保留）：';
      const list = document.createElement('div');
      list.className = 'restore-conflict-list';
      for (const id of data.conflicts) {
        const chip = document.createElement('span');
        chip.className = 'restore-conflict-chip';
        chip.textContent = id;
        list.appendChild(chip);
      }
      if (conflictCount > data.conflicts.length) {
        const more = document.createElement('span');
        more.className = 'restore-conflict-chip restore-conflict-more';
        more.textContent = `…另 ${conflictCount - data.conflicts.length} 篇`;
        list.appendChild(more);
      }
      ui.conflict.textContent = '';
      ui.conflict.append(head, list);
      ui.modes.hidden = false;
    }
    ui.apply.disabled = newNotes === 0 && data.assets.added === 0 && !conflictCount;
    ui.apply.textContent = '开始导入';
  } catch (err) {
    ui.summary.textContent = `读不了这个备份：${err.message || '未知错误'}`;
    ui.apply.disabled = true;
  }
}

async function runRestore() {
  const ui = restoreModal();
  if (!restoreFile) return;
  const mode = restoreMode();
  ui.apply.disabled = true;
  ui.apply.textContent = '导入中…';
  try {
    const data = await api(`/api/restore?mode=${encodeURIComponent(mode)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: restoreFile,
    }, 300000);
    const n = data.notes;
    const parts = [];
    if (n.added) parts.push(`新增 ${n.added} 篇`);
    if (n.renamed) parts.push(`另存 ${n.renamed} 篇`);
    if (n.overwritten) parts.push(`覆盖 ${n.overwritten} 篇`);
    if (n.skipped) parts.push(`跳过 ${n.skipped} 篇`);
    if (data.assets.added || data.assets.renamed) parts.push(`附件 +${data.assets.added + data.assets.renamed}`);
    ui.mask.hidden = true;
    restoreFile = null;
    toast(`导入完成：${parts.join('，') || '没有变化'}`);
    await refreshNotes();
    if (state.currentId) {
      try { await openNote(state.currentId); } catch { /* 当前笔记可能就在备份里被换掉了 */ }
    }
  } catch (err) {
    ui.apply.disabled = false;
    ui.apply.textContent = '开始导入';
    ui.summary.textContent = `导入失败：${err.message || '未知错误'}`;
    toast(err.message || '导入失败', true);
  }
}

(function initRestore() {
  const ui = restoreModal();
  if (!ui) return;
  ui.input.addEventListener('change', () => {
    const file = ui.input.files && ui.input.files[0];
    if (file) previewBackupZip(file).catch((err) => toast(err.message, true));
  });
  ui.apply.addEventListener('click', runRestore);
  ui.cancel.addEventListener('click', () => {
    ui.mask.hidden = true;
    restoreFile = null;
  });
  ui.mask.addEventListener('click', (event) => {
    if (event.target === ui.mask) {
      ui.mask.hidden = true;
      restoreFile = null;
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !ui.mask.hidden) {
      ui.mask.hidden = true;
      restoreFile = null;
    }
  });
})();
