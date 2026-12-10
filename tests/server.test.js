'use strict';

/**
 * NoteBook 服务端冒烟测试（零依赖，只用 node:test）
 *
 * 运行：node.exe --test tests\   （或双击 test.bat）
 *
 * 规矩：测试只用临时目录里的假笔记，绝不碰真实 notes\。
 * 所以必须在 require('../server.js') 之前把 NOTEBOOK_NOTES_DIR 指走。
 */

const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'notebook-test-'));
process.env.NOTEBOOK_NOTES_DIR = TMP;

const srv = require('../server.js');

const NOTES = srv.NOTES_DIR;
const TRASH = srv.TRASH_DIR;

const write = (id, text) => {
  const full = path.join(NOTES, `${id}.md`);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, 'utf8');
};
const readFile = (id) => fs.readFileSync(path.join(NOTES, `${id}.md`), 'utf8');
const exists = (id) => fs.existsSync(path.join(NOTES, `${id}.md`));

after(() => {
  try { srv.stopWatcher(); } catch { /* 没起来也无所谓 */ }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* 临时目录删不掉不影响结果 */ }
});

/* ------------------------------------------------------------------ *
 *  1. 路径与命名：不许跑出 notes\，不许奇怪名字
 * ------------------------------------------------------------------ */

test('normalizeId 拒绝越界与非法段', () => {
  assert.strictEqual(srv.normalizeId('../etc/passwd'), null);
  assert.strictEqual(srv.normalizeId('a/../b'), null);
  assert.strictEqual(srv.normalizeId('a//b'), null);
  assert.strictEqual(srv.normalizeId('.hidden'), null);
  assert.strictEqual(srv.normalizeId('a/./b'), null);
  assert.strictEqual(srv.normalizeId(''), null);
  assert.strictEqual(srv.normalizeId(null), null);
});

test('normalizeId 认中文、去多余空格、剥 .md', () => {
  assert.strictEqual(srv.normalizeId('智慧转播/激光测距判定出界'), '智慧转播/激光测距判定出界');
  assert.strictEqual(srv.normalizeId('  多余   空格  '), '多余 空格');
  assert.strictEqual(srv.normalizeId('笔记.md'), '笔记');
  assert.strictEqual(srv.normalizeId('a/b/c.md'), 'a/b/c');
});

test('notePath 永远落在 notes 目录内', () => {
  const p = srv.notePath('智慧转播/白线标定');
  assert.ok(path.resolve(p).startsWith(path.resolve(NOTES)));
  assert.ok(p.endsWith('.md'));
});

/* ------------------------------------------------------------------ *
 *  2. 附件引用：ASCII 与中文都要认，边界不能被误命中
 * ------------------------------------------------------------------ */

test('collectAssetRefs 认中文名与 ./assets 前缀', () => {
  const text = [
    '![图](assets/6c7322ad4a457eec.png)',
    '![图](./assets/说明书封面.pdf)',
    '中文前面也要认：assets/中文测试图.png',
    '不该命中：xassets/假.png',
    '不该命中（前面是字母）：myassets/假.png',
  ].join('\n');
  const used = new Map();
  srv.collectAssetRefs(text, used, 'demo');
  assert.deepStrictEqual([...used.keys()].sort(), ['6c7322ad4a457eec.png', '中文测试图.png', '说明书封面.pdf'].sort());
  assert.deepStrictEqual([...used.get('说明书封面.pdf')], ['demo']);
});

test('checkAssetName 只让改 basename，扩展名必须一致', () => {
  assert.strictEqual(srv.checkAssetName('说明书封面', '.pdf'), '说明书封面.pdf');
  assert.strictEqual(srv.checkAssetName('封面.pdf', '.pdf'), '封面.pdf');
  assert.throws(() => srv.checkAssetName('封面.png', '.pdf'), /扩展名/);
  assert.throws(() => srv.checkAssetName('a/b', '.pdf'), /不能有/);
  assert.throws(() => srv.checkAssetName('.hidden', '.pdf'), /点开头/);
  assert.throws(() => srv.checkAssetName('   ', '.pdf'), /不能为空/);
});

