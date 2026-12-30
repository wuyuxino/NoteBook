/* NoteBook 前端｜计算器 / 飘雪 / 无障碍补标
 * 原 app.js 第 5828–6341 行；经典脚本，与其它文件共享全局作用域 */

'use strict';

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
    applyText(value.slice(0, pos) + text + value.slice(pos), pos + text.length, { force: true });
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
  green: { flake: '255,255,255', sky: '198,224,200' },
  slate: { flake: '238,244,252', sky: '188,206,228' },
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

/** 系统级"减少动态效果"偏好（Windows：设置 → 辅助功能 → 视觉效果 → 动画效果） */
function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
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
  // 系统开了"减少动态效果"就别让雪一直动：只画一帧静态的，位置和配色照旧
  if (prefersReducedMotion()) {
    const { canvas } = snowEls();
    const ctx = canvas && canvas.getContext('2d');
    if (ctx) snowDraw(0, ctx);
    return;
  }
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
  window.addEventListener('resize', () => {
    if (!snowState.on) return;
    snowLayout();           // 重排粒子，顺手把静态帧重画一遍
    snowStop();
    snowStart();
  });
  // 切到别的标签页就别 60fps 空转了
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) snowStop();
    else if (snowState.on) snowStart();
  });
  // 用户在系统里开关"动画效果"时即时跟上：开了动画就停成静态，关了就恢复飘
  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => { if (snowState.on) { snowStop(); snowStart(); } };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch { /* 老浏览器没有 matchMedia 就不管 */ }
  setSnow(localStorage.getItem(SNOW_KEY) === '1', { persist: false });
})();

/** 图标按钮只有 title 当提示，读屏软件念不出用途：统一补 aria-label，纯装饰的 svg 藏掉。
 *  静态按钮启动时扫一遍；抽屉 / 列表里动态建出来的按钮用 MutationObserver 补上。 */
function applyA11yLabels(root) {
  const scope = root && root.querySelectorAll ? root : document;
  const buttons = [];
  if (scope.matches && scope.matches('.icon-btn')) buttons.push(scope);
  scope.querySelectorAll('.icon-btn').forEach((b) => buttons.push(b));
  buttons.forEach((btn) => {
    if (!btn.getAttribute('aria-label')) {
      const label = btn.getAttribute('title') || btn.dataset.tip || '';
      if (label) btn.setAttribute('aria-label', label);
    }
    btn.querySelectorAll('svg').forEach((svg) => {
      if (!svg.hasAttribute('aria-hidden')) svg.setAttribute('aria-hidden', 'true');
    });
  });
}

