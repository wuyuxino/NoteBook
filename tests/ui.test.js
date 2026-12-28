'use strict';
/* ================================================================
 *  前端 UI 冒烟测试（零依赖）
 *
 *  为什么要有它：server.test.js 只测接口，前端这些「坐标 / 撤销 / 菜单」类
 *  不变量永远测不到——工具条压字那个 bug 就是这么漏过去的。
 *
 *  做法：临时 notes 目录 + 临时端口起一份服务 → 用系统自带的 Chrome/Edge
 *  开无头实例 → 用 Node 自带的 WebSocket 直接讲 CDP（不需要 puppeteer）。
 *
 *  跑法：node.exe --test tests/ui.test.js
 *  没装 Chrome/Edge 的机器上整组用例 skip，不会红。
 * ================================================================ */

const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const APP_PORT = 5288;
const CDP_PORT = 9288;
const BASE = `http://127.0.0.1:${APP_PORT}`;

const BROWSER_CANDIDATES = [
  process.env.NOTEBOOK_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// taskkill 在部分受限环境里不在 PATH 上（直接从 GUI / 精简 PATH 启动 node 时），
// 必须走绝对路径；spawn 的 ENOENT 是异步 'error' 事件，try/catch 抓不到，会把整组用例挂红。
const TASKKILL = (() => {
  if (process.platform !== 'win32') return null;
  const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const cands = [path.join(sysRoot, 'System32', 'taskkill.exe'), 'taskkill'];
  for (const c of cands) {
    try { if (c === 'taskkill' || fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  return 'taskkill';
})();

function killTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (TASKKILL) {
      const child = spawn(TASKKILL, ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
      child.on('error', () => { try { proc.kill(); } catch { /* 已退出 */ } });
    } else {
      proc.kill();
    }
  } catch { /* 已经退出 */ }
}

function findBrowser() {
  return BROWSER_CANDIDATES.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || null;
}

function httpJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('timeout')));
  });
}

async function waitFor(label, fn, timeout = 20000, step = 150) {
  const until = Date.now() + timeout;
  let lastErr = null;
  while (Date.now() < until) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) { lastErr = err; }
    await sleep(step);
  }
  throw new Error(`等待超时：${label}${lastErr ? `（最后一次：${lastErr.message}）` : ''}`);
}

/** 极简 CDP 客户端：一条 WebSocket，按 id 匹配响应 */
function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg.id) return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`${msg.error.message || 'CDP 错误'}`));
      else entry.resolve(msg.result);
    });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')));
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          seq += 1;
          const id = seq;
          return new Promise((res, rej) => {
            pending.set(id, { resolve: res, reject: rej });
            ws.send(JSON.stringify({ id, method, params }));
            setTimeout(() => {
              if (pending.has(id)) {
                pending.delete(id);
                rej(new Error(`CDP 调用超时：${method}`));
              }
            }, 15000);
          });
        },
        close() { try { ws.close(); } catch { /* 已经关了 */ } },
      });
    });
  });
}