test('sniffAsset 挡住改后缀的可执行文件', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');
  assert.strictEqual(srv.sniffAsset('.png', png), true);
  assert.strictEqual(srv.sniffAsset('.png', exe), false);
  assert.strictEqual(srv.sniffAsset('.pdf', Buffer.from('%PDF-1.7')), true);
  assert.strictEqual(srv.sniffAsset('.pdf', Buffer.from('MZ\x90')), false);
});

/* ------------------------------------------------------------------ *
 *  3. 附件改名：正文改，回收站也改，.history 保持原样
 * ------------------------------------------------------------------ */

test('replaceAssetRefs 改正文与回收站，跳过 .history', async () => {
  write('附件测试', 'A ![x](assets/old.png) B ![y](./assets/old.png) C ![z](assets/old-2.png)');
  fs.mkdirSync(TRASH, { recursive: true });
  fs.writeFileSync(path.join(TRASH, '删掉的.md'), '![r](assets/old.png)', 'utf8');

  // 造一个 .history 快照，里面也写着旧名
  const hist = path.join(NOTES, '.history', '附件测试');
  fs.mkdirSync(hist, { recursive: true });
  const snap = path.join(hist, '2026-12-01 10-00-00.md');
  fs.writeFileSync(snap, '![h](assets/old.png)', 'utf8');

  const touched = await srv.replaceAssetRefs('old.png', '新名字.png');

  const body = readFile('附件测试');
  assert.ok(body.includes('assets/新名字.png'));
  assert.ok(body.includes('./assets/新名字.png'));
  assert.ok(!body.includes('assets/old.png'));
  // old-2.png 不能被误伤（按名字整段匹配）
  assert.ok(body.includes('assets/old-2.png'));

  assert.ok(fs.readFileSync(path.join(TRASH, '删掉的.md'), 'utf8').includes('assets/新名字.png'));
  // 快照有意保持原样
  assert.strictEqual(fs.readFileSync(snap, 'utf8'), '![h](assets/old.png)');
  assert.ok(touched.includes('附件测试'));
});

/* ------------------------------------------------------------------ *
 *  4. 双链：改名 / 移动 / 分类改名 都要跟着改
 * ------------------------------------------------------------------ */

test('笔记改名：完整 id 与唯一短名一起改', async () => {
  write('分类甲/老名字', '# 老名字\n正文');
  write('引用者', '看 [[分类甲/老名字]] 和 [[老名字]]，别的 [[无关]] 不动');

  const out = await srv.renameNote('分类甲/老名字', '分类甲/新名字');
  assert.strictEqual(out.id, '分类甲/新名字');
  assert.strictEqual(out.links, 2);
  assert.ok(exists('分类甲/新名字'));
  assert.ok(!exists('分类甲/老名字'));

  const body = readFile('引用者');
  assert.ok(body.includes('[[分类甲/新名字]]'));
  assert.ok(body.includes('[[新名字]]'));
  assert.ok(!body.includes('老名字'));
  assert.ok(body.includes('[[无关]]'));
});

test('同名笔记不止一篇时，只改完整 id，不碰有歧义的短名', async () => {
  write('分类甲/同名', 'A');
  write('分类乙/同名', 'B');
  write('歧义引用', '完整：[[分类甲/同名]]；短名：[[同名]]');

  const out = await srv.renameNote('分类甲/同名', '分类甲/改过名');
  assert.strictEqual(out.links, 1, '只应改完整 id 那一处');

  const body = readFile('歧义引用');
  assert.ok(body.includes('[[分类甲/改过名]]'));
  assert.ok(body.includes('短名：[[同名]]'), '短名有歧义，必须原样保留');
});

