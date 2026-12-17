/* NoteBook 前端｜一键优化排版
 * 思路和 08-tools.js 的两个写作小工具不同：这里先把整篇「改前 / 改后」算出来，
 * 逐行列出将发生什么，用户确认后才写回编辑器（Ctrl+Z 可整体撤销）。
 * 原则：只做可逆、语义不变的规整，绝不重排段落、不碰代码块里的内容。
 */

'use strict';

const TIDY_LS_KEY = 'nb.tidyRules';

const TIDY_RULE_DEFS = [
  { key: 'pangu', label: '中英文之间补空格' },
  { key: 'punct', label: '中文里的半角标点改全角' },
  { key: 'fullspace', label: '全角空格改半角' },
  { key: 'trail', label: '去掉行尾多余空白' },
  { key: 'blank', label: '连续空行压成一行' },
  { key: 'list', label: '列表符号统一成 -' },
  { key: 'mark', label: '列表 / 引用后补空格' },
  { key: 'heading', label: '标题层级不跳级' },
];

function defaultTidyRules() {
  const rules = {};
  TIDY_RULE_DEFS.forEach((r) => { rules[r.key] = true; });
  return rules;
}

function loadTidyRules() {
  const base = defaultTidyRules();
  try {
    const raw = localStorage.getItem(TIDY_LS_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return base;
    TIDY_RULE_DEFS.forEach((r) => {
      if (typeof saved[r.key] === 'boolean') base[r.key] = saved[r.key];
    });
    return base;
  } catch {
    return base;
  }
}

function saveTidyRules(rules) {
  try { localStorage.setItem(TIDY_LS_KEY, JSON.stringify(rules)); } catch { /* 忽略 */ }
}

/* ---------------- 排版算法 ---------------- */

const TIDY_CJK = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff';
const TIDY_CJK_JOIN = new RegExp(`([${TIDY_CJK}])([A-Za-z0-9])`, 'g');
const TIDY_ASCII_JOIN = new RegExp(`([A-Za-z0-9])([${TIDY_CJK}])`, 'g');
// 中文后面跟半角 , ; : ? ! —— 后面紧跟汉字 / 字母 / 空白 / 行尾都算中文语境；
// `1,000` 这种前面是数字的不受影响
const TIDY_PUNCT = new RegExp(`([\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff])([,;:?!])(?=$|[\\sA-Za-z0-9\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff])`, 'g');
const TIDY_PUNCT_MAP = { ',': '，', ';': '；', ':': '：', '?': '？', '!': '！' };

/** 代码块 / 行内代码 / 链接目标 / 裸 URL 原样保留，其余部分交给 fn（同 08-tools.js 口径） */
function tidyOutsideCode(src, fn) {
  const parts = src.split(/(```[\s\S]*?```|`[^`\n]*`|\]\([^)\n]*\)|https?:\/\/[^\s)）]+)/g);
  return parts.map((part, i) => (i % 2 === 1 ? part : fn(part))).join('');
}

/** 分隔线（--- / *** / ___）不是列表，先认出来 */
function isThematicBreak(line) {
  return /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line);
}

/**
 * 排版主函数（纯函数，方便测试）。
 * @returns {{ text: string, changes: Array<{line:number, kinds:string[], before:string, after:string, blankCol?:boolean}> }}
 */
function tidyMarkdown(src, opts) {
  const rules = Object.assign(defaultTidyRules(), opts || {});
  const lines = String(src == null ? '' : src).split('\n');
  const out = [];
  const changes = [];

  let fence = '';          // 已打开的围栏标记（``` 或 ~~~），进围栏后整行原样输出
  let frontMatter = false; // 文档开头的 --- 元信息块
  let prevHeading = 0;     // 上一个标题层级，用来判「跳级」
  let lastWasBlank = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const lineNo = i + 1;

    // front-matter：只在第 1 行开始，到下一个 --- / ... 结束
    if (i === 0 && rawLine.trim() === '---') {
      frontMatter = true;
      out.push(rawLine);
      lastWasBlank = false;
      continue;
    }
    if (frontMatter) {
      out.push(rawLine);
      if (/^(---|\.\.\.)\s*$/.test(rawLine.trim())) frontMatter = false;
      lastWasBlank = false;
      continue;
    }

    // 围栏代码块：进出都原样保留
    const fenceHit = /^\s{0,3}(`{3,}|~{3,})/.exec(rawLine);
    if (fence) {
      out.push(rawLine);
      if (fenceHit && fenceHit[1][0] === fence[0] && fenceHit[1].length >= fence.length) fence = '';
      lastWasBlank = false;
      continue;
    }
    if (fenceHit) {
      fence = fenceHit[1];
      out.push(rawLine);
      lastWasBlank = false;
      continue;
    }

    const kinds = [];
    let line = rawLine;

    // 1) 全角空格 / 不间断空格 → 半角
    if (rules.fullspace && /[\u3000\u00a0]/.test(line)) {
      const fixed = tidyOutsideCode(line, (t) => t.replace(/[\u3000\u00a0]/g, ' '));
      if (fixed !== line) { line = fixed; kinds.push('全角空格'); }
    }

    // 2) 行尾空白（保留 Markdown「行尾两个空格 = 换行」的写法）
    if (rules.trail) {
      const tail = /[ \t]+$/.exec(line);
      if (tail && tail[0] !== '  ') { line = line.slice(0, tail.index); kinds.push('行尾空白'); }
    }

    // 3) 中英文之间补空格 + 中文里的半角标点改全角
    if (rules.pangu || rules.punct) {
      const fixed = tidyOutsideCode(line, (t) => {
        let s = t;
        if (rules.punct) s = s.replace(TIDY_PUNCT, (whole, cjk, p) => cjk + TIDY_PUNCT_MAP[p]);
        if (rules.pangu) s = s.replace(TIDY_CJK_JOIN, '$1 $2').replace(TIDY_ASCII_JOIN, '$1 $2');
        return s;
      });
      if (fixed !== line) {
        if (rules.pangu && !rules.punct) kinds.push('中英空格');
        else if (!rules.pangu && rules.punct) kinds.push('标点');
        else kinds.push('空格 / 标点');
        line = fixed;
      }
    }

    // 4) 标题：层级不跳级（只动真有空格的真标题，`#标签` 不误伤）
    const hm = /^( {0,3})(#{1,6})([ \t]+)(.*)$/.exec(line);
    if (hm) {
      const level = hm[2].length;
      const text = hm[4].replace(/[ \t]+$/, '').replace(/[ \t]+#+$/, '');
      let nextLevel = level;
      if (rules.heading && prevHeading > 0 && level > prevHeading + 1) nextLevel = prevHeading + 1;
      const rebuilt = `${hm[1]}${'#'.repeat(nextLevel)} ${text}`;
      if (rebuilt !== line) {
        if (nextLevel !== level) kinds.push('标题层级');
        line = rebuilt;
      }
      prevHeading = nextLevel;
    } else if (line.trim()) {
      prevHeading = 0;   // 正文段落打断层级链，下一段标题重新起算
    }

    // 5) 列表符号统一 + 标记后补空格
    if (!isThematicBreak(line)) {
      const lm = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(\S.*)$/.exec(line);
      if (lm && rules.list && (lm[2] === '*' || lm[2] === '+')) {
        line = `${lm[1]}- ${lm[4]}`;
        kinds.push('列表符号');
      } else if (rules.mark) {
        // `-条目` / `>引用` 这种缺空格的补一个
        const noGap = /^(\s*)([-+]|\d{1,9}[.)])(?=[^\s\d])/.exec(line);
        const quoteGap = /^( {0,3})(>+)(?=[^\s>])/.exec(line);
        if (noGap) {
          line = `${noGap[1]}${noGap[2]} ${line.slice(noGap[0].length)}`;
          kinds.push('标记后空格');
        } else if (quoteGap) {
          // `>引用` → `> 引用`；`>>嵌套` → `> > 嵌套`
          line = `${quoteGap[1]}${quoteGap[2].split('').join(' ')} ${line.slice(quoteGap[0].length)}`;
          kinds.push('标记后空格');
        }
      }
    }

    // 6) 连续空行压缩
    const isBlank = line.trim() === '';
    if (isBlank && rules.blank && lastWasBlank) {
      changes.push({ line: lineNo, kinds: ['多余空行'], before: '', after: '', blankCol: true });
      continue;
    }

    if (kinds.length) changes.push({ line: lineNo, kinds, before: rawLine, after: line });
    out.push(line);
    lastWasBlank = isBlank;
  }

  // 7) 结尾：去掉多余空行，保证正好一个换行
  const raw = String(src == null ? '' : src);
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  const text = out.length ? `${out.join('\n')}\n` : '';
  if (out.length && !/\n$/.test(raw)) {
    changes.push({ line: Math.max(1, out.length), kinds: ['文件末尾换行'], before: '(结尾)', after: '⏎' });
  }

  return { text, changes };
}

/* ---------------- 弹窗 ---------------- */

function tidyDiffWindow(before, after, span) {
  const width = span || 20;
  let i = 0;
  const max = Math.min(before.length, after.length);
  while (i < max && before[i] === after[i]) i += 1;
  const lead = Math.min(i, Math.floor(width / 3));
  const from = Math.max(0, i - lead);
  const cut = (s) => (from > 0 ? '…' : '') + s.slice(from, from + width)
    + (s.length > from + width ? '…' : '');
  return { before: cut(before), after: cut(after) };
}

function renderTidyDiff(src, rules) {
  const wrap = document.getElementById('tidy-diff');
  const summary = document.getElementById('tidy-summary');
  const applyBtn = document.getElementById('tidy-apply');
  if (!wrap) return null;
  const result = tidyMarkdown(src, rules);
  const n = result.changes.length;
  wrap.textContent = '';

  if (!n) {
    const empty = document.createElement('div');
    empty.className = 'tidy-empty';
    empty.textContent = '按当前勾选的规则，这一篇已经很整齐了。';
    wrap.appendChild(empty);
    if (summary) summary.textContent = '没有需要改动的地方';
    if (applyBtn) applyBtn.disabled = true;
    return result;
  }

  const head = document.createElement('div');
  head.className = 'tidy-head';
  head.textContent = `共 ${n} 处改动（点一行跳到那一行）`;
  wrap.appendChild(head);

  result.changes.slice(0, 400).forEach((c) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'tidy-row';
    row.dataset.line = String(c.line);

    const no = document.createElement('span');
    no.className = 'tidy-no';
    no.textContent = `L${c.line}`;

    const tag = document.createElement('span');
    tag.className = 'tidy-kind';
    tag.textContent = c.kinds.join(' · ');

    const body = document.createElement('span');
    body.className = 'tidy-body';
    if (c.blankCol) {
      body.textContent = '删掉这一行空行';
      row.title = `第 ${c.line} 行：删掉这一行空行`;
    } else {
      const win = tidyDiffWindow(c.before, c.after, 18);
      const del = document.createElement('del');
      del.textContent = win.before || '␣';
      const ins = document.createElement('ins');
      ins.textContent = win.after || '␣';
      body.appendChild(del);
      body.appendChild(document.createTextNode('→'));
      body.appendChild(ins);
      row.title = `第 ${c.line} 行 · ${c.kinds.join(' · ')}\n改前：${win.before}\n改后：${win.after}`;
    }

    row.appendChild(no);
    row.appendChild(tag);
    row.appendChild(body);
    wrap.appendChild(row);
  });

  if (n > 400) {
    const more = document.createElement('div');
    more.className = 'tidy-empty';
    more.textContent = `还有 ${n - 400} 处没列出来，应用时会一并处理`;
    wrap.appendChild(more);
  }

  if (summary) {
    const words = (result.text.length - String(src).length);
    summary.textContent = `预计 ${words >= 0 ? '+' : ''}${words} 个字符`;
  }
  if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = `应用（${n} 处）`; }
  return result;
}

let tidyPending = null;   // 当前弹窗里算好的结果，应用时直接用，避免规则和文本错位

function openTidy() {
  const mask = document.getElementById('tidy');
  if (!mask) return;
  if (!state.currentId) { toast('先打开一篇笔记', true); return; }
  const src = el.editor.value;
  const rules = loadTidyRules();

  const box = document.getElementById('tidy-rules');
  box.textContent = '';
  TIDY_RULE_DEFS.forEach((def) => {
    const label = document.createElement('label');
    label.className = 'tidy-rule';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = rules[def.key] !== false;
    cb.dataset.rule = def.key;
    cb.addEventListener('change', () => {
      const next = loadTidyRules();
      next[def.key] = cb.checked;
      saveTidyRules(next);
      renderTidyDiff(el.editor.value, next);
    });
    label.appendChild(cb);
    label.appendChild(document.createTextNode(def.label));
    box.appendChild(label);
  });

  tidyPending = renderTidyDiff(src, rules);
  mask.hidden = false;
}

function closeTidy() {
  const mask = document.getElementById('tidy');
  if (mask) mask.hidden = true;
  tidyPending = null;
}

function applyTidy() {
  const id = state.currentId;
  const src = el.editor.value;
  const result = tidyMarkdown(src, loadTidyRules());
  if (!id) { closeTidy(); return; }
  if (result.text === src) { toast('没有可应用的改动'); closeTidy(); return; }
  const n = result.changes.length;
  replaceEditorText(result.text, 0, src.length, 0, 0);
  markEdited();
  closeTidy();
  toast(`排版完成：调整了 ${n} 处（Ctrl+Z 可整体撤销）`);
  setStatus(`排版：${n} 处改动`);
}

/** 点 diff 行 → 跳到编辑器对应行（编辑区不可见时先切回编辑 / 分屏模式） */
function tidyJumpToLine(lineNo) {
  const value = el.editor.value;
  const lines = value.split('\n');
  const target = Math.max(1, Math.min(lines.length, lineNo));
  let offset = 0;
  for (let i = 0; i < target - 1; i += 1) offset += lines[i].length + 1;
  const end = offset + (lines[target - 1] || '').length;
  closeTidy();
  if (el.editorArea && el.editorArea.classList.contains('mode-preview')) applyMode('split');
  el.editor.focus();
  el.editor.setSelectionRange(offset, end);
  const lineHeight = parseFloat(getComputedStyle(el.editor).lineHeight) || 22;
  el.editor.scrollTop = Math.max(0, (target - 4) * lineHeight);
  setStatus(`已定位到第 ${target} 行`);
}

/* ---------------- 事件绑定 ---------------- */

(function initTidy() {
  const mask = document.getElementById('tidy');
  if (!mask) return;
  const btn = document.getElementById('btn-tidy');
  if (btn) btn.addEventListener('click', openTidy);
  document.getElementById('tidy-cancel').addEventListener('click', closeTidy);
  document.getElementById('tidy-apply').addEventListener('click', applyTidy);
  mask.addEventListener('click', (event) => { if (event.target === mask) closeTidy(); });
  const diff = document.getElementById('tidy-diff');
  diff.addEventListener('click', (event) => {
    const row = event.target.closest('.tidy-row');
    if (row) tidyJumpToLine(Number(row.dataset.line));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !mask.hidden) closeTidy();
  });
})();