/** 在页面里跑一段 async 函数源码，返回 JSON 化的结果 */
async function evalJson(client, source) {
  const res = await client.send('Runtime.evaluate', {
    expression: source,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (res.exceptionDetails) {
    const detail = res.exceptionDetails;
    const text = (detail.exception && detail.exception.description) || detail.text || '页面脚本抛错';
    throw new Error(text.split('\n')[0]);
  }
  return res.result.value;
}

const FIXTURES = {
  '冒烟笔记.md': [
    '# 冒烟笔记',
    '',
    '这是给前端测试用的固定内容，不许手动改。',
    '',
    '## 表格',
    '',
    '| 列一 | 列二 | 列三 |',
    '| --- | --- | --- |',
    '| a | b | c |',
    '',
    '## 代码',
    '',
    '```js',
    'const a = 1;',
    '  const b = 2;',
    '```',
    '',
    '## 图',
    '',
    '![](assets/测试图.png)',
    '',
    '## 长段落',
    '',
    '前面这句话用来测试选中之后的浮动工具条会不会挡住正文，选中范围从这一行开始算。',
    '这一行是第二行，跨行选择的时候也在测试范围内。',
    '',
    '## HTML 块',
    '',
    '```html',
    '<div id="demo">0</div>',
    '<script>document.getElementById("demo").textContent = String(6 * 7);</script>',
    '```',
    '',
  ].join('\r\n'),
  '第二篇.md': ['# 第二篇', '', '用来验证侧栏有多条记录。', ''].join('\r\n'),
  '分类/子笔记.md': ['# 子笔记', '', '放在分类下面，用来量目录树的层级缩进。', ''].join('\r\n'),
};

test('前端 UI 冒烟测试', { timeout: 180000 }, async (t) => {
  const browser = findBrowser();
  if (!browser) {
    t.skip('这台机器上没有 Chrome / Edge，跳过 UI 测试');
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-ui-'));
  const notesDir = path.join(tmpRoot, 'notes');
  const profileDir = path.join(tmpRoot, 'profile');
  fs.mkdirSync(notesDir, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });
  for (const [name, body] of Object.entries(FIXTURES)) {
    const file = path.join(notesDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body, 'utf8');
  }
  // 1×1 的真 PNG：用来验「输入时右侧图片不该重建」
  const assetsDir = path.join(notesDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(path.join(assetsDir, '测试图.png'), Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AF+3KkAAAAASUVORK5CYII=',
    'base64',
  ));

  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      NOTEBOOK_NOTES_DIR: notesDir,
      NOTEBOOK_NO_OPEN: '1',
      NOTEBOOK_KEEPALIVE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (c) => { serverLog += c; });
  server.stderr.on('data', (c) => { serverLog += c; });

  const chrome = spawn(browser, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--window-size=1600,1000',
    `${BASE}/`,
  ], { stdio: 'ignore' });

  let client = null;
  try {
    await waitFor('临时服务起来', async () => {
      const list = await httpJson(`${BASE}/api/notes`);
      return Array.isArray(list) ? list : null;
    }, 15000);

    const target = await waitFor('无头浏览器调试接口', async () => {
      const pages = await httpJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
      return pages.find((p) => p.type === 'page' && p.url.startsWith(BASE)) || null;
    }, 20000, 250);

    client = await cdpConnect(target.webSocketDebuggerUrl);

    await waitFor('前端初始化完成', async () => {
      // 注意：state / el 都是经典脚本里的 let/const，不挂在 window 上，
      // 所以只能按全局词法作用域直接引用，外面套 try 防 ReferenceError
      const ready = await evalJson(client, `(() => {
        try {
          return Boolean(typeof state !== 'undefined' && state.notes
            && state.notes.length >= 2 && el && el.editor && el.list);
        } catch (err) { return false; }
      })()`);
      return ready === true;
    }, 25000);

    await evalJson(client, `(async () => {
      applyMode('edit');
      applyTheme('light');
      // 必须钉住「冒烟笔记」：state.notes 是按 mtime 排的，第二篇常常排在前面，
      // 打开错的那篇后面找 '前面这句话' / 'const a = 1;' 全都找不到（曾经偶发红）。
      const target = state.notes.find((n) => /冒烟笔记/.test(n.id)) || state.notes[0];
      await openNote(target.id);
      await new Promise((r) => setTimeout(r, 400));
      return el.editor.value.indexOf('前面这句话') >= 0;
    })()`);

    await t.test('编辑区正文列 812px 且居中', async () => {
      const box = await evalJson(client, `(async () => {
        applyMode('edit');
        await new Promise((r) => setTimeout(r, 300));
        const ed = el.editor;
        const cs = getComputedStyle(ed);
        const r = ed.getBoundingClientRect();
        const padL = parseFloat(cs.paddingLeft);
        const padR = parseFloat(cs.paddingRight);
        return {
          pane: Math.round(r.width),
          column: Math.round(r.width - padL - padR),
          padL: Math.round(padL),
          padR: Math.round(padR),
        };
      })()`);
      assert.ok(box.pane > 880, `面板宽度应大于 880，实际 ${box.pane}`);
      assert.ok(Math.abs(box.column - 812) <= 1, `正文列应为 812px，实际 ${box.column}`);
      assert.ok(Math.abs(box.padL - box.padR) <= 1, `左右内边距应对称，实际 ${box.padL} / ${box.padR}`);
    });

    await t.test('侧栏底栏只占一行，其余工具收进「更多」浮层', async () => {
      const before = await evalJson(client, `(() => {
        const foot = document.querySelector('.sidebar-foot').getBoundingClientRect();
        const menu = document.getElementById('foot-more-menu');
        const btns = Array.from(document.querySelectorAll('.foot-actions .icon-btn')).map((b) => b.getBoundingClientRect());
        return {
          footH: Math.round(foot.height),
          rows: new Set(btns.map((b) => Math.round(b.top))).size,
          btnCount: btns.length,
          menuHidden: menu.hidden,
        };
      })()`);
      assert.ok(before.footH <= 50, `底栏应只剩一行（≤50px），实际 ${before.footH}px`);
      assert.strictEqual(before.rows, 1, `底栏按钮应排成一行，实际 ${before.rows} 行`);
      assert.ok(before.btnCount <= 7, `底栏常驻按钮不应超过 7 个，实际 ${before.btnCount}`);
      assert.ok(before.menuHidden, '「更多」浮层默认应收起');

      const opened = await evalJson(client, `(async () => {
        document.getElementById('btn-foot-more').click();
        await new Promise((r) => setTimeout(r, 80));
        const menu = document.getElementById('foot-more-menu');
        const box = menu.getBoundingClientRect();
        const foot = document.querySelector('.sidebar-foot').getBoundingClientRect();
        const items = Array.from(menu.querySelectorAll('button')).map((b) => {
          const r = b.getBoundingClientRect();
          return { text: b.textContent.trim(), w: Math.round(r.width), over: b.scrollWidth > b.clientWidth + 1 };
        });
        return {
          hidden: menu.hidden,
          expanded: document.getElementById('btn-foot-more').getAttribute('aria-expanded'),
          above: Math.round(foot.top - box.bottom),
          width: Math.round(box.width),
          items,
        };
      })()`);
      assert.ok(!opened.hidden, '点「更多」后浮层应展开');
      assert.strictEqual(opened.expanded, 'true', 'aria-expanded 应同步为 true');
      assert.ok(opened.items.length >= 12, `浮层里应至少 12 项，实际 ${opened.items.length}`);
      assert.ok(opened.above >= 0 && opened.above < 20, `浮层应贴在底栏上方，实际间距 ${opened.above}px`);
      assert.deepStrictEqual(opened.items.filter((i) => i.over).map((i) => i.text), [], '浮层里的文字不应被截断');

      // 点菜单项要能照常开抽屉，并顺手把浮层关掉
      const afterClick = await evalJson(client, `(async () => {
        document.getElementById('btn-stars').click();
        await new Promise((r) => setTimeout(r, 400));
        const menu = document.getElementById('foot-more-menu');
        const out = {
          menuHidden: menu.hidden,
          drawerOpen: !!document.querySelector('.drawer.open, .drawer:not([hidden])'),
          expanded: document.getElementById('btn-foot-more').getAttribute('aria-expanded'),
        };
        document.body.click();
        await new Promise((r) => setTimeout(r, 60));
        out.footH = Math.round(document.querySelector('.sidebar-foot').getBoundingClientRect().height);
        return out;
      })()`);
      assert.ok(afterClick.drawerOpen, '点浮层里的「收藏」应照常打开抽屉');
      assert.ok(afterClick.menuHidden, '点完之后浮层应自动收起');
      assert.strictEqual(afterClick.expanded, 'false', 'aria-expanded 应回 false');
    });

    await t.test('目录树里笔记标题比父目录名靠右（层级方向不能反）', async () => {
      const xs = await evalJson(client, `(async () => {
        const find = () => {
          const folder = Array.from(document.querySelectorAll('.tree-name')).find((e) => e.textContent === '分类');
          const note = Array.from(document.querySelectorAll('.note-item-title')).find((e) => e.textContent === '子笔记');
          return { folder, note };
        };
        let { folder, note } = find();
        if (folder && !note) {            // 分类被折叠过就先展开
          folder.closest('.tree-row').click();
          await new Promise((r) => setTimeout(r, 250));
          ({ folder, note } = find());
        }
        if (!folder || !note) return null;
        return {
          folder: Math.round(folder.getBoundingClientRect().x),
          note: Math.round(note.getBoundingClientRect().x),
        };
      })()`);
      assert.ok(xs, '应能在树里找到「分类 / 子笔记」');
      assert.ok(xs.note >= xs.folder + 12, `笔记标题应比父目录名靠右至少 12px，实际目录 ${xs.folder} / 笔记 ${xs.note}`);
    });

    await t.test('工具条是等大图标按钮，面包屑指向当前分类且可点回去', async () => {
      const icons = await evalJson(client, `(() => {
        const btns = Array.from(document.querySelectorAll('.insert-group .insert-btn.icon-insert'));
        return btns.map((b) => {
          const r = b.getBoundingClientRect();
          return {
            title: b.title,
            w: Math.round(r.width),
            h: Math.round(r.height),
            svg: !!b.querySelector('svg'),
            label: b.textContent.trim(),
          };
        });
      })()`);
      assert.ok(icons.length >= 5, `工具条至少 5 个图标按钮，实际 ${icons.length}`);
      assert.deepStrictEqual(
        [...new Set(icons.map((i) => `${i.w}x${i.h}`))], ['24x24'],
        `所有图标按钮应同为 24×24，实际 ${icons.map((i) => `${i.w}x${i.h}`).join(', ')}`,
      );
      // 插入条外框（卡片）必须和 [编辑|分屏|预览]、导出按钮同高，且同一水平线
      const boxes = await evalJson(client, `(() => {
        const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect();
          return { h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
        return { insert: box('.insert-group'), mode: box('.mode-switch'), export: box('#btn-export') };
      })()`);
      const hs = [boxes.insert.h, boxes.mode.h, boxes.export.h];
      assert.strictEqual(new Set(hs).size, 1, `插入条 / 分段控件 / 导出应同高，实际 ${hs.join(' / ')}`);
      assert.deepStrictEqual(
        [boxes.insert.top, boxes.insert.bottom], [boxes.mode.top, boxes.mode.bottom],
        `插入条与分段控件应上下对齐，实际 ${JSON.stringify(boxes)}`,
      );
      // 除了最右边的「＋」，其余都该是 svg 图标而不是文字芯片
      assert.deepStrictEqual(icons.filter((i) => !i.svg && i.label !== '＋').map((i) => i.title), [],
        '除「＋更多」外不应再有文字芯片按钮');

      const crumb = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        await openNote('分类/子笔记');
        await wait(400);
        const box = document.getElementById('note-crumb');
        const parts = Array.from(box.querySelectorAll('.crumb-part'));
        const before = { hidden: box.hidden, parts: parts.map((p) => p.dataset.folder) };
        if (parts.length) { parts[0].click(); await wait(300); }
        const after = { selected: state.selectedFolder, kbSelected: !!document.querySelector('.tree-row.kb.selected') };
        // 根目录笔记不该有面包屑
        const root = state.notes.find((n) => !n.id.includes('/'));
        await openNote(root.id);
        await wait(300);
        const rootHidden = document.getElementById('note-crumb').hidden;
        return { before, after, rootHidden };
      })()`);
      assert.ok(!crumb.before.hidden, '分类下的笔记应显示面包屑');
      assert.deepStrictEqual(crumb.before.parts, ['分类'], `面包屑应逐级列出分类，实际 ${JSON.stringify(crumb.before.parts)}`);
      assert.strictEqual(crumb.after.selected, '分类', '点面包屑应把侧栏定位到该分类');
      assert.ok(crumb.after.kbSelected, '该分类行应处于选中态');
      assert.ok(crumb.rootHidden, '根目录下的笔记不显示面包屑');
    });

    await t.test('标签很多时只占两行，其余收进「＋N」并能展开/收起', async () => {
      const out = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const list = document.getElementById('tag-list');
        const panel = document.getElementById('tag-panel');
        const backup = { tags: state.tags, active: state.activeTag };
        state.tags = Array.from({ length: 40 }, (_, i) => ({ tag: 'T' + String(i + 1).padStart(2, '0'), count: 40 - i }));
        state.activeTag = '';
        state.tagsExpanded = false;
        renderTags();
        await wait(80);
        const more = list.querySelector('.tag-more');
        const closed = { h: list.offsetHeight, chips: list.children.length, more: more ? more.textContent.trim() : '', tagsLen: state.tags.length };
        more.click();
        await wait(80);
        const opened = {
          chips: list.children.length,
          of: getComputedStyle(list).overflowY,
          last: list.lastElementChild.textContent.trim(),
          limited: Math.round(list.getBoundingClientRect().height) <= Math.round(window.innerHeight * 0.4) + 2,
        };
        list.lastElementChild.click();
        await wait(80);
        const back = { h: list.offsetHeight, chips: list.children.length, expanded: panel.classList.contains('expanded') };
        state.activeTag = 'T40';
        renderTags();
        await wait(80);
        const pinned = { first: list.firstElementChild.textContent.trim(), active: list.firstElementChild.classList.contains('active') };
        // 收起态默认只露「本篇用到的标签」：把当前笔记设成带 T02/T05/T09
        const notesBackup = state.notes;
        state.notes = [{ id: 'tmp-test.md', tags: ['T02', 'T05', 'T09'] }];
        state.currentId = 'tmp-test.md';
        state.activeTag = '';
        state.tagsExpanded = false;
        renderTags();
        await wait(80);
        const mineShown = [...list.querySelectorAll('.tag-chip:not(.tag-more)')]
          .map((c) => c.querySelector('.tag-chip-label').textContent.replace('#', ''));
        const mineMore = (list.querySelector('.tag-more') || {}).textContent || '';
        // 展开态仍是全量（不受「本篇优先」影响）
        list.querySelector('.tag-more').click();
        await wait(80);
        const allOpen = list.children.length;
        list.lastElementChild.click();
        state.notes = notesBackup;
        state.currentId = null;
        await wait(60);
        state.tags = backup.tags;
        state.activeTag = backup.active;
        state.tagsExpanded = false;
        renderTags();
        await wait(80);
        return { closed, opened, back, pinned, mineShown, mineMore, allOpen };
      })()`);
      assert.ok(out.closed.h <= 56, `40 个标签也应收在两行内（≤56px），实际 ${out.closed.h}px`);
      assert.ok(out.closed.chips < 40, `超出的标签应折叠，实际渲染了 ${out.closed.chips} 个`);
      assert.strictEqual(out.closed.tagsLen, 40, '折叠只影响显示，state.tags 应仍是全量 40 条（搜 tag: 靠它补全）');
      assert.match(out.closed.more, /^\+\d+$/, `末尾应是「＋N」，实际「${out.closed.more}」`);
      assert.strictEqual(out.opened.chips, 41, `展开后应是 40 个标签 + 收起，实际 ${out.opened.chips}`);
      assert.strictEqual(out.opened.of, 'auto', '展开态应自己滚动');
      assert.strictEqual(out.opened.last, '收起', `展开态末尾应是「收起」，实际「${out.opened.last}」`);
      assert.ok(out.opened.limited, '展开态不应高过视口四成');
      assert.ok(out.back.h <= 56 && !out.back.expanded, '点「收起」应回到两行');
      assert.ok(out.pinned.active && out.pinned.first.includes('T40'), '在当前筛选的标签应排最前，不被折叠');
      assert.deepStrictEqual(out.mineShown.slice(0, 3), ['T02', 'T05', 'T09'],
        `收起态应先露本篇用到的标签，实际 ${out.mineShown.join(', ')}`);
      assert.ok(out.mineShown.length >= 3 && out.mineShown.length < 40, `收起态应只露一部分，实际 ${out.mineShown.length} 个`);
      assert.strictEqual(out.mineMore.trim(), `+${40 - out.mineShown.length}`,
        `其余标签应折进 ＋N，实际「${out.mineMore.trim()}」`);
      assert.strictEqual(out.allOpen, 41, '展开态仍应是全量 40 个 + 收起');
    });

    await t.test('右侧操作区收成「导出 + 排版 + ⋯」，撤销按钮已撤、清理 HTML 收进浮层', async () => {
      const out = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const more = document.getElementById('btn-tool-more');
        const menu = document.getElementById('tool-more-menu');
        const icons = Array.from(document.querySelectorAll('.toolbar-actions > .icon-btn, .tool-more-wrap > .icon-btn'))
          .map((b) => { const r = b.getBoundingClientRect(); return r.width + 'x' + r.height; });
        const ig = document.querySelector('.insert-group').getBoundingClientRect();
        const ms = document.querySelector('.mode-switch');
        const mr = ms.getBoundingClientRect();
        const sepX = mr.left + parseFloat(getComputedStyle(ms, '::before').left);
        const before = {
          undo: !!document.getElementById('btn-undo'),
          redo: !!document.getElementById('btn-redo'),
          seps: document.querySelectorAll('.toolbar-actions > .act-sep').length,
          icons: [...new Set(icons)],
          caret: !!document.querySelector('#btn-export .ico-caret'),
          menuHidden: menu.hidden,
          sepHeights: [...new Set([
            ...Array.from(document.querySelectorAll('.act-sep, .insert-sep')).map((e) => getComputedStyle(e).height),
            getComputedStyle(ms, '::before').height,
          ])],
          sepGapL: Math.round(sepX - ig.right),
          sepGapR: Math.round(mr.left - sepX),
        };
        more.click();
        await wait(120);
        const opened = {
          hidden: menu.hidden,
          expanded: more.getAttribute('aria-expanded'),
          items: Array.from(menu.querySelectorAll('button')).map((b) => b.id),
        };
        document.body.click();
        await wait(120);
        const closed = { hidden: menu.hidden, expanded: more.getAttribute('aria-expanded') };
        return { before, opened, closed };
      })()`);
      assert.ok(!out.before.undo && !out.before.redo, '撤销/重做按钮应从顶栏撤掉');
      assert.ok(out.before.seps >= 2, `右侧应有两道分段竖线，实际 ${out.before.seps}`);
      assert.deepStrictEqual(out.before.icons, ['26x26'], `右侧图标应统一 26×26，实际 ${out.before.icons.join(', ')}`);
      assert.ok(out.before.caret, '导出按钮应带下拉小箭头');
      assert.deepStrictEqual(out.before.sepHeights, ['14px'],
        `顶栏分隔线应统一 1px×14px，实际 ${out.before.sepHeights.join(', ')}`);
      assert.strictEqual(out.before.sepGapL, out.before.sepGapR,
        `插入条与分段控件之间的竖线应居中，实际左 ${out.before.sepGapL}px / 右 ${out.before.sepGapR}px`);
      assert.ok(out.before.menuHidden, '⋯ 浮层默认收起');
      assert.ok(!out.opened.hidden, '点 ⋯ 应展开浮层');
      assert.strictEqual(out.opened.expanded, 'true', 'aria-expanded 应同步 true');
      assert.deepStrictEqual(out.opened.items, ['btn-clean', 'btn-sketch', 'btn-delete'],
        `浮层里应是清理 HTML / 涂鸦板 / 删除，实际 ${out.opened.items.join(', ')}`);
      assert.ok(out.closed.hidden && out.closed.expanded === 'false', '点外面应收起浮层');
    });

    await t.test('文件名右下角的 .md 紧贴名字，输入时输入框跟着变宽', async () => {
      const out = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const name = document.getElementById('note-name');
        const ext = document.querySelector('.title-extension');
        await openNote('分类/子笔记');
        await wait(400);
        const gap = () => Math.round(ext.getBoundingClientRect().left - name.getBoundingClientRect().right);
        const w1 = Math.round(name.getBoundingClientRect().width);
        const gap1 = gap();
        name.focus();
        name.value = '子笔记改名加长一点点';
        name.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(200);
        const w2 = Math.round(name.getBoundingClientRect().width);
        const gap2 = gap();
        const wrapRight = Math.round(document.querySelector('.title-wrap').getBoundingClientRect().right);
        const extRight = Math.round(ext.getBoundingClientRect().right);
        const cut = name.scrollWidth > name.clientWidth + 1;
        return { w1, gap1, w2, gap2, cut, inside: extRight <= wrapRight };
      })()`);
      assert.ok(out.gap1 >= 0 && out.gap1 <= 12, `.md 应紧挨文件名（0~12px），实际 ${out.gap1}px`);
      assert.ok(out.gap2 >= 0 && out.gap2 <= 12, `变长后 .md 仍应贴着名字，实际 ${out.gap2}px`);
      assert.ok(out.w2 > out.w1 + 40, `输入框应随内容变宽，实际 ${out.w1} → ${out.w2}`);
      assert.ok(!out.cut, '名字没超上限时不应被截断');
      assert.ok(out.inside, '.md 不应被挤出标题区');
    });

    await t.test('紧凑列表把行高压到 36px 以内，日期字数收进悬停提示', async () => {
      const out = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const row = () => document.querySelector('.note-item.tree-note');
        const h = () => Math.round(row().getBoundingClientRect().height);
        if (document.body.classList.contains('compact-list')) { applyCompact(false); await wait(250); }
        const normal = h();
        applyCompact(true);
        await wait(300);
        const compact = h();
        const title = row().title;
        const metaDisp = getComputedStyle(row().querySelector('.note-item-meta')).display;
        const pressed = document.getElementById('btn-compact').getAttribute('aria-pressed');
        const stored = localStorage.getItem('nb_compact');
        applyCompact(false);
        await wait(300);
        const back = h();
        return { normal, compact, title, metaDisp, pressed, stored, back };
      })()`);
      assert.ok(out.normal >= 46, `普通模式行高应 ≥46px，实际 ${out.normal}`);
      assert.ok(out.compact <= 36 && out.compact >= 24, `紧凑模式行高应在 24~36px，实际 ${out.compact}`);
      assert.strictEqual(out.metaDisp, 'none', '紧凑模式下日期/字数那行应隐藏');
      assert.ok(/字$/.test(out.title.split('\n').pop().trim()), `隐藏的日期/字数要进 title，实际 ${JSON.stringify(out.title)}`);
      assert.strictEqual(out.pressed, 'true', 'aria-pressed 应同步');
      assert.strictEqual(out.stored, '1', '紧凑模式应写进 localStorage');
      assert.ok(Math.abs(out.back - out.normal) <= 2, `关掉后行高应恢复，实际 ${out.back} vs ${out.normal}`);
    });

    await t.test('编辑时顶栏出现「未保存」，自动保存后收起', async () => {
      const out = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const flag = document.getElementById('save-flag');
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id)) || state.notes[0];
        await openNote(target.id);
        await wait(300);
        const idle = flag.hidden;
        el.editor.focus();
        el.editor.setSelectionRange(0, 0);
        document.execCommand('insertText', false, 'x');
        await wait(150);
        const dirty = { hidden: flag.hidden, text: flag.textContent, status: document.getElementById('status-text').textContent };
        await wait(2200);
        return { idle, dirty, savedHidden: flag.hidden };
      })()`);
      assert.ok(out.idle, '刚打开时不应显示「未保存」');
      assert.ok(!out.dirty.hidden, '改一个字就该出现「未保存」');
      assert.strictEqual(out.dirty.text, '未保存');
      assert.ok(out.savedHidden, '自动保存完成后「未保存」应收起');
    });

    await t.test('选中文字后工具条不压住选区（单栏 / 分屏两种）', async () => {
      const runs = await evalJson(client, `(async () => {
        const out = [];
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        // 首屏可能还在加载上一轮记住的笔记，正文没就位时 indexOf 会是 -1，
        // 选区被 setSelectionRange(-1, …) 折叠掉，工具条自然不出现 —— 先等文本到位。
        for (let i = 0; i < 20 && el.editor.value.indexOf('前面这句话') < 0; i++) {
          const target = state.notes.find((n) => /冒烟笔记/.test(n.id));
          if (target && state.currentId !== target.id) await openNote(target.id);
          await wait(100);
        }
        for (const mode of ['edit', 'split']) {
          applyMode(mode);
          await wait(350);
          const ed = el.editor;
          ed.focus();
          const at = ed.value.indexOf('前面这句话');
          ed.setSelectionRange(at, at + 18);
          updateFmtBar();
          for (let i = 0; i < 20 && fmtBar.hidden; i++) { await wait(50); updateFmtBar(); }
          await wait(120);
          const ptS = caretPagePoint(at);
          const ptE = caretPagePoint(at + 18);
          const selTop = ptS.top - ptE.lineH;
          const selBottom = ptE.top;
          const bar = fmtBar.getBoundingClientRect();
          const cs = getComputedStyle(ed);
          const pane = ed.getBoundingClientRect();
          out.push({
            mode,
            hidden: fmtBar.hidden,
            pos: fmtBar.dataset.pos,
            barTop: Math.round(bar.top),
            barBottom: Math.round(bar.bottom),
            selTop: Math.round(selTop),
            selBottom: Math.round(selBottom),
            barLeft: Math.round(bar.left),
            textRight: Math.round(pane.right - parseFloat(cs.paddingRight)),
          });
        }
        applyMode('edit');
        await new Promise((res) => setTimeout(res, 300));
        hideFmtBar();
        return out;
      })()`);
      for (const r of runs) {
        assert.equal(r.hidden, false, `${r.mode}：选中文字后工具条应该出现`);
        const beside = r.barLeft >= r.textRight - 0.5;
        const above = r.barBottom <= r.selTop + 0.5;
        const below = r.barTop >= r.selBottom - 0.5;
        assert.ok(beside || above || below,
          `${r.mode}：工具条压住了选区 bar[${r.barTop},${r.barBottom}] sel[${r.selTop},${r.selBottom}] pos=${r.pos}`);
      }
      // 分屏窄面板没有侧边空白，必须靠「上方 / 下方」避让 —— 这条才是压字 bug 的真正护栏
      const split = runs.find((r) => r.mode === 'split');
      assert.ok(split.pos === 'above' || split.pos === 'below',
        `分屏下应退化为上下浮出，实际 ${split.pos}`);
    });

    await t.test('Tab 缩进之后 Ctrl+Z 能撤回', async () => {
      const r = await evalJson(client, `(async () => {
        const ed = el.editor;
        ed.focus();
        const at = ed.value.indexOf('const a = 1;');
        ed.setSelectionRange(at, at);
        const before = ed.value;
        ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        await new Promise((res) => setTimeout(res, 60));
        const indented = ed.value;
        const changed = indented !== before;
        const inserted = changed ? indented.length - before.length : 0;
        let undone = false;
        try {
          document.execCommand('undo');
          await new Promise((res) => setTimeout(res, 80));
          undone = ed.value === before;
        } catch (err) { undone = false; }
        return { changed, inserted, undone, after: ed.value.length, before: before.length };
      })()`);
      assert.equal(r.changed, true, 'Tab 应该插入缩进');
      assert.ok(r.inserted >= 2, `应插入至少 2 个空格，实际 ${r.inserted}`);
      assert.equal(r.undone, true, '缩进必须能一步撤回');
    });

    await t.test('html 块点「运行」才执行脚本，点「停止」还原沙箱', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        applyMode('split');
        await wait(450);
        const block = [...el.preview.querySelectorAll('.html-block')].find((b) => b.querySelector('.html-run'));
        if (!block) return { error: '预览里没有找到带运行按钮的 html 块' };
        const btn = block.querySelector('.html-run');
        const jf = () => block.querySelector('.html-frame');
        const before = jf().getAttribute('sandbox');
        btn.click();
        await wait(450);
        const running = {
          sandbox: jf().getAttribute('sandbox'),
          label: btn.textContent.trim(),
          on: btn.classList.contains('on'),
        };
        btn.click();
        await wait(450);
        const stopped = { sandbox: jf().getAttribute('sandbox'), label: btn.textContent.trim() };
        applyMode('edit');
        await wait(250);
        return { before, running, stopped };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.equal(r.before, 'allow-same-origin', '未运行时脚本必须被沙箱挡住');
      assert.equal(r.running.sandbox, 'allow-scripts', '点运行后应放开 allow-scripts');
      assert.ok(!String(r.running.sandbox).includes('allow-same-origin'),
        `运行态不能带 allow-same-origin（要保持不透明源），实际 ${r.running.sandbox}`);
      assert.equal(r.running.label, '停止', '运行中按钮文案应变「停止」');
      assert.equal(r.running.on, true, '运行中按钮应有高亮 class');
      assert.equal(r.stopped.sandbox, 'allow-same-origin', '点停止后沙箱要还原');
      assert.equal(r.stopped.label, '运行', '停止后按钮文案应变回「运行」');
    });

    await t.test('表格「＋ 行」追加一行，源码与预览同步', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const NL = String.fromCharCode(10);
        const countTableLines = () => el.editor.value.split(NL).filter((l) => l.trim().startsWith('|')).length;
        applyMode('preview');
        await wait(400);
        const wrap = el.preview.querySelector('.table-wrap');
        if (!wrap) return { error: '预览里没有管道表' };
        const rowsBefore = wrap.querySelector('table').rows.length;
        const linesBefore = countTableLines();
        const btn = wrap.querySelector('[data-tbl="add-row"]');
        if (!btn) return { error: '表格上没有 ＋ 行 按钮' };
        btn.click();
        await wait(450);
        const wrap2 = el.preview.querySelector('.table-wrap');
        const rowsAfter = wrap2 ? wrap2.querySelector('table').rows.length : -1;
        const linesAfter = countTableLines();
        applyMode('edit');
        await wait(250);
        return { rowsBefore, rowsAfter, linesBefore, linesAfter };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.equal(r.rowsAfter, r.rowsBefore + 1, '预览里应多一行');
      assert.equal(r.linesAfter, r.linesBefore + 1, '源码里应多一行竖线');
    });

    await t.test('拖列缝会写回 nb:cols，且百分比合计 100', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        applyMode('preview');
        await wait(400);
        const wrap = el.preview.querySelector('.table-wrap');
        if (!wrap) return { error: '预览里没有管道表' };
        const table = wrap.querySelector('table');
        const row = (table.tHead && table.tHead.rows[0]) || table.rows[0];
        const cell = row.cells[1];
        if (!cell) return { error: '表格列数不足' };
        const rect = cell.getBoundingClientRect();
        const x = rect.left;
        const y = rect.top + Math.min(10, Math.max(4, rect.height / 2));
        const ev = (type, cx) => new PointerEvent(type, {
          bubbles: true, cancelable: true, clientX: cx, clientY: y,
          pointerId: 1, pointerType: 'mouse', isPrimary: true,
          button: 0, buttons: type === 'pointerup' ? 0 : 1,
        });
        wrap.dispatchEvent(ev('pointerdown', x));
        await wait(40);
        window.dispatchEvent(ev('pointermove', x + 70));
        await wait(40);
        window.dispatchEvent(ev('pointerup', x + 70));
        await wait(450);
        const NL = String.fromCharCode(10);
        const line = el.editor.value.split(NL).find((l) => /<!--\\s*nb:cols/.test(l)) || '';
        const pcts = (line.match(/([\\d.]+)%/g) || []).map((t) => parseFloat(t));
        const sum = pcts.reduce((a, b) => a + b, 0);
        applyMode('edit');
        await wait(250);
        return { line, count: pcts.length, sum: Math.round(sum * 10) / 10 };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.ok(r.line, '拖动后应出现 <!-- nb:cols … --> 指令行');
      assert.ok(r.count >= 2, `指令行应有至少两列百分比，实际 ${r.count}`);
      assert.ok(Math.abs(r.sum - 100) <= 0.5, `百分比合计应为 100，实际 ${r.sum}`);
    });

    await t.test('在文末输入时，上方的图片节点不该被重建（否则右侧一直闪）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        applyMode('split');
        await wait(900);
        const imgs = Array.from(el.preview.querySelectorAll('img'));
        if (!imgs.length) return { error: '预览里没有图片' };
        imgs.forEach((im, i) => { im.__nbId = i; });
        let added = 0;
        let removed = 0;
        const mo = new MutationObserver((recs) => {
          for (const rec of recs) {
            rec.addedNodes.forEach((n) => {
              if (n.nodeType === 1 && (n.tagName === 'IMG' || (n.querySelector && n.querySelector('img')))) added += 1;
            });
            rec.removedNodes.forEach((n) => {
              if (n.nodeType === 1 && (n.tagName === 'IMG' || (n.querySelector && n.querySelector('img')))) removed += 1;
            });
          }
        });
        mo.observe(el.preview, { childList: true, subtree: true });
        for (let k = 0; k < 3; k += 1) {
          const pos = el.editor.value.length;
          applyText(el.editor.value + 'x', pos + 1, { force: true });
          markEdited();
          await wait(260);
        }
        mo.disconnect();
        const alive = imgs.filter((im) => el.preview.contains(im)).length;
        // 收尾：把测试塞进去的 x 删掉，避免影响后面的用例
        for (let k = 0; k < 3; k += 1) {
          const v = el.editor.value;
          applyText(v.replace(/x+$/, ''), v.replace(/x+$/, '').length, { force: true });
          markEdited();
          await wait(120);
        }
        await wait(300);
        // 再确认一遍「当前 DOM 和新渲染的 HTML 逐块签名一致」，这样下一轮输入才可能走增量
        const tpl = document.createElement('template');
        tpl.innerHTML = mdToHtml(el.editor.value);
        const cur = Array.from(el.preview.children);
        const next = Array.from(tpl.content.children);
        let firstDiff = -1;
        for (let i = 0; i < Math.max(cur.length, next.length); i += 1) {
          if (!cur[i] || !next[i] || nodeSig(cur[i]) !== nodeSig(next[i])) { firstDiff = i; break; }
        }
        return { total: imgs.length, alive, added, removed, firstDiff };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.strictEqual(r.added, 0, `输入时不该新增图片节点，实际 ${r.added}`);
      assert.strictEqual(r.removed, 0, `输入时不该移除图片节点，实际 ${r.removed}`);
      assert.strictEqual(r.alive, r.total, '图片节点应原地保留，不能因输入重建');
      assert.strictEqual(r.firstDiff, -1, '当前 DOM 与重新渲染的结果应逐块签名一致，否则下一轮又会整段重建');
    });

    await t.test('斜杠菜单 ↑ 到末项时高亮跟着滚进可视区', async () => {
      const r = await evalJson(client, `(async () => {
        const ed = el.editor;
        ed.focus();
        const at = ed.value.indexOf('## 代码');
        ed.setSelectionRange(at + 5, at + 5);
        // 用真实输入路径触发：先换行再打一个 /
        ed.setSelectionRange(at, at);
        ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((res) => setTimeout(res, 60));
        const pos = ed.selectionStart;
        ed.setRangeText('/', pos, pos, 'end');
        ed.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((res) => setTimeout(res, 120));
        const opened = !slashPop.hidden;
        const total = slashItems.length;
        ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        await new Promise((res) => setTimeout(res, 60));
        const activeIdx = slashActive;
        const row = slashPop.querySelectorAll('.ac-row')[activeIdx];
        const inView = row ? (row.offsetTop >= slashPop.scrollTop - 1
          && row.offsetTop + row.offsetHeight <= slashPop.scrollTop + slashPop.clientHeight + 1) : false;
        const isActive = row ? row.classList.contains('active') : false;
        closeSlash();
        return { opened, total, activeIdx, inView, isActive };
      })()`);
      assert.equal(r.opened, true, '输入 / 应该弹出菜单');
      assert.ok(r.total > 5, `菜单项应有若干条，实际 ${r.total}`);
      assert.equal(r.activeIdx, r.total - 1, `↑ 应从第一项绕到末项，实际 ${r.activeIdx}`);
      assert.equal(r.isActive, true, '高亮 class 应落在末项上');
      assert.equal(r.inView, true, '高亮项应被滚进菜单可视区');
    });

    await t.test('上标 / 下标：工具条包裹 + 预览渲染（化学式）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id));
        if (target && state.currentId !== target.id) await openNote(target.id);
        const ed = el.editor;
        const backup = ed.value;
        ed.focus();
        ed.value = '水和氧气：H2O 与 O2';
        markEdited();
        await wait(60);

        // 选中 H2O 里的 2 → 走插入菜单那条路（runInsert），和工具栏按钮同一个入口
        let i = ed.value.indexOf('H2O') + 1;
        ed.setSelectionRange(i, i + 1);
        runInsert('sub');
        await wait(40);
        const afterSub = ed.value;

        // 选中 O2 里的 2 → 走选区浮条那条路（runFmt）
        i = ed.value.indexOf('O2') + 1;
        ed.setSelectionRange(i, i + 1);
        runFmt('sup');
        await wait(40);
        const afterSup = ed.value;

        const html = inlineMd(afterSup, 1);
        const barActs = [...fmtBar.querySelectorAll('button[data-act]')].map((b) => b.dataset.act);
        const menuItems = [...document.querySelectorAll('#insert-menu [data-insert]')].map((b) => b.dataset.insert);

        ed.value = backup;
        markEdited();
        return {
          afterSub, afterSup,
          hasSubTag: /<sub>2<\\/sub>/.test(html),
          hasSupTag: /<sup>2<\\/sup>/.test(html),
          barActs,
          menuItems,
          plain: /<sub>|<sup>/.test(inlineMd('普通 2 号文字：2-3', 1)),
        };
      })()`);
      assert.ok(r.afterSub.includes('H~2~O'), `下标应包成 ~2~，实际：${r.afterSub}`);
      assert.ok(r.afterSup.includes('O^2^'), `上标应包成 ^2^，实际：${r.afterSup}`);
      assert.equal(r.hasSubTag, true, '预览应把 ~2~ 渲成 <sub>');
      assert.equal(r.hasSupTag, true, '预览应把 ^2^ 渲成 <sup>');
      assert.ok(r.barActs.includes('sup') && r.barActs.includes('sub'), '选区浮条应有上标 / 下标按钮');
      assert.ok(r.menuItems.includes('sup') && r.menuItems.includes('sub'), '插入菜单应有上标 / 下标');
      assert.equal(r.plain, false, '普通数字不能被误渲成上下标');
    });

    await t.test('字号：正文档位改 CSS 变量 + 界面档位挂 data-ui（可持久化）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const root = document.documentElement;
        const bodyBefore = getComputedStyle(root).getPropertyValue('--body-font-size').trim();
        const edBefore = parseFloat(getComputedStyle(el.editor).fontSize);
        const prevBody = localStorage.getItem('notebook.bodyFont');
        const prevUi = localStorage.getItem('notebook.uiScale');

        nbFont.setBody(20);
        await wait(80);
        const bodyAfter = getComputedStyle(root).getPropertyValue('--body-font-size').trim();
        const edAfter = parseFloat(getComputedStyle(el.editor).fontSize);
        const pvAfter = parseFloat(getComputedStyle(document.querySelector('.markdown-body')).fontSize);
        const h1After = parseFloat(getComputedStyle(document.querySelector('.markdown-body h1') || document.body).fontSize);

        nbFont.setUi('lg');
        await wait(60);
        const uiAttr = root.getAttribute('data-ui');
        const titleAfter = parseFloat(getComputedStyle(document.querySelector('.note-item-title') || document.body).fontSize);
        const storedUi = localStorage.getItem('notebook.uiScale');

        // 调大后再调小要能回得去，不能只升不降
        nbFont.bigger();
        const atMax = nbFont.body();
        nbFont.smaller();
        const back = nbFont.body();

        // 还原现场
        if (prevBody === null) localStorage.removeItem('notebook.bodyFont');
        else localStorage.setItem('notebook.bodyFont', prevBody);
        if (prevUi === null) localStorage.removeItem('notebook.uiScale');
        else localStorage.setItem('notebook.uiScale', prevUi);
        root.removeAttribute('data-ui');
        root.style.setProperty('--body-font-size', bodyBefore);
        await wait(40);

        return { bodyBefore, edBefore, bodyAfter, edAfter, pvAfter, h1After, uiAttr, titleAfter, storedUi, atMax, back };
      })()`);
      assert.equal(r.bodyAfter, '20px', '改正文档位应写到 --body-font-size');
      assert.ok(r.edAfter > r.edBefore, `编辑器字号应跟着变大（${r.edBefore} → ${r.edAfter}）`);
      assert.ok(r.pvAfter >= 19.5, `预览正文也应跟着变大，实际 ${r.pvAfter}`);
      assert.equal(r.uiAttr, 'lg', '界面档位应挂到 html[data-ui]');
      assert.ok(r.titleAfter > 13.5, `侧栏标题字号应跟着放大，实际 ${r.titleAfter}`);
      assert.equal(r.storedUi, 'lg', '界面档位应持久化');
      assert.equal(r.atMax, 20, '已到最大档时再调大不应越界');
      assert.equal(r.back, 18, '调小应回到上一档');
    });

    await t.test('收藏：未收藏的行不露星，收藏的行带左细线类', async () => {
      const r = await evalJson(client, `(() => {
        const rows = [...document.querySelectorAll('.note-item')];
        const plain = rows.find((row) => {
          const s = row.querySelector('.star-btn');
          return s && !s.classList.contains('on') && !row.classList.contains('active');
        });
        if (!plain) return { skip: true, hasRows: rows.length };
        const star = plain.querySelector('.star-btn');
        const cs = getComputedStyle(star);
        const before = { opacity: cs.opacity, pointer: cs.pointerEvents, cls: plain.classList.contains('is-starred') };
        // 程序化点击（pointer-events:none 挡不住 .click()），模拟收藏一次再取消
        star.click();
        const after = { cls: plain.classList.contains('is-starred'), on: star.classList.contains('on'), text: star.textContent };
        star.click();
        const undone = { cls: plain.classList.contains('is-starred'), on: star.classList.contains('on'), text: star.textContent };
        const starredRows = rows.filter((row) => row.querySelector('.star-btn.on'));
        return {
          hasRows: rows.length,
          before, after, undone,
          starredAllTagged: starredRows.every((row) => row.classList.contains('is-starred')),
        };
      })()`);
      assert.ok(r.hasRows > 0, '测试库应至少有笔记行');
      if (r.skip) return;
      assert.equal(r.before.opacity, '0', '未收藏的行默认不显示星（悬停才淡入）');
      assert.equal(r.before.pointer, 'none', '隐藏的星不吃点击，避免误收藏');
      assert.equal(r.after.cls, true, '收藏后行要带 is-starred（左侧细线靠它）');
      assert.equal(r.after.on, true, '收藏后星应变成实心');
      assert.equal(r.undone.cls, false, '取消收藏后要去掉 is-starred');
      assert.equal(r.undone.on, false, '取消收藏后星应变回空心');
      assert.equal(r.starredAllTagged, true, '所有已收藏的行都必须带 is-starred');
    });

    await t.test('未捕获异常会被记进 __nbErrors 并弹提示', async () => {
      const r = await evalJson(client, `(async () => {
        const before = window.__nbErrors.length;
        setTimeout(() => { throw new Error('冒烟测试故意抛的错'); }, 0);
        await new Promise((res) => setTimeout(res, 260));
        const tail = window.__nbErrors[window.__nbErrors.length - 1] || {};
        return {
          hasHook: typeof window.onerror === 'function' || window.__nbErrors instanceof Array,
          grew: window.__nbErrors.length > before,
          kind: tail.kind || '',
          message: tail.message || '',
          toastShown: el.toast.classList.contains('show') && el.toast.classList.contains('error'),
        };
      })()`);
      assert.equal(r.hasHook, true, '应该挂了全局错误兜底');
      assert.equal(r.grew, true, '__nbErrors 应记录到新错误');
      assert.ok(/故意抛的错/.test(r.message), `记录的消息不对：${r.message}`);
      assert.equal(r.toastShown, true, '应该弹出错误 toast');
    });

    await t.test('未处理的 Promise 拒绝也会被记录', async () => {
      const r = await evalJson(client, `(async () => {
        const before = window.__nbErrors.length;
        Promise.reject(new Error('冒烟测试 rejection'));
        await new Promise((res) => setTimeout(res, 260));
        const tail = window.__nbErrors[window.__nbErrors.length - 1] || {};
        return { grew: window.__nbErrors.length > before, kind: tail.kind || '', message: tail.message || '' };
      })()`);
      assert.equal(r.grew, true, 'unhandledrejection 应被记录');
      assert.equal(r.kind, 'reject');
      assert.ok(/rejection/.test(r.message), `记录的消息不对：${r.message}`);
    });
  } finally {
    if (client) client.close();
    // Windows 上 kill 父进程不会带走子进程（renderer / gpu），要整棵树一起杀
    if (process.platform === 'win32') {
      for (const proc of [chrome, server]) {
        killTree(proc);
      }
    } else {
      try { chrome.kill(); } catch { /* 已退出 */ }
      try { server.kill(); } catch { /* 已退出 */ }
    }
    await sleep(600);
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* 文件还被占用，放过 */ }
    if (server.exitCode && server.exitCode !== 0 && !serverLog.includes('已启动')) {
      console.error('[ui.test] 服务端输出：\n' + serverLog.slice(-1500));
    }
  }
});