test('移动笔记到别的分类：完整 id 跟着换，短名不用动', async () => {
  write('旧分类/搬家的小记', 'x');
  write('搬家引用', '[[旧分类/搬家的小记]] / [[搬家的小记]]');
  fs.mkdirSync(path.join(NOTES, '新分类'), { recursive: true });

  const out = await srv.moveNote('旧分类/搬家的小记', '新分类');
  assert.strictEqual(out.id, '新分类/搬家的小记');
  assert.strictEqual(out.links, 1);

  const body = readFile('搬家引用');
  assert.ok(body.includes('[[新分类/搬家的小记]]'));
  assert.ok(body.includes('[[搬家的小记]]'));
});

test('分类改名：分类下所有笔记的完整 id 一次性换掉', async () => {
  write('待改分类/一', '1');
  write('待改分类/子分类/二', '2');
  write('分类引用', '[[待改分类/一]] 与 [[待改分类/子分类/二]]');

  const out = await srv.renameFolder('待改分类', '改好的分类');
  assert.strictEqual(out.path, '改好的分类');
  assert.strictEqual(out.links, 2);

  const body = readFile('分类引用');
  assert.ok(body.includes('[[改好的分类/一]]'));
  assert.ok(body.includes('[[改好的分类/子分类/二]]'));
  assert.ok(exists('改好的分类/子分类/二'));
});

test('双链改写不碰 .history 快照', async () => {
  write('有快照的笔记', 'v1');
  const hist = path.join(NOTES, '.history', '有快照的笔记');
  fs.mkdirSync(hist, { recursive: true });
  const snap = path.join(hist, '2026-12-01 11-00-00.md');
  fs.writeFileSync(snap, '[[有快照的笔记]]', 'utf8');

  await srv.renameNote('有快照的笔记', '改过名有快照');
  assert.strictEqual(fs.readFileSync(snap, 'utf8'), '[[有快照的笔记]]');
});

/* ------------------------------------------------------------------ *
 *  5. 其余纯函数
 * ------------------------------------------------------------------ */

test('extractTags 忽略代码块与行首标题井号', () => {
  const text = [
    '# 这是标题',
    '正文带 #工作/项目 和 #调试',
    '```',
    '#代码里的不是标签',
    '```',
    '行内 `#也不是` 不算，abc#tag 也不算',
  ].join('\n');
  assert.deepStrictEqual(srv.extractTags(text), ['工作/项目', '调试']);
});

test('makePreview 去掉图片/代码块，只留文字', () => {
  const p = srv.makePreview('# 标题\n\n![图](assets/a.png)\n\n```js\nconst a=1;\n```\n\n真正的正文');
  assert.ok(!p.includes('assets/a.png'));
  assert.ok(!p.includes('const'));
  assert.ok(p.includes('真正的正文'));
});

