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

/* ------------------------------------------------------------------ *
 *  附件图片尺寸（预览 <img> 的 width/height 来源）
 * ------------------------------------------------------------------ */

/** 造一个只有文件头、没有像素数据的假 PNG：签名 + IHDR（我们只读宽高） */
function fakePng(w, h) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16);
  buf.writeUInt32BE(h, 20);
  return buf;
}

test('imageDimsFromBuffer 认得 PNG / GIF / WebP 的宽高', () => {
  assert.deepStrictEqual(srv.imageDimsFromBuffer(fakePng(320, 240)), { w: 320, h: 240 });

  const gif = Buffer.alloc(20);
  gif.write('GIF89a', 0, 'ascii');
  gif.writeUInt16LE(64, 6);
  gif.writeUInt16LE(32, 8);
  assert.deepStrictEqual(srv.imageDimsFromBuffer(gif), { w: 64, h: 32 });

  // VP8X：24 位小端存「宽-1 / 高-1」
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8X', 12, 'ascii');
  webp.writeUIntLE(799, 24, 3);
  webp.writeUIntLE(599, 27, 3);
  assert.deepStrictEqual(srv.imageDimsFromBuffer(webp), { w: 800, h: 600 });

  assert.strictEqual(srv.imageDimsFromBuffer(Buffer.from('not an image at all!')), null);
});

test('imageDimsFromSvg 认 width/height，也认 viewBox', () => {
  assert.deepStrictEqual(srv.imageDimsFromSvg('<svg width="120" height="60"></svg>'), { w: 120, h: 60 });
  assert.deepStrictEqual(srv.imageDimsFromSvg('<svg viewBox="0 0 300 150"></svg>'), { w: 300, h: 150 });
  assert.strictEqual(srv.imageDimsFromSvg('<svg></svg>'), null);
});

test('/api/assets/meta 返回 assets 里图片的真实尺寸', async () => {
  const assetsDir = path.join(NOTES, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(path.join(assetsDir, '尺寸测试.png'), fakePng(320, 240));
  fs.writeFileSync(path.join(assetsDir, '尺寸测试.svg'), '<svg viewBox="0 0 300 150"></svg>');
  fs.writeFileSync(path.join(assetsDir, '尺寸测试.txt'), 'hello');

  const server = srv.httpServer.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const meta = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/api/assets/meta' }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { buf += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf) }));
      }).on('error', reject);
    });
    assert.strictEqual(meta.status, 200);
    assert.deepStrictEqual(meta.body['尺寸测试.png'], [320, 240]);
    assert.deepStrictEqual(meta.body['尺寸测试.svg'], [300, 150]);
    assert.ok(!('尺寸测试.txt' in meta.body), '非图片不该出现在尺寸表里');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

/* ------------------------------------------------------------------ *
 *  历史版本：全库 LRU 上限
 * ------------------------------------------------------------------ */

