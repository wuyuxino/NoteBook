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
        const btns = Array.from(document.querySelectorAll('#fmt-row [data-insert]'));
        const inline = ['bold', 'italic', 'code', 'sup', 'sub', 'link', 'strike', 'ol', 'symbols'];
        const glyph = ['footnote', 'math', 'mathblock', 'emoji'];
        return btns.map((b) => {
          const r = b.getBoundingClientRect();
          return {
            kind: b.dataset.insert,
            w: Math.round(r.width),
            h: Math.round(r.height),
            svg: !!b.querySelector('svg'),
            text: b.textContent.trim(),
            soft: inline.includes(b.dataset.insert) || glyph.includes(b.dataset.insert),
            hasBorder: getComputedStyle(b).borderTopWidth !== '0px',
            hasBg: getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)',
          };
        });
      })()`);
      // 「＋」弹出菜单取消后，全部内容块按钮都平铺在这一行（行内 6 + 内容块 23）
      assert.ok(icons.length >= 25, `第二行至少 25 个按钮，实际 ${icons.length}`);
      assert.deepStrictEqual(
        [...new Set(icons.map((i) => `${i.w}x${i.h}`))], ['26x26'],
        `所有按钮应同为 26×26，实际 ${icons.map((i) => `${i.w}x${i.h}`).join(', ')}`,
      );
      // 无框清爽样式：除了行内字母/符号按钮，其余必须带 svg 图标，且全部没有边框、没有底色
      assert.deepStrictEqual(icons.filter((i) => !i.soft && !i.svg).map((i) => i.kind), [],
        '内容块按钮都应是 svg 图标');
      assert.deepStrictEqual(icons.filter((i) => i.hasBorder || i.hasBg).map((i) => i.kind), [],
        '所有按钮都应无边框无底色（hover 才有底色）');
      const boxes = await evalJson(client, `(() => {
        const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect();
          return { h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom),
                   cy: Math.round(r.top + r.height / 2), left: Math.round(r.left) }; };
        return { bar: box('#fmt-row'), header: box('.toolbar'),
                 fmt: box('#fmt-row [data-insert="bold"]'), block: box('#fmt-row [data-insert="table"]'),
                 mode: box('.mode-switch'), export: box('#btn-export'),
                 divider: getComputedStyle(document.querySelector('.workspace > .toolbar')).borderBottomWidth,
                 rowBorder: getComputedStyle(document.querySelector('#fmt-row')).borderBottomWidth };
      })()`);
      assert.ok(boxes.bar.h > 0, '第二行格式条应存在');
      assert.ok(Math.abs(boxes.bar.top - boxes.header.bottom) <= 1,
        `格式条应紧贴标题行下方，实际 ${boxes.header.bottom} → ${boxes.bar.top}`);
      assert.strictEqual(boxes.divider, '1px', '标题行与格式条之间应有那道分割线');
      assert.strictEqual(boxes.rowBorder, '1px', '格式条下方也应有收边线');
      assert.ok(Math.abs(boxes.block.cy - boxes.fmt.cy) <= 1,
        `行内格式与内容块按钮应同一条水平线（中心差 ≤1px），实际 ${boxes.fmt.cy} / ${boxes.block.cy}`);
      assert.ok(Math.abs(boxes.bar.left - boxes.header.left) <= 1,
        `格式条应与标题行同一起点，实际 ${boxes.header.left} / ${boxes.bar.left}`);
      assert.ok(boxes.fmt.left > boxes.bar.left + 10 && boxes.fmt.left < boxes.bar.left + 30,
        `第一个格式按钮应贴左（内边距 10~30px），实际 ${boxes.fmt.left - boxes.bar.left}px`);
      assert.strictEqual(boxes.mode.h, boxes.export.h,
        `分段控件与导出仍应同高，实际 ${boxes.mode.h} / ${boxes.export.h}`);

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

    await t.test('右侧操作区只剩「导出 + 收藏 + 删除」，排版/清理 HTML 进了格式条、涂鸦板进了侧栏头部', async () => {
      const out = await evalJson(client, `(() => {
        const icons = Array.from(document.querySelectorAll('.toolbar-actions > .icon-btn'))
          .map((b) => { const r = b.getBoundingClientRect(); return r.width + 'x' + r.height; });
        const seps = [...document.querySelectorAll('.toolbar-actions > .act-sep')].map((e) => e.getBoundingClientRect());
        const ex = document.getElementById('btn-export').getBoundingClientRect();
        const star = document.getElementById('btn-star-note');
        const starR = star.getBoundingClientRect();
        const del = document.getElementById('btn-delete').getBoundingClientRect();
        const sepMid = seps[1] || seps[0];
        const sepX = Math.round(sepMid.left);
        const ms = document.querySelector('.mode-switch');
        const tidy = document.getElementById('btn-tidy');
        const clean = document.getElementById('btn-clean');
        const headBtns = [...document.querySelectorAll('.sidebar-head .head-actions button')].map((b) => b.id);
        return {
          undo: !!document.getElementById('btn-undo'),
          redo: !!document.getElementById('btn-redo'),
          seps: seps.length,
          icons: [...new Set(icons)],
          caret: !!document.querySelector('#btn-export svg'),
          moreGone: !document.getElementById('btn-tool-more') && !document.getElementById('tool-more-menu'),
          sepHeights: [...new Set([
            ...Array.from(document.querySelectorAll('.act-sep, .insert-sep')).map((e) => getComputedStyle(e).height),
            getComputedStyle(ms, '::before').height,
          ])],
          sepGapL: Math.round(sepX - ex.right),
          sepGapR: Math.round(starR.left - sepX),
          order: [ex.left, starR.left, del.left].every((v, i, a) => i === 0 || a[i - 1] <= v),
          tidyInRow: !!tidy && !!tidy.closest('#fmt-row'),
          cleanInRow: !!clean && !!clean.closest('#fmt-row'),
          tidyIsFlat: !!tidy && getComputedStyle(tidy).borderTopWidth === '0px'
            && getComputedStyle(tidy).backgroundColor === 'rgba(0, 0, 0, 0)',
          headBtns,
          sketchAfterCommand: headBtns.indexOf('btn-sketch') === headBtns.indexOf('btn-command') + 1,
          starIsSvg: !!star.querySelector('svg'),
          starModeIcons: [...document.querySelectorAll('#mode-switch button svg')].length,
          exportIsSvg: !!document.querySelector('#btn-export > svg'),
          starBg: getComputedStyle(star).backgroundColor,
        };
      })()`);
      assert.ok(!out.undo && !out.redo, '撤销/重做按钮应从顶栏撤掉');
      assert.strictEqual(out.seps, 2, `右侧应有两道分段竖线，实际 ${out.seps}`);
      assert.deepStrictEqual(out.icons, ['28x28'], `右侧图标应统一 28×28，实际 ${out.icons.join(', ')}`);
      assert.ok(out.caret, '导出按钮应带下拉小箭头');
      assert.ok(out.moreGone, '⋯ 更多操作浮层应整体取消');
      assert.deepStrictEqual(out.sepHeights, ['14px'],
        `顶栏分隔线应统一 1px×14px，实际 ${out.sepHeights.join(', ')}`);
      assert.ok(Math.abs(out.sepGapL - out.sepGapR) <= 1,
        `导出与收藏之间的竖线应居中（左右差 ≤1px），实际左 ${out.sepGapL}px / 右 ${out.sepGapR}px`);
      assert.ok(out.order, '右上角顺序应是 导出 → 收藏 → 删除');
      assert.ok(out.starIsSvg, '收藏按钮应是描边星标图标（不是文字 ☆）');
      assert.strictEqual(out.starModeIcons, 3, '三种视图应是 3 个图标按钮');
      assert.ok(out.exportIsSvg, '导出按钮应是图标（带小三角）');
      assert.strictEqual(out.starBg, 'rgba(0, 0, 0, 0)', '收藏按钮默认无底色');
      assert.ok(out.tidyInRow && out.cleanInRow, '优化排版 / 清理 HTML 标签应挪进第二行格式条');
      assert.ok(out.tidyIsFlat, '挪进格式条的按钮应是无框样式');
      assert.ok(out.sketchAfterCommand, `涂鸦板按钮应紧跟命令面板，实际顺序 ${out.headBtns.join(' → ')}`);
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
        const menuItems = [...document.querySelectorAll('#fmt-row [data-insert]')].map((b) => b.dataset.insert);
        const rowKinds = [...document.querySelectorAll('#fmt-row [data-insert]')].map((b) => b.dataset.insert);

        // 第二行常驻格式条：点「加粗」应该就地包住选中文字（不用先展开 ＋ 菜单）
        ed.value = '加粗测试文字';
        markEdited();
        ed.focus();
        ed.setSelectionRange(0, 4);
        const boldBtn = document.querySelector('#fmt-row [data-insert="bold"]');
        boldBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        boldBtn.click();
        await wait(40);
        const afterBoldRow = ed.value;

        ed.value = backup;
        markEdited();
        return {
          afterSub, afterSup,
          hasSubTag: /<sub>2<\\/sub>/.test(html),
          hasSupTag: /<sup>2<\\/sup>/.test(html),
          barActs,
          menuItems,
          rowKinds,
          afterBoldRow,
          plain: /<sub>|<sup>/.test(inlineMd('普通 2 号文字：2-3', 1)),
        };
      })()`);
      assert.ok(r.afterSub.includes('H~2~O'), `下标应包成 ~2~，实际：${r.afterSub}`);
      assert.ok(r.afterSup.includes('O^2^'), `上标应包成 ^2^，实际：${r.afterSup}`);
      assert.equal(r.hasSubTag, true, '预览应把 ~2~ 渲成 <sub>');
      assert.equal(r.hasSupTag, true, '预览应把 ^2^ 渲成 <sup>');
      assert.ok(r.barActs.includes('sup') && r.barActs.includes('sub'), '选区浮条应有上标 / 下标按钮');
      assert.ok(r.menuItems.includes('sup') && r.menuItems.includes('sub'), '格式条应有上标 / 下标');
      assert.deepStrictEqual(r.rowKinds.slice(0, 6), ['bold', 'italic', 'code', 'sup', 'sub', 'link'],
        `格式条最左应是 加粗/斜体/行内代码/上标/下标/链接，实际 ${r.rowKinds.slice(0, 6).join(',')}`);
      assert.ok(['table', 'todo', 'image', 'toc', 'math', 'emoji'].every((k) => r.rowKinds.includes(k)),
        '目录 / 表格 / 公式 / 表情等内容块也应平铺在这一行');
      assert.strictEqual(r.afterBoldRow, '**加粗测试**文字', `点格式条「加粗」应只包住选中的 4 个字，实际：${r.afterBoldRow}`);
      assert.equal(r.plain, false, '普通数字不能被误渲成上下标');
    });

    await t.test('新增编辑工具：删除线 / 高亮 / 列表三件套 / 插入日期', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id));
        if (target && state.currentId !== target.id) await openNote(target.id);
        const ed = el.editor;
        const backup = ed.value;
        const put = (v, a, b) => { ed.focus(); ed.value = v; markEdited(); ed.setSelectionRange(a, b); };

        put('hello world', 0, 5);
        runInsert('strike');
        await wait(30);
        const strike = ed.value;

        put('hello world', 0, 5);
        runInsert('mark');
        await wait(30);
        const mark = ed.value;

        put('a\\nb\\nc', 0, 5);
        runInsert('ul');
        await wait(30);
        const ul = ed.value;
        runInsert('ul');
        await wait(30);
        const ulOff = ed.value;
        runInsert('ol');
        await wait(30);
        const ol = ed.value;
        runInsert('checklist');
        await wait(30);
        const task = ed.value;

        // 已有缩进的子项：加前缀时缩进要保住
        put('  child', 0, 7);
        runInsert('ul');
        await wait(30);
        const nested = ed.value;

        put('x', 1, 1);
        runInsert('date');
        await wait(30);
        const dateOnly = ed.value;
        put('x', 1, 1);
        runInsert('date', { shiftKey: true });
        await wait(30);
        const dateTime = ed.value;

        const html = inlineMd('==高亮== 和 ~~删除~~', 1);
        ed.value = backup;
        markEdited();
        return { strike, mark, ul, ulOff, ol, task, nested, dateOnly, dateTime,
                 hasMark: /<mark>/.test(html), hasDel: /<del>/.test(html),
                 kinds: [...document.querySelectorAll('#fmt-row [data-insert]')].map((b) => b.dataset.insert) };
      })()`);
      assert.strictEqual(r.strike, '~~hello~~ world', `删除线应包成 ~~…~~，实际：${r.strike}`);
      assert.strictEqual(r.mark, '==hello== world', `高亮应包成 ==…==，实际：${r.mark}`);
      assert.strictEqual(r.ul, '- a\n- b\n- c', `无序列表应逐行加 -，实际：${r.ul}`);
      assert.strictEqual(r.ulOff, 'a\nb\nc', `再点一次应取消列表，实际：${r.ulOff}`);
      assert.strictEqual(r.ol, '1. a\n2. b\n3. c', `有序列表应按行序编号，实际：${r.ol}`);
      assert.strictEqual(r.task, '- [ ] a\n- [ ] b\n- [ ] c', `任务列表应逐行加 - [ ]，实际：${r.task}`);
      assert.strictEqual(r.nested, '  - child', `已有缩进应保留，实际：${r.nested}`);
      assert.match(r.dateOnly, /^x\d{4}-\d{2}-\d{2}$/, `日期应插成 YYYY-MM-DD，实际：${r.dateOnly}`);
      assert.match(r.dateTime, /^x\d{2}:\d{2}$/, `Shift 应插成时间 HH:MM（和 Ctrl+Shift+; 一致），实际：${r.dateTime}`);
      assert.equal(r.hasMark, true, '预览应把 ==…== 渲成 <mark>');
      assert.equal(r.hasDel, true, '预览应把 ~~…~~ 渲成 <del>');
      assert.deepStrictEqual(
        ['strike', 'mark', 'ul', 'ol', 'checklist', 'date'].filter((k) => !r.kinds.includes(k)), [],
        `格式条应包含 6 个新按钮，实际 ${r.kinds.join(',')}`,
      );
    });

    await t.test('特殊符号面板：分组、点一下插到光标、Esc 关闭', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id));
        if (target && state.currentId !== target.id) await openNote(target.id);
        const ed = el.editor;
        const backup = ed.value;
        ed.focus();
        ed.value = 'AB';
        markEdited();
        ed.setSelectionRange(1, 1);

        const btn = document.querySelector('#fmt-row [data-insert="symbols"]');
        btn.click();
        await wait(120);
        const menu = document.getElementById('sym-menu');
        const opened = !menu.hidden;
        const groups = [...menu.querySelectorAll('.sym-group')].map((g) => g.textContent);
        const cells = menu.querySelectorAll('.sym-cell').length;
        const rect = menu.getBoundingClientRect();
        const onScreen = rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1;

        // 点箭头 → 插到光标处，面板不关
        const arrow = [...menu.querySelectorAll('.sym-cell')].find((c) => c.dataset.sym === '→');
        arrow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        arrow.click();
        await wait(60);
        const afterArrow = ed.value;
        const stillOpen = !menu.hidden;

        // Esc 关闭
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await wait(60);
        const closedByEsc = menu.hidden;

        ed.value = backup;
        markEdited();
        return { opened, groups, cells, onScreen, afterArrow, stillOpen, closedByEsc };
      })()`);
      assert.equal(r.opened, true, '点 Ω 按钮应弹出符号面板');
      assert.ok(r.groups.includes('箭头') && r.groups.includes('希腊字母'), `面板应分组显示，实际 ${r.groups.join(',')}`);
      assert.ok(r.cells >= 80, `符号数量应够用，实际 ${r.cells}`);
      assert.equal(r.onScreen, true, '面板应完整落在窗口内');
      assert.strictEqual(r.afterArrow, 'A→B', `符号应插到光标处，实际：${r.afterArrow}`);
      assert.equal(r.stillOpen, true, '点一个符号后面板应保持打开，方便连着点');
      assert.equal(r.closedByEsc, true, 'Esc 应关闭面板');
    });

    await t.test('导出 PDF（打印媒体）时藏掉界面外壳，只留正文', async () => {
      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      try {
        const r = await evalJson(client, `(() => {
          const d = (sel) => { const n = document.querySelector(sel); return n ? getComputedStyle(n).display : 'missing'; };
          let printSelectors = '';
          for (const sheet of document.styleSheets) {
            try {
              for (const rule of sheet.cssRules) {
                if (rule.type === CSSRule.MEDIA_RULE && /print/.test(rule.conditionText || '')) {
                  printSelectors += rule.cssText;
                }
              }
            } catch (e) { /* 跨域样式表读不到就算了 */ }
          }
          return {
            fmtRow: d('#fmt-row'),
            toolbar: d('.toolbar'),
            sidebar: d('.sidebar'),
            symMenu: d('#sym-menu'),
            preview: d('#preview'),
            hasCodeHeadRule: printSelectors.includes('.code-head'),
          };
        })()`);
        assert.equal(r.fmtRow, 'none', '打印时格式条不应出现（就是它印在了 PDF 第一页顶上）');
        assert.equal(r.toolbar, 'none', '打印时标题行不应出现');
        assert.equal(r.sidebar, 'none', '打印时侧栏不应出现');
        assert.equal(r.symMenu, 'none', '打印时符号面板不应出现');
        assert.notEqual(r.preview, 'none', '打印时正文必须可见');
        assert.equal(r.hasCodeHeadRule, true, '打印时代码块顶部那条「运行/源码/复制」也要藏（靠 .code-head 的 print 规则）');
      } finally {
        await client.send('Emulation.setEmulatedMedia', { media: '' });
      }
      const back = await evalJson(client, `getComputedStyle(document.getElementById('fmt-row')).display`);
      assert.notEqual(back, 'none', '取消打印模拟后格式条应恢复显示');
    });

    await t.test('导出 PDF 前把 HTML 块整段铺开：量打印宽度下的真实高度，超高就等比缩到一页内', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id));
        if (target && state.currentId !== target.id) await openNote(target.id);
        const ed = el.editor;
        const backup = ed.value;
        const fence = String.fromCharCode(96, 96, 96);
        ed.value = '# 打印测试\\n\\n' + fence + 'html\\n<div style="height:1200px;background:#eee">很高的一块</div>\\n' + fence + '\\n';
        markEdited();
        renderPreview(true);
        await wait(800);

        const frame = el.preview.querySelector('.html-frame');
        const wrap = frame.parentElement;
        const before = { w: frame.style.width, h: frame.style.height, wrapH: wrap.style.height };
        const scrollBefore = frame.contentDocument.documentElement.scrollHeight > frame.clientHeight + 2;

        preparePrintFrames();
        await wait(60);
        const contentH = Math.max(
          frame.contentDocument.body.scrollHeight,
          frame.contentDocument.documentElement.scrollHeight,
        );
        const after = {
          w: frame.style.width,
          h: parseFloat(frame.style.height),
          transform: frame.style.transform,
          wrapH: parseFloat(wrap.style.height) || 0,
          overflow: wrap.style.overflow,
          scrollable: frame.contentDocument.documentElement.scrollHeight > frame.clientHeight + 2,
        };
        restorePrintFrames();
        await wait(60);
        const restored = { w: frame.style.width, h: frame.style.height, transform: frame.style.transform };

        ed.value = backup;
        markEdited();
        renderPreview(true);
        await wait(200);
        return { before, scrollBefore, contentH, after, restored };
      })()`);
      assert.ok(r.after.h >= r.contentH,
        `iframe 高度要盖住内容（内容 ${r.contentH}px，实际 ${r.after.h}px），否则 PDF 里还是滚动条`);
      assert.equal(r.after.scrollable, false, '铺开之后 iframe 内部不应再有滚动条');
      assert.ok(/scale\(0\./.test(r.after.transform), `超高内容应等比缩小，实际 transform=${r.after.transform}`);
      assert.ok(r.after.wrapH > 0 && r.after.overflow === 'hidden', '外层容器要按缩放后的高度收口，不能留一大块空白');
      assert.strictEqual(r.after.w, r.before.w, '宽度应保持原样（100% 跟版面走，不写死像素）');
      assert.strictEqual(r.restored.h, r.before.h, '打印结束要还原 iframe 原本的内联高度');
      assert.strictEqual(r.restored.w, r.before.w, '打印结束要还原 iframe 原本的内联宽度');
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

    await t.test('收藏：抽屉里取消后左侧行同步，收藏态的星能点（不被标题吃掉）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const rows = () => [...document.querySelectorAll('.note-item')];
        const row = rows().find((it) => it.querySelector('.star-btn') && !it.classList.contains('active'));
        if (!row) return { skip: true };
        const id = row.dataset.id;
        const star = row.querySelector('.star-btn');
        if (!star.classList.contains('on')) star.click();   // 先收藏
        await wait(40);
        // 收藏态默认 pointer-events:none，但 hover / active 必须恢复（否则"看得见点不着"）
        row.classList.add('active');
        const peActive = getComputedStyle(star).pointerEvents;
        row.classList.remove('active');

        // 从收藏抽屉里取消，左侧那行要跟着变回未收藏
        document.getElementById('btn-stars').click();
        await wait(150);
        const drawerRow = [...document.querySelectorAll('.drawer-note-row')].find((d) => d.dataset.id === id);
        const hasDrawerRow = !!drawerRow;
        if (drawerRow) drawerRow.querySelector('.star-btn').click();
        await wait(150);
        const left = rows().find((it) => it.dataset.id === id);
        const after = {
          starred: left ? left.classList.contains('is-starred') : null,
          glyph: left ? left.querySelector('.star-btn').textContent : null,
          stored: localStorage.getItem('notebook.stars') || '',
        };
        if (typeof closeDrawer === 'function') closeDrawer();
        // 还原现场：取消掉这次测试加上的收藏
        if (isStarred(id)) toggleStar(id);
        return { id, peActive, hasDrawerRow, after };
      })()`);
      if (r.skip) return;
      assert.equal(r.peActive, 'auto', '收藏态的星在 hover / 选中时必须可以点击');
      assert.equal(r.hasDrawerRow, true, '收藏抽屉里应出现刚收藏的这篇');
      assert.equal(r.after.starred, false, '抽屉里取消收藏后，左侧行要立刻去掉 is-starred');
      assert.equal(r.after.glyph, '☆', '抽屉里取消收藏后，左侧星要变回空心');
      assert.ok(!r.after.stored.includes(r.id), '取消收藏要写回 localStorage：' + r.after.stored);
    });

    await t.test('涂鸦板：撤销/重做空栈置灰，导出按内容裁边', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const box = document.getElementById('sketch');
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(160);
        const undo = document.getElementById('sketch-undo');
        const redo = document.getElementById('sketch-redo');
        const emptyState = { undo: undo.disabled, redo: redo.disabled };
        const swatches = [...document.querySelectorAll('.swatch')];
        const custom = document.getElementById('sketch-color');

        // 在左上角一小块区域画两笔（合成 pointer 事件，别碰真的鼠标）
        const rect = canvas.getBoundingClientRect();
        const send = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true,
        }));
        const line = (y) => {
          send('pointerdown', 40, y);
          for (let x = 45; x <= 160; x += 5) send('pointermove', x, y + Math.sin(x / 18) * 6);
          send('pointerup', 160, y);
        };
        line(60);
        line(120);
        await wait(120);
        const afterDraw = { undo: undo.disabled, strokes: window.nbSketch.count() };

        const blob = await window.nbSketch.exportBlob();
        const bmp = await createImageBitmap(blob);
        const shot = { w: bmp.width, h: bmp.height };
        bmp.close && bmp.close();

        // 撤销一步 → 重做按钮要亮起来
        undo.click();
        await wait(80);
        const afterUndo = { undo: undo.disabled, redo: redo.disabled };

        document.getElementById('sketch-clear').click();
        document.getElementById('sketch-close').click();
        await wait(120);
        return {
          emptyState, afterDraw, shot, afterUndo,
          canvasPx: [canvas.width, canvas.height],
          swatchCount: swatches.length,
          hasCustom: !!custom,
          closed: box.hidden,
        };
      })()`);
      assert.equal(r.emptyState.undo, true, '刚打开时没有可撤销的操作，按钮应置灰');
      assert.equal(r.emptyState.redo, true, '重做按钮同样置灰');
      assert.equal(r.afterDraw.undo, false, '画了之后撤销按钮要恢复可点');
      assert.ok(r.afterDraw.strokes >= 2, `应记下至少两笔，实际 ${r.afterDraw.strokes}`);
      // 两笔只占了画布左上角约 130×90 的区域，导出应裁掉大片空白（2 倍导出 → 约 260×180 量级）
      assert.ok(r.shot.w < r.canvasPx[0] * 0.5, `导出宽应远小于整幅画布（${r.shot.w} vs ${r.canvasPx[0]}）`);
      assert.ok(r.shot.h < r.canvasPx[1] * 0.5, `导出高应远小于整幅画布（${r.shot.h} vs ${r.canvasPx[1]}）`);
      assert.ok(r.shot.w > 120 && r.shot.h > 80, `裁剪不能裁过头：${r.shot.w}×${r.shot.h}`);
      assert.equal(r.afterUndo.redo, false, '撤销一步后重做按钮要亮');
      assert.equal(r.swatchCount, 9, '色板应是 5 原色 + 3 补色 + 1 自定义');
      assert.equal(r.hasCustom, true, '应有自定义取色 input');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：比例三选一，窗口变小内容等比缩、不被裁', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const prevSaved = localStorage.getItem('notebook.sketchAspect');
        const stage = document.querySelector('.sketch-stage');
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(260);

        const fit = canvas.getBoundingClientRect();
        const fitRatio = +(fit.width / fit.height).toFixed(3);

        // 画两笔贴边，验证切比例后内容不会被越切越小
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 5, pointerType: 'pen', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y}));
        const line = (x1, y1, x2, y2) => {
          fire('pointerdown', x1, y1);
          for (let i = 1; i <= 20; i++) fire('pointermove', x1 + (x2 - x1) * i / 20, y1 + (y2 - y1) * i / 20);
          fire('pointerup', x2, y2);
        };
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        line(fit.left + 20, fit.top + 20, fit.right - 20, fit.top + 20);
        await wait(120);
        const e0 = window.nbSketch.extent();

        document.querySelector('.ratio-btn[data-ratio="4:3"]').click();
        await wait(240);
        const r43 = canvas.getBoundingClientRect();
        const r43Ratio = +(r43.width / r43.height).toFixed(3);

        document.querySelector('.ratio-btn[data-ratio="16:9"]').click();
        await wait(240);
        const r169 = canvas.getBoundingClientRect();
        const r169Ratio = +(r169.width / r169.height).toFixed(3);
        const savedNow = localStorage.getItem('notebook.sketchAspect');
        const onBtn = document.querySelector('.ratio-btn.on').dataset.ratio;

        // 回归：点了 4:3 / 16:9 之后再点「适应」必须回到铺满（以前是拿 logical 反推比例，回不去）
        document.querySelector('.ratio-btn[data-ratio="4:3"]').click();
        await wait(200);
        document.querySelector('.ratio-btn[data-ratio="fit"]').click();
        await wait(240);
        const back = canvas.getBoundingClientRect();
        const backRatio = +(back.width / back.height).toFixed(3);
        const backOn = document.querySelector('.ratio-btn.on').dataset.ratio;
        const e1 = window.nbSketch.extent();
        const keptW = e0.w > 100 ? +(e1.w / e0.w).toFixed(3) : 1;
        const keptH = e0.h > 20 ? +(e1.h / e0.h).toFixed(3) : 1;
        document.querySelector('.ratio-btn[data-ratio="16:9"]').click();
        await wait(240);

        // 模拟「把窗口缩小」：舞台变矮，画布要等比缩小并完整落在舞台里
        stage.style.flex = '0 0 auto';
        stage.style.height = '460px';
        window.dispatchEvent(new Event('resize'));
        await wait(300);
        const small = canvas.getBoundingClientRect();
        const smallRatio = +(small.width / small.height).toFixed(3);
        const sr = stage.getBoundingClientRect();
        const inside = small.width <= sr.width + 1 && small.height <= sr.height + 1;
        const backing = { w: canvas.width, h: canvas.height };
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const backingOk = Math.abs(backing.w - Math.round(small.width * dpr)) <= 1;

        stage.style.flex = '';
        stage.style.height = '';
        window.dispatchEvent(new Event('resize'));
        await wait(240);
        // 还原用户原来的比例偏好与画板状态
        if (prevSaved) localStorage.setItem('notebook.sketchAspect', prevSaved);
        else localStorage.removeItem('notebook.sketchAspect');
        document.querySelector('.ratio-btn[data-ratio="fit"]').click();
        await wait(200);
        // 测试画的笔别留在画板里
        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(160);
        const countAfterClear = window.nbSketch ? window.nbSketch.count() : -1;
        document.getElementById('sketch-close').click();
        await wait(120);
        return { fitRatio, r43Ratio, r169Ratio, backRatio, backOn, keptW, countAfterClear, savedNow, onBtn, smallRatio, smallW: Math.round(small.width), smallH: Math.round(small.height), inside, backingOk, closed: document.getElementById('sketch').hidden };
      })()`);
      assert.ok(r.fitRatio > 1.3, `适应窗口应该是铺满的宽屏比例，实际 ${r.fitRatio}`);
      assert.ok(Math.abs(r.r43Ratio - 4 / 3) < 0.02, `4:3 实际 ${r.r43Ratio}`);
      assert.ok(Math.abs(r.r169Ratio - 16 / 9) < 0.02, `16:9 实际 ${r.r169Ratio}`);
      assert.equal(r.onBtn, '16:9', '当前档位要打上 on');
      assert.ok(Math.abs(r.backRatio - r.fitRatio) < 0.02, `点过固定比例后回「适应」要铺满，实际 ${r.backRatio} / 期望 ${r.fitRatio}`);
      assert.equal(r.backOn, 'fit', '回「适应」后档位要打回 fit');
      assert.ok(Math.abs(r.keptW - 1) < 0.02, `来回切比例后笔迹宽度要恢复原样（不能越切越小），实际 ${r.keptW}`);
      assert.equal(r.countAfterClear, 0, '测试画的笔要被清掉');
      assert.equal(r.savedNow, '16:9', '比例选择要持久化');
      assert.ok(Math.abs(r.smallRatio - 16 / 9) < 0.02, `窗口变小后比例不能走样，实际 ${r.smallRatio}`);
      assert.equal(r.inside, true, '画布必须完整落在舞台里（以前窗口一缩内容就被裁）');
      assert.ok(r.smallH <= 460, `高度应压到舞台高度以内，实际 ${r.smallH}`);
      assert.equal(r.backingOk, true, 'canvas 后备像素要跟着 CSS 尺寸 × dpr');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：Ctrl+C / Ctrl+V 复制所选笔，连续粘贴错开不重叠', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(300);
        // 清掉可能残留的笔
        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);

        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 3, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        fire('pointerdown', 100, 100);
        for (let x = 110; x <= 220; x += 10) fire('pointermove', x, 100);
        fire('pointerup', 220, 100);
        await wait(120);
        const before = window.nbSketch.count();

        // 选择工具点中这条线
        document.querySelector('.sketch-btn[data-tool="select"]').click();
        fire('pointerdown', 150, 100);
        fire('pointerup', 150, 100);
        await wait(80);

        const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', {key: k, ctrlKey: true, bubbles: true, cancelable: true}));
        const ctrlC = key('c');
        await wait(60);
        // Ctrl+V 现在交给 paste 事件统一处理（剪贴板里没图才粘笔迹），测试直接派发 paste
        const paste = () => window.dispatchEvent(new ClipboardEvent('paste', {clipboardData: new DataTransfer(), bubbles: true, cancelable: true}));
        paste();
        await wait(120);
        const afterPaste1 = window.nbSketch.count();
        const p1 = window.nbSketch.point(afterPaste1 - 1);
        paste();
        await wait(120);
        const afterPaste2 = window.nbSketch.count();
        const p2 = window.nbSketch.point(afterPaste2 - 1);
        const selTool = document.querySelector('.sketch-btn[data-tool="select"]').classList.contains('on');

        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);
        const cleared = window.nbSketch.count();
        document.getElementById('sketch-close').click();
        await wait(120);
        return {before, afterPaste1, afterPaste2, p1, p2, selTool, cleared, closed: document.getElementById('sketch').hidden};
      })()`);
      assert.equal(r.before, 1, '先画一条线');
      assert.equal(r.afterPaste1, 2, 'Ctrl+C 后 Ctrl+V 应粘出一条新笔迹');
      assert.equal(r.afterPaste2, 3, '再按一次 Ctrl+V 再粘一条');
      assert.ok(r.p1 && Math.abs(r.p1.x - 116) <= 3, `第一次粘贴应右下错开 16px（起点 100 → 116），实际 x=${r.p1 && r.p1.x}`);
      assert.ok(r.p2 && Math.abs(r.p2.x - 132) <= 3, `第二次粘贴再错开 16px（→132），实际 ${r.p2 && r.p2.x}`);
      assert.equal(r.selTool, true, '粘贴后要自动切回选择工具，方便直接拖动');
      assert.equal(r.cleared, 0, '测试画的笔要清掉');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：文字字号独立可调，双击旧文字能改内容', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(300);
        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);
        const rect = canvas.getBoundingClientRect();
        const tap = (x, y) => {
          const o = {pointerId: 21, pointerType: 'mouse', isPrimary: true, button: 0, clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true};
          canvas.dispatchEvent(new PointerEvent('pointerdown', {...o, buttons: 1}));
          canvas.dispatchEvent(new PointerEvent('pointerup', {...o, buttons: 0}));
        };
        const wrap = document.getElementById('sketch-textsize');
        const sizeBtns = [...wrap.querySelectorAll('.tsize-btn')];

        // 没选文字工具前，字号控件是藏着的
        const hiddenIdle = wrap.hidden;

        document.querySelector('.sketch-btn[data-tool="text"]').click();
        await wait(80);
        const hiddenWithText = wrap.hidden;
        // 选「特大」再落字
        sizeBtns.find((b) => b.dataset.tsize === '38').click();
        await wait(60);
        tap(80, 120);
        await wait(160);
        const input = document.querySelector('.sketch-text-input');
        const inputSize = input ? parseFloat(input.style.fontSize) : -1;
        input.value = '氧气 O2';
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        await wait(200);
        const afterNew = window.nbSketch.textAt(0);

        // 双击这条字改内容：字号不能变
        const hit = {x: 88, y: 128};
        canvas.dispatchEvent(new MouseEvent('dblclick', {clientX: rect.left + hit.x, clientY: rect.top + hit.y, bubbles: true, cancelable: true}));
        await wait(220);
        const editInput = document.querySelector('.sketch-text-input');
        const prefill = editInput ? editInput.value : '';
        const editSize = editInput ? parseFloat(editInput.style.fontSize) : -1;
        if (editInput) {
          editInput.value = '二氧化碳 CO2';
          editInput.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        }
        await wait(220);
        const afterEdit = window.nbSketch.textAt(0);

        // 选中这条字再点「小」→ 字号真的变小
        document.querySelector('.sketch-btn[data-tool="select"]').click();
        canvas.dispatchEvent(new PointerEvent('pointerdown', {pointerId: 23, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: rect.left + hit.x, clientY: rect.top + hit.y, bubbles: true, cancelable: true}));
        canvas.dispatchEvent(new PointerEvent('pointerup', {pointerId: 23, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0, clientX: rect.left + hit.x, clientY: rect.top + hit.y, bubbles: true, cancelable: true}));
        await wait(120);
        const wrapWithSel = wrap.hidden;
        sizeBtns.find((b) => b.dataset.tsize === '14').click();
        await wait(160);
        const afterShrink = window.nbSketch.textAt(0);

        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);
        const cleared = window.nbSketch.count();
        document.getElementById('sketch-close').click();
        await wait(120);
        return {hiddenIdle, hiddenWithText, inputSize, afterNew, prefill, editSize, afterEdit, wrapWithSel, afterShrink, cleared, closed: document.getElementById('sketch').hidden};
      })()`);
      assert.equal(r.hiddenIdle, true, '不是文字工具、也没选中文字时，字号控件应隐藏');
      assert.equal(r.hiddenWithText, false, '切到文字工具后字号控件要出现');
      assert.equal(r.inputSize, 38, `选「特大」后输入框字号应是 38，实际 ${r.inputSize}`);
      assert.equal(r.afterNew.size, 38, '落字后这条文字存的是 38 号');
      assert.equal(r.afterNew.text, '氧气 O2');
      assert.equal(r.prefill, '氧气 O2', '双击时要带出原来的文字');
      assert.equal(r.editSize, 38, '双击编辑时字号沿用这条自己的 38');
      assert.equal(r.afterEdit.text, '二氧化碳 CO2', '改完内容要生效');
      assert.equal(r.afterEdit.size, 38, '只改内容不该动字号');
      assert.equal(r.wrapWithSel, false, '选中一条文字时字号控件也要出现');
      assert.equal(r.afterShrink.size, 14, `选中后点「小」应把这条改成 14，实际 ${r.afterShrink.size}`);
      assert.equal(r.cleared, 0, '测试文字要清掉');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：背景点阵/网格、形状填充、多选全选、四角缩放、导出 SVG', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const canvas = document.getElementById('sketch-canvas');
        localStorage.removeItem('notebook.sketchBg');
        document.getElementById('btn-sketch').click();
        await wait(300);
        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);
        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y, shift) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 31, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, shiftKey: !!shift,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));

        /* --- 第 5 条：背景三态 --- */
        const bgBtn = document.getElementById('sketch-bg');
        bgBtn.click(); await wait(60);
        const b1 = { dots: canvas.classList.contains('bg-dots'), saved: localStorage.getItem('notebook.sketchBg'), label: bgBtn.textContent };
        bgBtn.click(); await wait(60);
        const b2 = { grid: canvas.classList.contains('bg-grid'), saved: localStorage.getItem('notebook.sketchBg') };
        bgBtn.click(); await wait(60);
        const b3 = { none: !canvas.classList.contains('bg-dots') && !canvas.classList.contains('bg-grid'), saved: localStorage.getItem('notebook.sketchBg'), on: bgBtn.classList.contains('on') };

        /* --- 第 8 条：形状填充 --- */
        const fillBtn = document.getElementById('sketch-fill');
        const fillHiddenIdle = fillBtn.classList.contains('is-dim');
        document.querySelector('.sketch-btn[data-tool="rect"]').click();
        await wait(80);
        const fillShownRect = !fillBtn.classList.contains('is-dim');
        fillBtn.click(); await wait(60);      // 打开填充
        const fillOnAfterClick = fillBtn.classList.contains('on');
        fire('pointerdown', 60, 60); fire('pointermove', 140, 120); fire('pointermove', 200, 160); fire('pointerup', 200, 160);
        await wait(120);
        const rectStroke = window.nbSketch.shapeAt(0);

        /* --- 第 10 条：Shift 多选 + Ctrl+A --- */
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        fire('pointerdown', 80, 260);
        for (let x = 90; x <= 200; x += 10) fire('pointermove', x, 260);
        fire('pointerup', 200, 260);
        await wait(100);
        const total = window.nbSketch.count();
        document.querySelector('.sketch-btn[data-tool="select"]').click();
        await wait(60);
        // 点中第一条（矩形边框）
        fire('pointerdown', 60, 60); fire('pointerup', 60, 60);
        await wait(80);
        const sel1 = window.nbSketch.sel().length;
        // Shift 点中第二条（线）
        fire('pointerdown', 140, 260, true); fire('pointerup', 140, 260, true);
        await wait(80);
        const sel2 = window.nbSketch.sel().length;
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'a', ctrlKey: true, bubbles: true, cancelable: true}));
        await wait(80);
        const selAll = window.nbSketch.sel().length;

        /* --- 第 12 条：四角缩放 --- */
        const size = window.nbSketch.size();
        const scaleCss = rect.width / size.w;
        fire('pointerdown', 60, 60); fire('pointerup', 60, 60);   // 只选矩形
        await wait(80);
        const box0 = window.nbSketch.strokeBox(0);
        const nw = { x: box0.x * scaleCss, y: box0.y * scaleCss };
        fire('pointerdown', nw.x + 1, nw.y + 1);
        fire('pointermove', nw.x - 40, nw.y - 30);
        fire('pointerup', nw.x - 40, nw.y - 30);
        await wait(120);
        const box1 = window.nbSketch.strokeBox(0);
        const grew = box1.w > box0.w + 8 && box1.h > box0.h + 8;

        /* --- 第 11 条：导出 SVG --- */
        const svg = window.nbSketch.svg();
        const svgOk = /^<svg[^>]+viewBox=/i.test(svg) && /<rect[^>]+fill-opacity="0\\.18"/.test(svg) && /<path d="M/.test(svg);

        // 还原
        document.getElementById('sketch-clear').click();
        await wait(120);
        document.getElementById('sketch-clear').click();
        await wait(200);
        const cleared = window.nbSketch.count();
        localStorage.removeItem('notebook.sketchBg');
        document.getElementById('sketch-close').click();
        await wait(120);
        return { b1, b2, b3, fillHiddenIdle, fillShownRect, fillOnAfterClick, rectStroke, total, sel1, sel2, selAll, box0, box1, grew, svgLen: svg.length, svgOk, cleared, closed: document.getElementById('sketch').hidden };
      })()`);
      assert.equal(r.b1.dots, true, '第一次点「背景」应该切到点阵');
      assert.equal(r.b1.saved, 'dots', '背景选择要记进 localStorage');
      assert.ok(/点阵/.test(r.b1.label), `按钮文案要跟着变，实际 ${r.b1.label}`);
      assert.equal(r.b2.grid, true, '第二次点「背景」应该切到网格');
      assert.equal(r.b2.saved, 'grid');
      assert.equal(r.b3.none, true, '第三次点回「无」');
      assert.equal(r.b3.on, false, '「无」时按钮不该高亮');
      assert.equal(r.fillHiddenIdle, true, '非形状工具时填充按钮应是灰的（占位不收起来，免得工具栏换行）');
      assert.equal(r.fillShownRect, true, '切到矩形工具后填充按钮要能点');
      assert.equal(r.fillOnAfterClick, true, '点一下填充按钮要变高亮');
      assert.equal(r.rectStroke.type, 'rect');
      assert.equal(r.rectStroke.fill, true, '开着填充画的矩形要带 fill');
      assert.equal(r.total, 2, '应当共两条笔迹（矩形 + 线）');
      assert.equal(r.sel1, 1, '点中一条只选一条');
      assert.equal(r.sel2, 2, `Shift 点第二条应加选成 2 条，实际 ${r.sel2}（sel1=${r.sel1}，总 ${r.total}）`);
      assert.equal(r.selAll, 2, 'Ctrl+A 全选两条');
      assert.equal(r.grew, true, `拖左上角手柄应当放大矩形，实际 ${r.box0.w}×${r.box0.h} → ${r.box1.w}×${r.box1.h}`);
      assert.equal(r.svgOk, true, `SVG 要有 viewBox、半透明填充的 rect、line，长度 ${r.svgLen}`);
      assert.equal(r.cleared, 0, '测试笔迹要清掉');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：吸附对齐网格、整笔擦、插入宽度、工具栏记忆', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        localStorage.removeItem('notebook.sketchTool');
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(300);
        const clr = document.getElementById('sketch-clear');
        clr.click(); await wait(120); clr.click(); await wait(220);
        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 51, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));

        /* --- A3 吸附：矩形四角落到 24 的倍数 --- */
        const snapBtn = document.getElementById('sketch-snap');
        const snapBefore = snapBtn.classList.contains('on');
        snapBtn.click(); await wait(80);
        const snapAfter = snapBtn.classList.contains('on');
        document.querySelector('.sketch-btn[data-tool="rect"]').click(); await wait(100);
        fire('pointerdown', 67, 61); fire('pointermove', 150, 120); fire('pointermove', 211, 163); fire('pointerup', 211, 163);
        await wait(150);
        const snapped = window.nbSketch.strokeBox(0);
        snapBtn.click(); await wait(80);           // 关掉，别影响后面的断言
        const snapOff = !snapBtn.classList.contains('on');

        /* --- A2 整笔擦 --- */
        document.querySelector('.sketch-btn[data-tool="pen"]').click(); await wait(80);
        fire('pointerdown', 600, 400); fire('pointermove', 680, 400); fire('pointerup', 720, 400); await wait(120);
        const countBefore = window.nbSketch.count();          // 矩形 + 一条手绘 = 2
        document.querySelector('.sketch-btn[data-tool="eraser"]').click(); await wait(100);
        const eraseBtn = document.getElementById('sketch-erase-all');
        const eraseShown = !eraseBtn.classList.contains('is-dim');
        if (!eraseBtn.classList.contains('on')) { eraseBtn.click(); await wait(80); }
        fire('pointerdown', 660, 400); fire('pointerup', 660, 400); await wait(150);
        const countAfterWhole = window.nbSketch.count();      // 手绘那条被整条删掉 → 1
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true}));
        await wait(150);
        const countAfterUndo = window.nbSketch.count();       // 撤销回来 → 2

        /* --- A4 插入宽度 --- */
        const sel = document.getElementById('sketch-insert-w');
        sel.value = '0.5'; sel.dispatchEvent(new Event('change', {bubbles: true})); await wait(60);
        const w50 = window.nbSketch.insertWidth(2000);        // 2 倍图 2000 → 1x 1000 → 压 812 → 50% = 406
        sel.value = '1'; sel.dispatchEvent(new Event('change', {bubbles: true})); await wait(60);
        const w100 = window.nbSketch.insertWidth(2000);
        const wSmall = window.nbSketch.insertWidth(300);      // 小图 150 → 原宽 150

        /* --- A1 记住工具状态 --- */
        document.querySelector('.sketch-btn[data-tool="rect"]').click(); await wait(80);
        document.querySelector('.swatch[data-color="#e5484d"]').click(); await wait(60);
        const sizeEl = document.getElementById('sketch-size');
        sizeEl.value = '7'; sizeEl.dispatchEvent(new Event('input', {bubbles: true})); await wait(60);
        if (!document.getElementById('sketch-fill').classList.contains('on')) document.getElementById('sketch-fill').click();
        await wait(60);
        document.getElementById('sketch-snap').click(); await wait(60);
        if (!document.getElementById('sketch-erase-all').classList.contains('is-dim') && !document.getElementById('sketch-erase-all').classList.contains('on')) {
          document.getElementById('sketch-erase-all').click(); await wait(60);
        }
        const savedState = window.nbSketch.toolState();
        const rawSaved = localStorage.getItem('notebook.sketchTool');

        document.getElementById('sketch-clear').click(); await wait(120);
        document.getElementById('sketch-clear').click(); await wait(150);
        document.getElementById('sketch-close').click(); await wait(120);
        return { snapBefore, snapAfter, snapOff, snapped, countBefore, eraseShown, countAfterWhole, countAfterUndo, w50, w100, wSmall, savedState, rawSaved: !!rawSaved };
      })()`);
      assert.equal(r.snapBefore, false, '吸附默认关着');
      assert.equal(r.snapAfter, true, '点一下吸附要亮起');
      assert.equal(r.snapOff, true, '再点一下要关掉');
      assert.ok(Math.abs(r.snapped.x - 72) <= 3, `起点应吸到 24 的倍数（67 → 72），实际 ${r.snapped.x}`);
      assert.ok(Math.abs(r.snapped.y - 72) <= 3, `起点 y 应吸到 72，实际 ${r.snapped.y}（x=${r.snapped.x}, w=${r.snapped.w}, h=${r.snapped.h}）`);
      assert.ok(Math.abs(r.snapped.x + r.snapped.w - 216) <= 4, `终点应吸到 216，实际 ${r.snapped.x + r.snapped.w}`);
      assert.equal(r.countBefore, 2, '矩形 + 一条手绘');
      assert.equal(r.eraseShown, true, '橡皮工具时「整笔擦」按钮要能点');
      assert.equal(r.countAfterWhole, 1, '整笔擦一下要整条删掉，不留像素残渣');
      assert.equal(r.countAfterUndo, 2, 'Ctrl+Z 要能把整条撤回');
      assert.equal(r.w100, 812, `原宽：大图压到正文列宽 812，实际 ${r.w100}`);
      assert.equal(r.w50, 406, `50%：812 的一半，实际 ${r.w50}`);
      assert.equal(r.wSmall, 150, `小图按 1:1 原宽（300 的 2 倍图 → 150），实际 ${r.wSmall}`);
      assert.equal(r.savedState.tool, 'rect', '工具要记下来');
      assert.equal(r.savedState.color.toLowerCase(), '#e5484d', '颜色要记下来');
      assert.equal(r.savedState.size, 7, '笔粗要记下来');
      assert.equal(r.savedState.snap, true, '吸附开关要记下来');
      assert.equal(r.rawSaved, true, 'localStorage 里应有 notebook.sketchTool');
    });

    await t.test('涂鸦板：刷新后工具栏状态原样恢复', async () => {
      // 上一条测试已经把 rect / 红 / 7px / 吸附 记住；这里真刷新一次页面看 UI 有没有还原
      await client.send('Page.reload', { ignoreCache: true });
      await waitFor('刷新后前端重新初始化', async () => {
        const ready = await evalJson(client, `(() => {
          try { return Boolean(typeof state !== 'undefined' && state.notes && state.notes.length); } catch (err) { return false; }
        })()`);
        return ready === true;
      }, 25000, 300);

      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        await wait(200);
        const onTool = document.querySelector('.sketch-btn[data-tool].on');
        const onSwatch = document.querySelector('.swatch.on');
        const sizeEl = document.getElementById('sketch-size');
        const snapOn = document.getElementById('sketch-snap').classList.contains('on');
        const st = window.nbSketch.toolState();
        // 切回画笔、墨黑、3px，别把测试的红色留在用户界面上，然后重新打开冒烟笔记
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        await wait(60);
        document.querySelector('.swatch[data-color="#1f2937"]').click();
        await wait(60);
        sizeEl.value = '3'; sizeEl.dispatchEvent(new Event('input', {bubbles: true}));
        await wait(60);
        if (document.getElementById('sketch-snap').classList.contains('on')) document.getElementById('sketch-snap').click();
        await wait(60);
        document.getElementById('sketch-insert-w').value = '1';
        document.getElementById('sketch-insert-w').dispatchEvent(new Event('change', {bubbles: true }));
        await wait(60);
        const target = state.notes.find((n) => /冒烟笔记/.test(n.id)) || state.notes[0];
        await openNote(target.id);
        await wait(400);
        return { tool: onTool && onTool.dataset.tool, size: sizeEl.value, snapOn, st, swatch: onSwatch && (onSwatch.dataset.color || 'custom') };
      })()`);
      assert.equal(r.st.tool, 'rect', '刷新后应当还是矩形工具');
      assert.equal(r.st.size, 7, `刷新后笔粗还是 7，实际 ${r.st.size}`);
      assert.equal(r.snapOn, true, '刷新后吸附还是开着');
      assert.equal(r.st.color.toLowerCase(), '#e5484d', '刷新后颜色还是红色');
      assert.equal(r.size, '3', '测试收尾要把笔粗还原成 3');
    });

    await t.test('涂鸦板：高亮笔半透明粗线、形状线型虚线/点线', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        localStorage.removeItem('notebook.sketchTool');
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(300);
        const clr = document.getElementById('sketch-clear');
        clr.click(); await wait(120); clr.click(); await wait(220);
        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 81, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));

        /* --- 高亮笔 --- */
        const sizeEl = document.getElementById('sketch-size');
        sizeEl.value = '3'; sizeEl.dispatchEvent(new Event('input', {bubbles: true}));
        await wait(60);
        document.querySelector('.sketch-btn[data-tool="highlight"]').click(); await wait(100);
        fire('pointerdown', 120, 200);
        for (let x = 140; x <= 320; x += 20) fire('pointermove', x, 200);
        fire('pointerup', 320, 200);
        await wait(150);
        const hl = window.nbSketch.shapeAt(0);
        const dprNow = Math.min(2, devicePixelRatio);
        const ctx = canvas.getContext('2d');
        const mid = canvas.width / rect.width;
        const px = ctx.getImageData(Math.round(220 * mid), Math.round(200 * mid), 1, 1).data;
        const hlSvg = window.nbSketch.svg();

        /* --- 线型：直线画虚线 --- */
        document.getElementById('sketch-clear').click(); await wait(120);
        document.getElementById('sketch-clear').click(); await wait(200);
        document.querySelector('.sketch-btn[data-tool="line"]').click(); await wait(100);
        const dashBtn = document.getElementById('sketch-dash');
        const dashDimWithLine = dashBtn.classList.contains('is-dim');
        dashBtn.click(); await wait(60);       // 实线 → 虚线
        const labelDashed = dashBtn.textContent;
        fire('pointerdown', 100, 320); fire('pointermove', 240, 320); fire('pointerup', 400, 320);
        await wait(150);
        const line1 = window.nbSketch.shapeAt(0);
        const svgDashed = window.nbSketch.svg();

        /* --- 选中形状后改线型 → 点线 --- */
        document.querySelector('.sketch-btn[data-tool="select"]').click(); await wait(80);
        fire('pointerdown', 200, 320); fire('pointerup', 200, 320); await wait(120);
        dashBtn.click(); await wait(120);      // 虚线 → 点线
        const labelDotted = dashBtn.textContent;
        const line2 = window.nbSketch.shapeAt(0);
        const svgDotted = window.nbSketch.svg();

        document.getElementById('sketch-clear').click(); await wait(120);
        document.getElementById('sketch-clear').click(); await wait(200);
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        if (!dashBtn.classList.contains('on') === false) { /* 保持原样 */ }
        document.getElementById('sketch-close').click(); await wait(120);
        return {
          hl, alphaAt: px[3], hlSvgHasOpacity: /stroke-opacity="0\\.35"/.test(hlSvg),
          dashDimWithLine, labelDashed, line1, dashedSvg: /stroke-dasharray="[0-9.]+ [0-9.]+"/.test(svgDashed),
          labelDotted, line2, dottedSvg: /stroke-dasharray="0\\.01 [0-9.]+"/.test(svgDotted),
          closed: document.getElementById('sketch').hidden,
        };
      })()`);
      assert.equal(r.hl.tool, 'highlight', '高亮笔画的笔迹 tool 要记成 highlight');
      assert.ok(r.hl.size >= 12, `高亮笔要粗（笔粗 3 → 至少 12px），实际 ${r.hl.size}`);
      assert.ok(r.alphaAt > 60 && r.alphaAt < 120, `高亮笔落笔应是半透明（alpha≈89），实际 ${r.alphaAt}`);
      assert.equal(r.hlSvgHasOpacity, true, 'SVG 里高亮笔要带 stroke-opacity');
      assert.equal(r.dashDimWithLine, false, '直线工具时线型按钮可点');
      assert.equal(r.labelDashed, '虚线', `点一下应切到虚线，实际 ${r.labelDashed}`);
      assert.equal(r.line1.dash, 'dashed', '直线存的是虚线');
      assert.equal(r.dashedSvg, true, 'SVG 里虚线要带 stroke-dasharray');
      assert.equal(r.labelDotted, '点线', `再点一下切点线，实际 ${r.labelDotted}`);
      assert.equal(r.line2.dash, 'dotted', '选中后改线型要落到这条线上');
      assert.equal(r.dottedSvg, true, 'SVG 里点线要带 stroke-dasharray');
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：贴截图当底图，橡皮擦出底图、导出带上底图', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        localStorage.removeItem('notebook.sketchTool');
        const canvas = document.getElementById('sketch-canvas');
        document.getElementById('btn-sketch').click();
        await wait(300);
        const clr = document.getElementById('sketch-clear');
        clr.click(); await wait(120); clr.click(); await wait(220);

        // 造一张 200×100 的纯红假截图当底图
        const mk = document.createElement('canvas');
        mk.width = 200; mk.height = 100;
        const m = mk.getContext('2d');
        m.fillStyle = '#ff2d2d'; m.fillRect(0, 0, 200, 100);
        const url = mk.toDataURL('image/png');
        window.nbSketch.setBg(url);
        await wait(320);
        const bg1 = window.nbSketch.bg();

        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 71, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));
        const info = window.nbSketch.canvasInfo();
        const ctx = canvas.getContext('2d');
        const pxAt = (lx, ly) => {
          const k = info.scale * info.dpr;
          return ctx.getImageData(Math.round(lx * k), Math.round(ly * k), 1, 1).data;
        };
        const cy = Math.round(bg1.y + bg1.h * 0.5);
        const x0 = Math.round(bg1.x + 8);
        const x1 = Math.round(bg1.x + bg1.w - 8);

        // 粗黑笔横穿底图
        const sizeEl = document.getElementById('sketch-size');
        sizeEl.value = '24'; sizeEl.dispatchEvent(new Event('input', {bubbles: true}));
        await wait(60);
        document.querySelector('.swatch[data-color="#1f2937"]').click(); await wait(60);
        document.querySelector('.sketch-btn[data-tool="pen"]').click(); await wait(80);
        fire('pointerdown', x0, cy); fire('pointermove', Math.round((x0 + x1) / 2), cy); fire('pointermove', x1, cy); fire('pointerup', x1, cy);
        await wait(160);
        const underInk = pxAt(Math.round((x0 + x1) / 2), cy);

        // 橡皮抹掉这一笔 → 应该重新露出红色底图（不是透明洞）
        sizeEl.value = '40'; sizeEl.dispatchEvent(new Event('input', {bubbles: true}));
        document.querySelector('.sketch-btn[data-tool="eraser"]').click(); await wait(80);
        // 上一个用例可能把「整笔擦」开着了：这里要的是涂抹式橡皮，先关掉
        const eaBtn = document.getElementById('sketch-erase-all');
        if (eaBtn.classList.contains('on')) { eaBtn.click(); await wait(80); }
        fire('pointerdown', x0, cy); fire('pointermove', Math.round((x0 + x1) / 2), cy); fire('pointermove', x1, cy); fire('pointerup', x1, cy);
        await wait(160);
        const afterErase = pxAt(Math.round((x0 + x1) / 2), cy);
        const countAfterErase = window.nbSketch.count();

        const svg = window.nbSketch.svg();
        const blob = await window.nbSketch.exportBlob();
        const bmp = await createImageBitmap(blob);

        // 「去底图」按钮：底图没了，那块又变透明
        document.getElementById('sketch-pic').click();
        await wait(200);
        const bgGone = window.nbSketch.bg();
        const labelAfterRemove = document.getElementById('sketch-pic').textContent;
        const cleared = pxAt(Math.round((x0 + x1) / 2), cy);

        clr.click(); await wait(120); clr.click(); await wait(220);
        document.querySelector('.sketch-btn[data-tool="pen"]').click();
        sizeEl.value = '3'; sizeEl.dispatchEvent(new Event('input', {bubbles: true}));
        document.getElementById('sketch-close').click(); await wait(120);
        return {
          bg: bg1, underInk: {r: underInk[0], a: underInk[3]}, afterErase: [afterErase[0], afterErase[1], afterErase[3]],
          countAfterErase,
          svgHasImage: /<image [^>]*href="data:image\\/png/.test(svg),
          expW: bmp.width, expH: bmp.height, bgW: bg1.w,
          bgGone, labelAfterRemove, clearedAlpha: cleared[3],
          closed: document.getElementById('sketch').hidden,
        };
      })()`);
      assert.equal(r.bg.has, true, '贴图后应该有底图');
      assert.deepEqual(r.bg.nat, [200, 100], '底图原始尺寸应是 200×100');
      assert.ok(r.bg.w > 0 && r.bg.h > 0, `底图要落进画布，实际 ${r.bg.w}×${r.bg.h}`);
      assert.ok(r.underInk.a > 240 && r.underInk.r < 90, `粗笔盖在底图上应是不透明深色，实际 r=${r.underInk.r} a=${r.underInk.a}`);
      assert.ok(r.afterErase[2] > 240, `橡皮擦完应是实心像素（露出底图），实际 alpha=${r.afterErase[2]}`);
      assert.ok(r.afterErase[0] > 180 && r.afterErase[1] < 120, `橡皮擦完要露出红色底图，实际 rgb=${r.afterErase.join(',')}`);
      assert.ok(r.countAfterErase >= 1, '橡皮抹过之后笔迹还在（橡皮是擦不是删）');
      assert.equal(r.svgHasImage, true, 'SVG 里要内嵌底图');
      assert.ok(r.expW >= Math.round(r.bgW * 2) - 4, `导出宽度应覆盖底图（底图 ${r.bgW} → 导出 ${r.expW}）`);
      assert.ok(r.expH > 0, '导出高度要大于 0');
      assert.equal(r.bgGone.has, false, '点「去底图」后底图应为空');
      assert.equal(r.labelAfterRemove, '贴图', `去掉底图后按钮文案回到「贴图」，实际 ${r.labelAfterRemove}`);
      assert.ok(r.clearedAlpha < 12, `去掉底图后那块应恢复透明，实际 alpha=${r.clearedAlpha}`);
      assert.equal(r.closed, true, '测试结束画板要关掉');
    });

    await t.test('涂鸦板：草稿自动暂存，关板/刷新重开后笔迹还在', async () => {
      const r1 = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const canvas = document.getElementById('sketch-canvas');
        const clr = document.getElementById('sketch-clear');
        document.getElementById('btn-sketch').click();
        await wait(300);
        clr.click(); await wait(120); clr.click(); await wait(240);
        const draftAfterClear = window.nbSketch.draft();

        const rect = canvas.getBoundingClientRect();
        const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 91, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: rect.left + x, clientY: rect.top + y, bubbles: true, cancelable: true,
        }));
        document.querySelector('.sketch-btn[data-tool="pen"]').click(); await wait(60);
        fire('pointerdown', 120, 150);
        for (let x = 140; x <= 300; x += 20) fire('pointermove', x, 150);
        fire('pointerup', 300, 150);
        await wait(200);
        const drawn = window.nbSketch.count();

        document.getElementById('sketch-close').click(); await wait(180);
        const draftAfterClose = window.nbSketch.draft();

        // 重开画板：内存已清空，应该从草稿接回来
        document.getElementById('btn-sketch').click(); await wait(350);
        const reopened = window.nbSketch.count();
        const pt = window.nbSketch.point(0);

        // 清空两次 = 主动丢弃草稿
        clr.click(); await wait(120); clr.click(); await wait(240);
        document.getElementById('sketch-close').click(); await wait(150);
        const draftAfterDiscard = window.nbSketch.draft();
        document.getElementById('btn-sketch').click(); await wait(300);
        const afterDiscard = window.nbSketch.count();

        // 再画一笔留给刷新测试
        document.querySelector('.sketch-btn[data-tool="pen"]').click(); await wait(60);
        const r2 = canvas.getBoundingClientRect();
        const fire2 = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
          pointerId: 92, pointerType: 'mouse', isPrimary: true, button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: r2.left + x, clientY: r2.top + y, bubbles: true, cancelable: true,
        }));
        fire2('pointerdown', 200, 260);
        for (let x = 220; x <= 420; x += 20) fire2('pointermove', x, 260);
        fire2('pointerup', 420, 260);
        await wait(200);
        document.getElementById('sketch-close').click(); await wait(200);
        return {
          draftAfterClear: draftAfterClear.length, drawn, draftAfterClose: draftAfterClose.length,
          reopened, pt, draftAfterDiscard: draftAfterDiscard.length, afterDiscard,
        };
      })()`);
      assert.equal(r1.draftAfterClear, 0, '清空草稿后 localStorage 里不该留草稿');
      assert.equal(r1.drawn, 1, `画一笔应只有 1 条，实际 ${r1.drawn}`);
      assert.ok(r1.draftAfterClose > 100, `关板时应已把草稿落盘，实际长度 ${r1.draftAfterClose}`);
      assert.equal(r1.reopened, 1, `重开画板应接回草稿里的那 1 条，实际 ${r1.reopened}`);
      assert.ok(r1.pt && r1.pt.x > 80 && r1.pt.y > 100, `恢复的笔迹坐标要落在原来位置，实际 ${JSON.stringify(r1.pt)}`);
      assert.equal(r1.draftAfterDiscard, 0, '点两次「清空」应把草稿删掉');
      assert.equal(r1.afterDiscard, 0, '丢弃草稿后重开应该是空画板');

      // 真刷新一次页面：草稿仍应接回来
      await client.send('Page.reload', { ignoreCache: true });
      await waitFor('刷新后前端重新初始化', async () => {
        const ready = await evalJson(client, `(() => {
          try { return Boolean(typeof state !== 'undefined' && state.notes && state.notes.length); } catch (err) { return false; }
        })()`);
        return ready === true;
      }, 25000, 300);

      const r2 = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        await wait(200);
        document.getElementById('btn-sketch').click();
        await wait(420);
        const cnt = window.nbSketch.count();
        const pt = window.nbSketch.point(0);
        const clr = document.getElementById('sketch-clear');
        clr.click(); await wait(120); clr.click(); await wait(240);
        const draftLeft = window.nbSketch.draft();
        document.getElementById('sketch-close').click(); await wait(150);
        return { cnt, pt, draftLeft: draftLeft.length };
      })()`);
      assert.equal(r2.cnt, 1, `刷新页面后重开画板应接回草稿，实际 ${r2.cnt}`);
      assert.ok(r2.pt && r2.pt.x > 180, `刷新后恢复的笔迹坐标也要对，实际 ${JSON.stringify(r2.pt)}`);
      assert.equal(r2.draftLeft, 0, '测试收尾把草稿清掉');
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

    await t.test('主题浮层三选一（打勾 / 点选切换 / 向上弹出）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const btn = document.getElementById('btn-theme');
        const menu = document.getElementById('theme-menu');
        if (!menu) return { error: '没有 #theme-menu' };
        btn.click();
        await wait(120);
        const opened = !menu.hidden;
        const items = Array.from(menu.querySelectorAll('[data-theme-pick]')).map((b) => b.dataset.themePick);
        const ticked = Array.from(menu.querySelectorAll('[data-theme-pick].on')).map((b) => b.dataset.themePick);
        const mRect = menu.getBoundingClientRect();
        const bRect = btn.getBoundingClientRect();
        const opensUp = mRect.bottom <= bRect.top + 2;      // 浮层底边在按钮上方
        const inside = mRect.top >= 0 && mRect.bottom <= window.innerHeight + 1;
        menu.querySelector('[data-theme-pick="paper"]').click();
        await wait(240);
        const themeNow = document.documentElement.dataset.theme;
        const closed = menu.hidden;
        const tickedAfter = Array.from(menu.querySelectorAll('[data-theme-pick].on')).map((b) => b.dataset.themePick);
        // 新加的两套浅色主题：底色要真的落到 body 上，别和浅色/暖纸撞成一样
        const bgOf = () => getComputedStyle(document.body).backgroundColor;
        const lightBg = (applyTheme('light'), await wait(120), bgOf());
        const greenBg = (applyTheme('green'), await wait(120), bgOf());
        const slateBg = (applyTheme('slate'), await wait(120), bgOf());
        applyTheme('dark');
        await wait(120);
        const darkBg = bgOf();
        return { opened, items, ticked, opensUp, inside, themeNow, closed, tickedAfter, lightBg, greenBg, slateBg, darkBg };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.strictEqual(r.opened, true, '点主题按钮应打开浮层');
      assert.deepStrictEqual(r.items, ['dark', 'light', 'paper', 'green', 'slate'], `主题项不对：${r.items.join(',')}`);
      assert.strictEqual(r.ticked.length, 1, '浮层里应当只有一个打勾项');
      assert.strictEqual(r.opensUp, true, '浮层应向上弹（挂在底栏，向下会跑出窗口）');
      assert.strictEqual(r.inside, true, '浮层应完整落在窗口内');
      assert.strictEqual(r.themeNow, 'paper', '点暖纸应真的切过去');
      assert.strictEqual(r.closed, true, '选完应自动收起');
      assert.deepStrictEqual(r.tickedAfter, ['paper'], '打勾应跟着切到暖纸');
      assert.strictEqual(r.greenBg, 'rgb(233, 242, 231)', `护眼绿底色不对：${r.greenBg}`);
      assert.strictEqual(r.slateBg, 'rgb(238, 241, 245)', `灰蓝底色不对：${r.slateBg}`);
      const uniq = new Set([r.lightBg, r.greenBg, r.slateBg, r.darkBg]);
      assert.strictEqual(uniq.size, 4, `四套主题的底色不该重复：${[...uniq].join(' / ')}`);
    });

    await t.test('搜索语法浮层：点一条把语法骨架写进搜索框', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const btn = document.getElementById('search-help');
        const menu = document.getElementById('search-help-menu');
        if (!menu) return { error: '没有 #search-help-menu' };
        el.search.value = '';
        btn.click();
        await wait(120);
        const opened = !menu.hidden;
        const rows = menu.querySelectorAll('[data-help]').length;
        menu.querySelector('[data-help="tag"]').click();
        await wait(120);
        const val = el.search.value;
        const closed = menu.hidden;
        el.search.value = '';
        return { opened, rows, val, closed };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.strictEqual(r.opened, true, '点 ? 应打开语法浮层');
      assert.ok(r.rows >= 5, `语法条目太少：${r.rows}`);
      assert.strictEqual(r.val, 'tag:', `点 tag 那条应写入 tag:，实际 "${r.val}"`);
      assert.strictEqual(r.closed, true, '选完应收起');
    });

    await t.test('预览图片带加载态标记，且不影响块签名（不触发整块重建）', async () => {
      const r = await evalJson(client, `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        applyMode('split');
        await wait(700);
        const imgs = Array.from(el.preview.querySelectorAll('img'));
        if (!imgs.length) return { error: '预览里没有图片' };
        const states = imgs.map((im) => im.dataset.img);
        // 关键：data-img 不能进块签名，否则每张图加载完都会让整块重建
        const sig = nodeSig(el.preview.children[0]);
        const tpl = document.createElement('template');
        tpl.innerHTML = mdToHtml(el.editor.value);
        const fresh = tpl.content.children[0];
        let same = true;
        for (let i = 0; i < Math.min(el.preview.children.length, tpl.content.children.length); i += 1) {
          if (nodeSig(el.preview.children[i]) !== nodeSig(tpl.content.children[i])) { same = false; break; }
        }
        return { states, hasFade: document.documentElement.classList.contains('nb-imgfade'), same };
      })()`);
      if (r.error) assert.fail(r.error);
      assert.ok(r.hasFade, '应挂上 nb-imgfade，骨架样式才生效');
      assert.ok(r.states.every((s) => s === 'ok' || s === 'load' || s === 'fail'),
        `图片都应有加载态标记，实际 ${r.states.join(',')}`);
      assert.ok(r.states.includes('ok'), '已加载完的图片应标 ok');
      assert.strictEqual(r.same, true, '带 data-img 的 DOM 与重新渲染结果的块签名必须一致');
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