test('buildZip 产出合法 zip（本地文件头 + 中央目录）', () => {
  const entries = [
    { name: 'notes/甲.md', data: Buffer.from('# 甲', 'utf8') },
    { name: 'notes/assets/a.txt', data: Buffer.from('hello', 'utf8') },
  ];
  const zip = srv.buildZip(entries);
  assert.ok(Buffer.isBuffer(zip));
  assert.deepStrictEqual([...zip.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  // 结束记录里应写着条目数 = 2
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd > 0);
  assert.strictEqual(zip.readUInt16LE(eocd + 10), 2);
  assert.ok(zip.includes(Buffer.from('notes/甲.md', 'utf8')));
});

/* ------------------------------------------------------------------ *
 *  实时推送：fs.watch 抓到外部改动 → 通过 SSE 推给页面
 * ------------------------------------------------------------------ */

test('watch 文件名 → 笔记 id，隐藏目录与 assets 不算', () => {
  assert.strictEqual(srv.noteIdFromWatchName('甲.md'), '甲');
  assert.strictEqual(srv.noteIdFromWatchName('分类\\乙.md'), '分类/乙');
  assert.strictEqual(srv.noteIdFromWatchName('.history\\甲.md'), null);
  assert.strictEqual(srv.noteIdFromWatchName('.trash\\甲.md'), null);
  assert.strictEqual(srv.noteIdFromWatchName('assets\\图.png'), null);
  assert.strictEqual(srv.noteIdFromWatchName('assets\\说明.md'), null);
  assert.strictEqual(srv.noteIdFromWatchName('甲.txt'), null);
});

test('外部改动能通过 /api/events 推出来', async () => {
  srv.startWatcher();
  const server = srv.httpServer.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  let req;
  try {
    const payload = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('4 秒内没收到 SSE 事件')), 4000);
      req = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
        assert.strictEqual(res.statusCode, 200);
        assert.match(String(res.headers['content-type']), /text\/event-stream/);
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          const line = buf.split('\n').find((l) => l.startsWith('data: ') && l.includes('"fs"'));
          if (!line) return;
          clearTimeout(timer);
          resolve(JSON.parse(line.slice(6)));
        });
      });
      req.on('error', (err) => { clearTimeout(timer); reject(err); });
      // fs.watch 起来需要一点时间，等 500 ms 再写文件，模拟「别的程序改了笔记」
      setTimeout(() => write('推送测试', '# 外部写入'), 500);
    });
    assert.deepStrictEqual(payload.ids, ['推送测试']);
    assert.strictEqual(typeof payload.at, 'number');
  } finally {
    if (req) req.destroy();
    await new Promise((r) => server.close(r));
  }
});

/* ------------------------------------------------------------------ *
 *  批量加标签
 * ------------------------------------------------------------------ */

function postJson(port, path, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1',
      port,
      path,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch { resolve({ status: res.statusCode, body: buf }); }
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}