(function initA11y() {
  applyA11yLabels(document);
  try {
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        r.addedNodes.forEach((node) => {
          if (node.nodeType === 1) applyA11yLabels(node);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch { /* 没有 MutationObserver 就只靠启动那一遍 */ }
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
  } else if (btn.dataset.export === 'restore') {
    pickBackupZip();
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

/* 主题：点一下开三选一浮层（以前是盲循环，看不见当前是哪个 / 下一个是谁） */
const themeMenu = document.getElementById('theme-menu');
function syncThemeMenu() {
  if (!themeMenu) return;
  const cur = document.documentElement.dataset.theme || 'dark';
  themeMenu.querySelectorAll('[data-theme-pick]').forEach((b) => {
    b.classList.toggle('on', b.dataset.themePick === cur);
  });
}
function setThemeMenu(on) {
  if (!themeMenu) return;
  themeMenu.hidden = !on;
  el.btnTheme.classList.toggle('on', on);
  el.btnTheme.setAttribute('aria-expanded', on ? 'true' : 'false');
  if (on) syncThemeMenu();
}
if (themeMenu) {
  el.btnTheme.setAttribute('aria-haspopup', 'true');
  el.btnTheme.addEventListener('click', (event) => {
    event.stopPropagation();
    setThemeMenu(themeMenu.hidden);
  });
  themeMenu.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-theme-pick]');
    if (!pick) return;
    applyTheme(pick.dataset.themePick);
    syncThemeMenu();
    setTimeout(() => setThemeMenu(false), 0);
  });
  document.addEventListener('click', (event) => {
    if (!themeMenu.hidden && !event.target.closest('.sidebar-foot')) setThemeMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !themeMenu.hidden) setThemeMenu(false);
  });
  window.nbThemeSync = syncThemeMenu;
  syncThemeMenu();
} else {
  el.btnTheme.addEventListener('click', () => {
    applyTheme(nextTheme());
  });
}

if (el.btnCompact) {
  el.btnCompact.addEventListener('click', () => {
    applyCompact(!document.body.classList.contains('compact-list'));
  });
}

/* 搜索语法：输入框右侧的 ？ —— 常驻会让搜索框变吵，所以只在 hover / 聚焦时露出来 */
const btnSearchHelp = document.getElementById('search-help');
const searchHelpMenu = document.getElementById('search-help-menu');
if (btnSearchHelp && searchHelpMenu) {
  const setHelp = (on) => {
    searchHelpMenu.hidden = !on;
    btnSearchHelp.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  btnSearchHelp.addEventListener('click', (event) => {
    event.stopPropagation();
    setHelp(searchHelpMenu.hidden);
  });
  // 点某一条语法 = 把这段骨架写进搜索框并聚焦，省得照着抄
  searchHelpMenu.addEventListener('click', (event) => {
    const row = event.target.closest('[data-help]');
    if (!row) return;
    const map = {
      tag: 'tag:', path: 'path:', title: 'title:', date: 'after:', has: 'has:image', orphan: 'orphan:', quote: '""',
    };
    const seed = map[row.dataset.help] || '';
    el.search.value = (el.search.value.trim() ? el.search.value.trim() + ' ' : '') + seed;
    el.search.focus();
    el.search.setSelectionRange(el.search.value.length, el.search.value.length);
    setTimeout(() => setHelp(false), 0);
  });
  document.addEventListener('click', (event) => {
    if (searchHelpMenu.hidden) return;
    if (event.target.closest('#search-help-menu') || event.target.closest('#search-help')) return;
    setHelp(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !searchHelpMenu.hidden) setHelp(false);
  });
}

/* 状态栏：左边补「行 x，列 y」，右边补一个保存状态点（脏 / 存盘中 / 已保存） */
(function initStatusExtra() {
  const posEl = document.getElementById('cursor-pos');
  const dotEl = document.getElementById('save-dot');
  const ed = document.getElementById('editor');
  const paintPos = () => {
    if (!posEl || !ed) return;
    if (!state.currentId || document.activeElement !== ed) { posEl.hidden = true; return; }
    const before = ed.value.slice(0, ed.selectionStart || 0);
    const lines = before.split('\n');
    const line = lines.length;
    const col = lines[lines.length - 1].length + 1;
    posEl.textContent = `行 ${line}，列 ${col}`;
    posEl.hidden = false;
  };
  if (ed) {
    ed.addEventListener('keyup', paintPos);
    ed.addEventListener('click', paintPos);
    ed.addEventListener('select', paintPos);
    ed.addEventListener('blur', paintPos);
  }
  if (dotEl) {
    const flag = document.getElementById('save-flag');
    const syncDot = () => {
      const dirty = flag && !flag.hidden;
      dotEl.classList.toggle('dirty', !!dirty);
      dotEl.title = dirty ? '有改动未保存（Ctrl+S 立即保存）' : '已保存';
    };
    // #save-flag 的显隐就是「脏了没」的唯一真相，监听它的 hidden 变化即可
    if (window.MutationObserver && flag) {
      new MutationObserver(syncDot).observe(flag, { attributes: true, attributeFilter: ['hidden'] });
    }
    setInterval(syncDot, 1200);   // 兜底：保存流程改了也能跟上
    syncDot();
  }
  window.nbStatusPaint = paintPos;
})();

/* 预览图片：加载中给骨架、加载完淡入；失败画虚框（图片是 lazy 的，先占位再慢慢长出来） */
(function initPreviewImages() {
  const host = document.getElementById('preview') || document.querySelector('.markdown-body');
  if (!host) return;
  document.documentElement.classList.add('nb-imgfade');
  const mark = (img) => {
    if (img.dataset.img) return;
    if (img.complete) {
      img.dataset.img = img.naturalWidth > 0 ? 'ok' : 'fail';
      return;
    }
    img.dataset.img = 'load';
    img.addEventListener('load', () => { img.dataset.img = 'ok'; }, { once: true });
    img.addEventListener('error', () => { img.dataset.img = 'fail'; }, { once: true });
  };
  let queued = false;
  const scan = () => {
    queued = false;
    host.querySelectorAll('img').forEach(mark);
  };
  const kick = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  };
  scan();
  if (window.MutationObserver) {
    new MutationObserver(kick).observe(host, { childList: true, subtree: true });
  }
  // 预览整篇重画（切主题 / 切笔记）后老节点会被替换，重扫一次
  window.nbImgRescan = kick;
})();

/* 顶栏右侧「更多操作」：清理 HTML / 涂鸦板 / 删除笔记 收进一个小浮层 */
const btnToolMore = document.getElementById('btn-tool-more');
const toolMoreMenu = document.getElementById('tool-more-menu');
if (btnToolMore && toolMoreMenu) {
  const setToolMore = (on) => {
    toolMoreMenu.hidden = !on;
    btnToolMore.classList.toggle('on', on);
    btnToolMore.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  btnToolMore.addEventListener('click', (event) => {
    event.stopPropagation();
    setToolMore(toolMoreMenu.hidden);
  });
  // 菜单项自己的点击处理先跑完，再收浮层
  toolMoreMenu.addEventListener('click', (event) => {
    if (event.target.closest('button')) setTimeout(() => setToolMore(false), 0);
  });
  document.addEventListener('click', (event) => {
    if (toolMoreMenu.hidden) return;
    if (event.target.closest('#tool-more-menu') || event.target.closest('#btn-tool-more')) return;
    setToolMore(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !toolMoreMenu.hidden) setToolMore(false);
  });
}

for (const btn of el.modeSwitch.querySelectorAll('button')) {
  btn.addEventListener('click', () => applyMode(btn.dataset.mode));
}

// 命令面板：Ctrl+P 在浏览器 / WebView 里常被当成“打印”吃掉，所以多留两个入口
const btnCommand = document.getElementById('btn-command');
if (btnCommand) {
  btnCommand.addEventListener('click', () => {
    if (el.palette.hidden) openPalette();
    else closePalette();
  });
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
  // Ctrl+K：不在编辑器里时也当命令面板（编辑器里的 Ctrl+K 是插入链接）
  if (key === 'k' && !event.shiftKey) {
    const tag = (event.target && event.target.tagName) || '';
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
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

// 心跳已并入 /api/events 的 SSE 长连接（服务端每 20 秒发保活帧），不再单独轮询

/* ================================================================
 *  字号：正文档位（--body-font-size）+ 界面缩放（html[data-ui]）
 *  正文是阅读面，一个 CSS 变量就能同时带动编辑器与预览（标题用 em 跟着走）；
 *  界面字全是写死的 px，所以另做一个精选覆盖层，只放大真正「读字」的那几处。
 * ================================================================ */
(function initFontSize() {
  const BODY_STEPS = [13, 14.5, 16, 18, 20];
  const BODY_DEFAULT = 14.5;
  const UI_STEPS = ['base', 'lg', 'xl'];
  const UI_LABEL = { base: '标准', lg: '大', xl: '特大' };
  const root = document.documentElement;

  const btn = document.getElementById('btn-font');
  const pop = document.getElementById('font-menu');
  if (!btn || !pop) return;

  const readBody = () => {
    const v = parseFloat(localStorage.getItem(LS.bodyFont));
    return BODY_STEPS.indexOf(v) >= 0 ? v : BODY_DEFAULT;
  };
  const readUi = () => {
    const v = localStorage.getItem(LS.uiScale);
    return UI_STEPS.indexOf(v) >= 0 ? v : 'base';
  };

  function paintBody(px) {
    root.style.setProperty('--body-font-size', px + 'px');
    // 字越大行距略收（1.78 → 1.70），否则一屏字太少、长文翻起来累
    root.style.setProperty('--body-line-height', String(px >= 18 ? 1.7 : px >= 16 ? 1.74 : 1.78));
  }
  function paintUi(v) {
    if (v === 'base') root.removeAttribute('data-ui');
    else root.setAttribute('data-ui', v);
    btn.title = '字号：正文 ' + readBody() + 'px / 界面 ' + UI_LABEL[v];
  }
  function sync() {
    const body = readBody();
    const ui = readUi();
    pop.querySelectorAll('#fp-body button').forEach((b) => {
      b.classList.toggle('on', parseFloat(b.dataset.body) === body);
    });
    pop.querySelectorAll('#fp-ui button').forEach((b) => {
      b.classList.toggle('on', b.dataset.ui === ui);
    });
  }
  function close() {
    pop.hidden = true;
    btn.classList.remove('on');
    btn.setAttribute('aria-expanded', 'false');
  }
  function open() {
    sync();
    pop.hidden = false;
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
    // 侧栏被拖得比浮层还窄时，浮层会有一截跑到窗口外：量一下真实位置，
    // 用 translateX 往回推（不改 left/right 锚点，关掉再开时才不会越偏越远）
    // 锚点：浮层右边缘对齐 A 按钮右边缘（贴着按钮长出来，而不是贴着侧栏左墙）
    pop.style.transform = 'none';
    const r = pop.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    let dx = br.right - r.right;
    if (r.right + dx > window.innerWidth - 8) dx = window.innerWidth - 8 - r.right;
    if (r.left + dx < 8) dx = 8 - r.left;
    if (dx) pop.style.transform = 'translateX(' + Math.round(dx) + 'px)';
  }
  const toggle = () => (pop.hidden ? open() : close());

  window.nbFont = {
    body: () => readBody(),
    ui: () => readUi(),
    setBody(px) {
      const v = BODY_STEPS.indexOf(px) >= 0 ? px : BODY_DEFAULT;
      localStorage.setItem(LS.bodyFont, String(v));
      paintBody(v);
      paintUi(readUi());
      sync();
      return v;
    },
    setUi(v) {
      const x = UI_STEPS.indexOf(v) >= 0 ? v : 'base';
      localStorage.setItem(LS.uiScale, x);
      paintUi(x);
      sync();
      return x;
    },
    bigger() {
      const i = BODY_STEPS.indexOf(readBody());
      return window.nbFont.setBody(BODY_STEPS[Math.min(BODY_STEPS.length - 1, i + 1)]);
    },
    smaller() {
      const i = BODY_STEPS.indexOf(readBody());
      return window.nbFont.setBody(BODY_STEPS[Math.max(0, i - 1)]);
    },
  };

  paintBody(readBody());
  paintUi(readUi());
  sync();

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });
  pop.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.body) window.nbFont.setBody(parseFloat(b.dataset.body));
    else if (b.dataset.ui) window.nbFont.setUi(b.dataset.ui);
  });
  document.addEventListener('click', (e) => {
    if (pop.hidden) return;
    if (pop.contains(e.target) || btn.contains(e.target)) return;
    close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) close();
  });
  window.addEventListener('resize', () => { if (!pop.hidden) close(); });
})();
