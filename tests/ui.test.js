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
    '## 长段落',
    '',
    '前面这句话用来测试选中之后的浮动工具条会不会挡住正文，选中范围从这一行开始算。',
    '这一行是第二行，跨行选择的时候也在测试范围内。',
    '',
  ].join('\r\n'),
  '第二篇.md': ['# 第二篇', '', '用来验证侧栏有多条记录。', ''].join('\r\n'),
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
    fs.writeFileSync(path.join(notesDir, name), body, 'utf8');
  }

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