test('批量加标签：追加到末尾、已带的跳过、非法标签拒绝', async () => {
  write('标签甲', '# 标签甲\n\n正文甲');
  write('标签乙', '# 标签乙\n\n正文乙 #工作');
  const server = srv.httpServer.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const out = await postJson(port, '/api/notes/tag', { ids: ['标签甲', '标签乙'], tag: '工作' });
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.ok, 1);
    assert.strictEqual(out.body.skipped, 1);
    assert.deepStrictEqual(out.body.changed, ['标签甲']);
    assert.ok(readFile('标签甲').trimEnd().endsWith('#工作'));
    assert.ok(readFile('标签乙').includes('正文乙 #工作'));
    assert.strictEqual((readFile('标签乙').match(/#工作/g) || []).length, 1);

    // 标签里带空格 / # / | 一律拒绝，魔鬼细节：别把整行正文写坏
    for (const bad of ['有 空格', 'a#b', 'a|b', '   ']) {
      const r = await postJson(port, '/api/notes/tag', { ids: ['标签甲'], tag: bad });
      assert.strictEqual(r.status, 400, `应拒绝标签：${bad}`);
    }
    const noIds = await postJson(port, '/api/notes/tag', { ids: [], tag: '工作' });
    assert.strictEqual(noIds.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('/api/reveal：只认 notes 内的相对路径，dryRun 不弹窗', async () => {
  write('定位甲', '# 定位甲\n\n正文');
  const server = srv.httpServer.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const ok = await postJson(port, '/api/reveal', { path: '定位甲.md', dryRun: true });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.ok, true);
    assert.ok(ok.body.path.endsWith('定位甲.md'));
    assert.ok(path.isAbsolute(ok.body.path));

    // 穿越与绝对路径都必须挡住，否则等于给任意文件开了个定位口子
    for (const bad of ['../server.js', '../../Windows/system.ini', 'assets/../../x']) {
      const r = await postJson(port, '/api/reveal', { path: bad, dryRun: true });
      assert.strictEqual(r.status, 400, `应拒绝路径：${bad}`);
    }
    const abs = await postJson(port, '/api/reveal', { path: 'C:\\Windows\\win.ini', dryRun: true });
    assert.strictEqual(abs.status, 400);

    const missing = await postJson(port, '/api/reveal', { path: '不存在的笔记.md', dryRun: true });
    assert.strictEqual(missing.status, 404);

    const empty = await postJson(port, '/api/reveal', { path: '  ', dryRun: true });
    assert.strictEqual(empty.status, 400);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

/* ------------------------------------------------------------------ *
 *  未链接提及：提到名字但没写 [[ ]]
 * ------------------------------------------------------------------ */

test('scanMentions：只认正文里的裸提及，双链行与代码不算', async () => {
  write('提及目标笔记', '# 提及目标笔记\n\n正文\n');
  write('提及来源', [
    '# 提及来源',
    '',
    '这里提到提及目标笔记但没写链接',
    '',
    '这里 [[提及目标笔记]] 已经链上了',
    '',
    '```js',
    '// 代码块里的提及目标笔记不算',
    '```',
    '',
    '行内代码 `提及目标笔记` 也不算',
    '',
  ].join('\n'));

  const mentions = await srv.scanMentions('提及目标笔记');
  assert.strictEqual(mentions.count, 1);
  assert.strictEqual(mentions.items[0].id, '提及来源');
  assert.strictEqual(mentions.items[0].line, 2);
  // index 要指向原行里名字的起点，前端靠它把这一处包成 [[...]]
  assert.strictEqual(mentions.items[0].index, 4);

  // 同一行里写成双链的归反向链接，不该重复出现在提及里
  const back = await srv.scanBacklinks('提及目标笔记');
  assert.strictEqual(back.count, 1);
  assert.strictEqual(back.items[0].line, 4);
});

/* ------------------------------------------------------------------ *
 *  孤立笔记：按「有链接 / 有标签」分桶
 * ------------------------------------------------------------------ */

test('scanOrphanNotes：完全孤立 / 只缺链接 / 只缺标签 各归各桶', async () => {
  write('孤岛笔记丙', '# 孤岛笔记丙\n\n什么都没有\n');
  write('有标签笔记丁', '# 有标签笔记丁\n\n正文 #孤测标签\n');
  write('有链接笔记戊', '# 有链接笔记戊\n\n见 [[标签甲]]\n');

  const data = await srv.scanOrphanNotes();
  const ids = (key) => data[key].map((n) => n.id);

  assert.ok(ids('isolated').includes('孤岛笔记丙'));
  assert.ok(ids('noLink').includes('有标签笔记丁'), '有标签没链接应落在 noLink');
  assert.ok(ids('noTag').includes('有链接笔记戊'), '有链接没标签应落在 noTag');
  assert.ok(!ids('noTag').includes('有标签笔记丁'), '有标签的不该算缺标签');
  assert.strictEqual(data.counts.isolated, data.isolated.length);
  assert.ok(data.total >= 3);
});

test('GET /api/notes/orphans 与 /api/backlinks.mentions 都通', async () => {
  write('接口目标笔记', '# 接口目标笔记\n\n正文\n');
  write('接口来源笔记', '# 接口来源笔记\n\n顺手提到接口目标笔记\n');
  const server = srv.httpServer.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const orphans = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/notes/orphans' }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { buf += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf) }));
      }).on('error', reject);
    });
    assert.strictEqual(orphans.status, 200);
    assert.strictEqual(typeof orphans.body.counts.isolated, 'number');
    assert.ok(Array.isArray(orphans.body.noTag));

    const back = await new Promise((resolve, reject) => {
      http.get({
        host: '127.0.0.1',
        port,
        path: `/api/backlinks?id=${encodeURIComponent('接口目标笔记')}`,
      }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { buf += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf) }));
      }).on('error', reject);
    });
    assert.strictEqual(back.status, 200);
    assert.strictEqual(back.body.count, 0);
    assert.strictEqual(back.body.mentions.count, 1);
    assert.strictEqual(back.body.mentions.items[0].id, '接口来源笔记');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
