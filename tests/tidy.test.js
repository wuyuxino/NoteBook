'use strict';

/**
 * 优化排版（public/js/12-tidy.js 里的 tidyMarkdown）单元测试
 *
 * 为什么单独一个文件：这是纯函数，不需要起服务也不需要浏览器；
 * 排版规则最容易「改一个规则，顺手弄坏代码块」，所以每条规则都配一个反例。
 *
 * 跑法：node.exe --test tests\tidy.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/**
 * 12-tidy.js 是浏览器经典脚本：顶层直接摸 localStorage / document。
 * 这里用 new Function 把它裹成函数体，传一套假环境，末尾把纯函数取出来。
 */
function loadTidy() {
  const code = fs.readFileSync(path.join(ROOT, 'public/js/12-tidy.js'), 'utf8');
  const fakeDoc = {
    getElementById: () => null,
    addEventListener: () => {},
    createElement: () => ({ style: {}, appendChild() {}, setAttribute() {} }),
  };
  const fn = new Function(
    'localStorage', 'document', 'state', 'el',
    'toast', 'applyMode', 'replaceEditorText', 'markEdited', 'setStatus',
    `${code}\n;return { tidyMarkdown, tidyDiffWindow };`,
  );
  return fn(
    { getItem: () => null, setItem: () => {} },
    fakeDoc,
    { currentId: null },
    { editor: { value: '' } },
    () => {}, () => {}, () => {}, () => {}, () => {},
  );
}

const { tidyMarkdown } = loadTidy();
const run = (src, opts) => tidyMarkdown(src, opts).text;

test('中英文之间补空格', () => {
  assert.strictEqual(run('用AMD 9800X3D跑PID'), '用 AMD 9800X3D 跑 PID\n');
  // 已经是空格的不要变成两个
  assert.strictEqual(run('用 AMD 跑'), '用 AMD 跑\n');
});

test('代码块 / 行内代码 / 链接地址原样保留', () => {
  const fenced = '```bash\n用AMD跑\n```\n';
  assert.strictEqual(run(fenced), fenced);
  assert.strictEqual(run('`用AMD`'), '`用AMD`\n');
  assert.strictEqual(run('[点这里](http://a.com/用A?x=1)'), '[点这里](http://a.com/用A?x=1)\n');
  assert.strictEqual(run('见 http://a.com/用A 页面'), '见 http://a.com/用A 页面\n');
});

test('front-matter 里一个字都不改', () => {
  const src = '---\ntitle:压测,记录\n---\n\n正文用AMD\n';
  const out = run(src);
  assert.ok(out.startsWith('---\ntitle:压测,记录\n---\n'));
  assert.ok(out.includes('正文用 AMD'));
});

test('行尾空白清掉，但「行尾两个空格 = 换行」保留', () => {
  assert.strictEqual(run('foo   \nbar\t\n'), 'foo\nbar\n');
  assert.strictEqual(run('第一行  \n第二行\n'), '第一行  \n第二行\n');
});

test('连续空行压成一行，结尾只留一个换行', () => {
  assert.strictEqual(run('a\n\n\n\nb'), 'a\n\nb\n');
  assert.strictEqual(run('a\n\n\n'), 'a\n');
  assert.strictEqual(run('abc'), 'abc\n');
});

test('列表符号统一成 - ，分隔线不动', () => {
  assert.strictEqual(run('* 甲\n+ 乙\n- 丙\n'), '- 甲\n- 乙\n- 丙\n');
  assert.strictEqual(run('***\n'), '***\n');
  assert.strictEqual(run('---\n'), '---\n');
  // 强调语法不是列表
  assert.strictEqual(run('*斜体*\n'), '*斜体*\n');
});

test('列表 / 引用标记后补空格，有序列表不动数字', () => {
  assert.strictEqual(run('-条目'), '- 条目\n');
  assert.strictEqual(run('1.条目'), '1. 条目\n');
  assert.strictEqual(run('>引用'), '> 引用\n');
  assert.strictEqual(run('>>嵌套'), '> > 嵌套\n');
});

test('标题层级不跳级，正文段落会打断层级链', () => {
  assert.strictEqual(run('# 一级\n\n### 三级\n'), '# 一级\n\n## 三级\n');
  // 前面是正文，跳到 ## 是合法的
  assert.strictEqual(run('正文\n\n### 小标题\n'), '正文\n\n### 小标题\n');
  // 标签行不是标题
  assert.strictEqual(run('#工作/项目\n'), '#工作/项目\n');
});

test('中文里的半角标点改全角，英文语境不动', () => {
  assert.strictEqual(run('你好,世界;结束了?'), '你好，世界；结束了？\n');
  // 中文后面的逗号即便接英文也是全角（标点归标点，空格归空格）
  assert.strictEqual(run('中文,english'), '中文，english\n');
  // 纯英文 / 数字里的半角标点不动
  assert.strictEqual(run('1,000 items'), '1,000 items\n');
});

test('全角空格与不间断空格改半角', () => {
  assert.strictEqual(run('甲\u3000乙'), '甲 乙\n');
  assert.strictEqual(run('甲\u00a0乙'), '甲 乙\n');
});

test('每条规则都能单独关掉', () => {
  const src = '* 甲;乙\n\n\n\n丙   \n';
  const out = tidyMarkdown(src, { list: false, punct: false, blank: false, trail: false }).text;
  assert.ok(out.includes('* 甲;乙'));
  assert.ok(out.includes('\n\n\n'));
  assert.ok(out.includes('丙   '));
});

test('输出是幂等的：跑第二遍没有任何改动', () => {
  const src = '##标题\n*甲AMDb\n\n\n\n用AMD 9800X3D跑PID,很快  \n>引用\n```\n用AMD\n```\n';
  const first = tidyMarkdown(src);
  assert.ok(first.changes.length > 0);
  const second = tidyMarkdown(first.text);
  assert.deepStrictEqual(second.changes, []);
  assert.strictEqual(second.text, first.text);
});

test('changes 里每行带行号与规则名，供 diff 面板展示', () => {
  const { changes } = tidyMarkdown('用AMD\n\n\n\nb\n');
  const lines = changes.map((c) => c.line);
  assert.ok(lines.includes(1));
  assert.strictEqual(changes[0].kinds.join(','), '空格 / 标点');
  assert.ok(changes.some((c) => c.blankCol), '多余空行要标成一整行删除');
});