test('pruneHistoryGlobal 未超上限不动版本，超上限按最老优先删', async () => {
  const hdir = path.join(NOTES, '.history', '历史上限测试');
  fs.mkdirSync(hdir, { recursive: true });
  for (let i = 1; i <= 5; i += 1) {
    const full = path.join(hdir, `v${i}.md`);
    fs.writeFileSync(full, `第 ${i} 版`, 'utf8');
    // 明确拉开 mtime，保证「最老先删」的判定稳定（只靠写入顺序不可靠）
    const t = new Date(Date.now() - (10 - i) * 60000);
    fs.utimesSync(full, t, t);
  }

  const keep = await srv.pruneHistoryGlobal({ force: true, maxFiles: 100000, maxBytes: 10 * 1024 * 1024 * 1024 });
  assert.strictEqual(keep.removed, 0, '没超上限不该删任何版本');
  assert.strictEqual(fs.readdirSync(hdir).length, 5);

  // 上限按「全库总文件数」算，所以先量出当前总数，再只压掉两个槽位。
  // 上面这 5 个版本故意做成最老的（mtime 往前推了 5~9 分钟），LRU 一定先删它们。
  const trimmed = await srv.pruneHistoryGlobal({ force: true, maxFiles: keep.files - 2, maxBytes: 10 * 1024 * 1024 * 1024 });
  assert.strictEqual(trimmed.removed, 2, `应删掉 2 个最老的版本，实际 ${trimmed.removed}`);
  const left = fs.readdirSync(hdir).sort();
  assert.deepStrictEqual(left, ['v3.md', 'v4.md', 'v5.md'], '最老的两版应被删掉，其余原样留着');

  fs.rmSync(hdir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ *
 *  搜索语法：tag: / path: / title: / before: / after: / "短语" / -排除
 * ------------------------------------------------------------------ */

test('parseSearchQuery 拆分自由词、短语、过滤项与排除项', () => {
  const p = srv.parseSearchQuery('云台 tag:工作/项目 -tag:日记 path:智慧 "精确 短语" -排除词 before:2026-12');
  assert.deepStrictEqual(p.text, ['云台']);
  assert.deepStrictEqual(p.tags, ['工作/项目']);
  assert.deepStrictEqual(p.negTags, ['日记']);
  assert.deepStrictEqual(p.paths, ['智慧']);
  assert.deepStrictEqual(p.phrases, ['精确 短语']);
  assert.deepStrictEqual(p.negText, ['排除词']);
  assert.strictEqual(p.before, new Date(2026, 11, 1).getTime());
  assert.strictEqual(p.after, null);
  // 大写键名与 in: 别名
  const q = srv.parseSearchQuery('IN:分类 TAG:读书');
  assert.deepStrictEqual(q.paths, ['分类']);
  assert.deepStrictEqual(q.tags, ['读书']);
});

test('parseTimeBoundary 按年 / 月 / 日取边界', () => {
  assert.strictEqual(srv.parseTimeBoundary('2026', false), new Date(2026, 0, 1).getTime());
  assert.strictEqual(srv.parseTimeBoundary('2026-12', false), new Date(2026, 11, 1).getTime());
  assert.strictEqual(srv.parseTimeBoundary('2026-12-16', false), new Date(2026, 11, 16).getTime());
  assert.strictEqual(srv.parseTimeBoundary('2026-12', true), new Date(2027, 0, 1).getTime());
  assert.strictEqual(srv.parseTimeBoundary('2026-12-16', true), new Date(2026, 11, 17).getTime());
  assert.strictEqual(srv.parseTimeBoundary('13月', false), null);
});

test('searchNotes 支持标签 / 路径 / 时间 / 短语 / 排除', async () => {
  write('搜索甲', '# 搜索甲\n\n云台跟随速度 hello world #工作/项目\n');
  write('搜索乙', '# 搜索乙\n\n云台跟随速度 hello  world #日记\n');
  write('搜索丙', '# 搜索丙\n\n完全无关的内容\n');
  write('测试分类/深层笔记丁', '# 深层笔记丁\n\n云台跟随速度\n');

  // 结果排序受 hits / mtime 影响，断言一律按名字排序后再比
  const ids = async (q) => (await srv.searchNotes(q)).items.map((n) => n.id).sort();

  // 自由词多词 AND
  const all = await ids('云台 跟随');
  assert.ok(all.includes('搜索甲') && all.includes('搜索乙') && all.includes('测试分类/深层笔记丁'));
  assert.ok(!all.includes('搜索丙'));

  // 标签：分层标签也能被上层命中；-tag 排除
  assert.deepStrictEqual(await ids('云台 tag:工作'), ['搜索甲']);
  assert.deepStrictEqual(await ids('云台 -tag:日记'), ['搜索甲', '测试分类/深层笔记丁']);

  // 路径过滤 + 纯过滤查询（没有自由词，片段取正文首行）
  assert.deepStrictEqual(await ids('path:测试分类'), ['测试分类/深层笔记丁']);
  const onlyTag = await srv.searchNotes('tag:工作/项目');
  assert.deepStrictEqual(onlyTag.items.map((n) => n.id), ['搜索甲']);
  assert.strictEqual(onlyTag.items[0].hits, 1);
  assert.ok(onlyTag.items[0].snippet.length > 0);

  // 短语：整串匹配（两个空格的不算）
  assert.deepStrictEqual(await ids('"hello world"'), ['搜索甲']);
  assert.deepStrictEqual(await ids('"hello  world"'), ['搜索乙']);

  // 排除词
  assert.deepStrictEqual(await ids('云台 -速度'), []);
  assert.deepStrictEqual(await ids('云台 -工作'), ['搜索乙', '测试分类/深层笔记丁']);

  // 时间：把「搜索乙」改成 2020 年的旧文件，before / after 应把它切开
  const old = new Date(2020, 0, 2, 3, 4, 5);
  fs.utimesSync(path.join(NOTES, '搜索乙.md'), old, old);
  assert.deepStrictEqual(await ids('云台 before:2021'), ['搜索乙']);
  assert.deepStrictEqual(await ids('云台 after:2021'), ['搜索甲', '测试分类/深层笔记丁']);
  assert.deepStrictEqual(await ids('云台 date:2020-01'), ['搜索乙']);
  assert.deepStrictEqual(await ids('云台 date:2026-12'), await ids('云台 after:2021'));

  // 返回体带 parsed，供前端画条件标签
  const res = await srv.searchNotes('云台 tag:工作');
  assert.deepStrictEqual(res.parsed.tags, ['工作']);
  assert.deepStrictEqual(res.parsed.terms, ['云台']);
});

/* ------------------------------------------------------------------ *
 *  搜索语法（第二批）：has:image / todo:open|done / link:名字 / orphan:
 * ------------------------------------------------------------------ */

test('parseSearchQuery 认 has / todo / link / orphan 四个新键', () => {
  const p = srv.parseSearchQuery('has:image todo:open link:跟球 orphan:');
  assert.strictEqual(p.hasImage, true);
  assert.strictEqual(p.todo, 'open');
  assert.deepStrictEqual(p.links, ['跟球']);
  assert.strictEqual(p.orphan, true);
  // 冒号后面留空：orphan 当 true，其余键忽略（不报错、也不当成自由词）
  const q = srv.parseSearchQuery('orphan: has: todo: link:');
  assert.strictEqual(q.orphan, true);
  assert.strictEqual(q.hasImage, false);
  assert.strictEqual(q.todo, '');
  assert.deepStrictEqual(q.links, []);
  assert.deepStrictEqual(q.text, []);
  // 别名与中文
  assert.strictEqual(srv.parseSearchQuery('todo:done').todo, 'done');
  assert.strictEqual(srv.parseSearchQuery('todo:未完成').todo, 'open');
  assert.strictEqual(srv.parseSearchQuery('has:图片').hasImage, true);
  // -orphan: 表示反过来（只要有出链的）
  assert.strictEqual(srv.parseSearchQuery('-orphan:').orphan, false);
});

test('wikiTarget 把 [[笔记#小节]] 的锚点摘掉', () => {
  assert.strictEqual(srv.wikiTarget('跟球速度#第三节'), '跟球速度');
  assert.strictEqual(srv.wikiTarget('智慧转播/跟球速度#a b'), '智慧转播/跟球速度');
  assert.strictEqual(srv.wikiTarget('#本篇内标题'), '');
  assert.strictEqual(srv.wikiTarget('  纯笔记名  '), '纯笔记名');
});

test('searchNotes 支持 has:image / todo / link / orphan', async () => {
  // 放进独立分类，免得被前面测试留在临时目录里的笔记干扰（`path:` 再兜一层）
  write('过滤库/甲', '# 过滤甲\n\n有图：![示意图](assets/a.png)\n\n- [ ] 还没做\n');
  write('过滤库/乙', '# 过滤乙\n\n- [x] 做完了\n- [x] 也做完了\n\n链接到 [[过滤库/甲#有图]]\n');
  write('过滤库/丙', '# 过滤丙\n\n干净的段落，没有图也没有清单，也没链接\n');
  write('过滤库/丁', '# 过滤丁\n\n- [ ] 待办一半 [[过滤库/丙]]\n![x](assets/b.png)\n');

  const ids = async (q) => (await srv.searchNotes(`path:过滤库 ${q}`)).items.map((n) => n.id).sort();

  assert.deepStrictEqual(await ids('has:image'), ['过滤库/丁', '过滤库/甲']);
  assert.deepStrictEqual(await ids('todo:open'), ['过滤库/丁', '过滤库/甲']);
  assert.deepStrictEqual(await ids('todo:done'), ['过滤库/乙']);
  assert.deepStrictEqual(await ids('todo:any'), ['过滤库/丁', '过滤库/乙', '过滤库/甲']);
  // link: 认锚点（过滤乙 里写的是 [[过滤库/甲#有图]]）
  assert.deepStrictEqual(await ids('link:过滤库/甲'), ['过滤库/乙']);
  assert.deepStrictEqual(await ids('link:过滤库'), ['过滤库/丁', '过滤库/乙']);
  // orphan: 没有任何出链的
  assert.deepStrictEqual(await ids('orphan:'), ['过滤库/丙', '过滤库/甲']);
  // 和自由词混用
  assert.deepStrictEqual(await ids('有图 has:image'), ['过滤库/甲']);
  // 围栏代码块里的 [[ ]] 不算出链
  write('过滤库/戊', '# 过滤戊\n\n```\n[[过滤库/甲]]\n```\n');
  assert.ok((await ids('orphan:')).includes('过滤库/戊'));

  const res = await srv.searchNotes('has:image path:过滤库');
  assert.strictEqual(res.parsed.hasImage, true);
});

test('反向链接：[[目标#小节]] 也算引用到目标', async () => {
  write('引用方', '# 引用方\n\n见 [[被引用#第二节]]\n');
  write('被引用', '# 被引用\n\n## 第二节\n\n正文\n');
  const back = await srv.scanBacklinks('被引用');
  assert.ok(back.items.some((it) => it.id === '引用方'), '带锚点的双链应计入反向链接');
});

test('改名同步双链：[[老名#小节]] 保留锚点', async () => {
  write('甲笔记', '# 甲笔记\n\n见 [[乙笔记#第三节]] 和 [[乙笔记]]\n');
  write('乙笔记', '# 乙笔记\n\n## 第三节\n');
  await srv.applyWikiRules([['乙笔记', '丙笔记']]);
  const text = readFile('甲笔记');
  assert.ok(text.includes('[[丙笔记#第三节]]'), `锚点应保留，实际：${text}`);
  assert.ok(text.includes('[[丙笔记]]'));
});

/* ------------------------------------------------------------------ *
 *  导入备份 zip（还原）
 * ------------------------------------------------------------------ */

/** 造一个 DEFLATE 压缩的 zip（只为验证解包路径；本程序自己不检查 CRC） */
function makeDeflateZip(files) {
  const zlib = require('node:zlib');
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.data);
    const comp = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, comp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    centrals.push(cd, name);
    offset += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

test('导入备份：能解 DEFLATE 压缩的 zip（资源管理器重新压过的也能认）', async () => {
  const zip = makeDeflateZip([
    { name: 'notes/解压库/甲.md', data: '# 甲\n\n正文甲\n' },
    { name: 'notes/解压库/乙.md', data: '# 乙\n\n正文乙\n' },
  ]);
  const res = await srv.restoreBackupZip(zip, { mode: 'skip' });
  assert.strictEqual(res.notes.added, 2);
  assert.strictEqual(readFile('解压库/甲'), '# 甲\n\n正文甲\n');
  assert.strictEqual(readFile('解压库/乙'), '# 乙\n\n正文乙\n');
});

test('导入备份：同名笔记三种策略（跳过 / 保留两份 / 覆盖进历史）', async () => {
  write('冲突库/同名', '# 旧内容\n\n磁盘上的版本\n');
  const zip = Buffer.from(srv.buildZip([
    { name: 'notes/冲突库/同名.md', data: Buffer.from('# 新内容\n\n备份里的版本\n') },
    { name: 'notes/冲突库/全新.md', data: Buffer.from('# 全新\n') },
  ]));

  const dry = await srv.restoreBackupZip(zip, { mode: 'skip', dry: true });
  assert.strictEqual(dry.notes.added, 1);
  assert.strictEqual(dry.notes.skipped, 1);
  assert.deepStrictEqual(dry.conflicts, ['冲突库/同名']);
  assert.strictEqual(exists('冲突库/全新'), false, 'dry 不应落盘');

  const skipped = await srv.restoreBackupZip(zip, { mode: 'skip' });
  assert.strictEqual(skipped.notes.added, 1);
  assert.strictEqual(readFile('冲突库/同名'), '# 旧内容\n\n磁盘上的版本\n');
  assert.ok(exists('冲突库/全新'));

  const renamed = await srv.restoreBackupZip(zip, { mode: 'rename' });
  assert.strictEqual(renamed.notes.renamed, 2, '同名 + 上一步刚导入的「全新」都算已存在');
  assert.strictEqual(readFile('冲突库/同名（导入）'), '# 新内容\n\n备份里的版本\n');
  assert.strictEqual(readFile('冲突库/同名'), '# 旧内容\n\n磁盘上的版本\n', '原名不能被改动');
  const again = await srv.restoreBackupZip(zip, { mode: 'rename' });
  assert.strictEqual(again.notes.renamed, 2);
  assert.ok(exists('冲突库/同名（导入2）'), '第二次导入应顺延到下个后缀');

  const over = await srv.restoreBackupZip(zip, { mode: 'overwrite' });
  assert.strictEqual(over.notes.overwritten, 2);
  assert.strictEqual(readFile('冲突库/同名'), '# 新内容\n\n备份里的版本\n');
  const histDir = path.join(NOTES, '.history', '冲突库_同名');
  const hist = fs.existsSync(histDir) ? fs.readdirSync(histDir) : [];
  assert.ok(hist.length >= 1, '覆盖前应留一份历史版本');
});

test('导入备份：附件按内容去重、越界路径一律不落盘', async () => {
  write('附件库/图', '# 图\n\n![x](assets/abc.png)\n');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
  const zip = Buffer.from(srv.buildZip([
    { name: 'notes/assets/abc.png', data: png },
    { name: 'notes/../../逃逸.md', data: Buffer.from('# 逃逸\n') },
    { name: 'notes/../逃逸2.md', data: Buffer.from('# 逃逸2\n') },
    { name: 'manifest.json', data: Buffer.from('{"noteCount":1}') },
  ]));
  const res = await srv.restoreBackupZip(zip, { mode: 'skip' });
  assert.strictEqual(res.assets.added, 1);
  assert.ok(fs.existsSync(path.join(srv.ASSETS_DIR, 'abc.png')));
  assert.strictEqual(exists('逃逸'), false);
  assert.strictEqual(exists('逃逸2'), false);
  assert.strictEqual(fs.existsSync(path.join(NOTES, '..', '逃逸.md')), false);

  const same = await srv.restoreBackupZip(zip, { mode: 'skip' });
  assert.strictEqual(same.assets.added, 0);
  assert.strictEqual(same.assets.skipped, 1, '内容相同的附件应跳过');
});

test('导入备份：不是 zip 的文件给出明确报错', async () => {
  await assert.rejects(() => srv.restoreBackupZip(Buffer.from('hello world'), {}), /不是有效的 zip/);
});
