'use strict';

/**
 * LocalNote —— 本地 Markdown 笔记服务
 *
 * 零依赖，只用 Node.js 内置模块，不需要 npm install。
 * 笔记全部以 .md 纯文本文件保存在同目录的 notes/ 中，
 * 随时可以用别的编辑器打开、用网盘同步、直接拷贝备份。
 * 服务只监听 127.0.0.1，不对外网开放。
 */

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { exec } = require('child_process');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const NOTES_DIR = path.join(ROOT, 'notes');
const TRASH_DIR = path.join(NOTES_DIR, '.trash');
const ASSETS_DIR = path.join(NOTES_DIR, 'assets');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 5173;

fs.mkdirSync(NOTES_DIR, { recursive: true });
fs.mkdirSync(TRASH_DIR, { recursive: true });
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// 允许粘贴上传的图片类型
const IMAGE_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
};
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const LOG_DIR = path.join(ROOT, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'server.log');
const LOG_MAX_BYTES = 1024 * 1024;

/** 同时写控制台和 logs/server.log（超过 1MB 自动清空），隐藏启动时也能查问题 */
function log(...parts) {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${parts.join(' ')}`;
  console.log(line);
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const st = fs.statSync(LOG_FILE, { throwIfNoEntry: false });
    if (st && st.size > LOG_MAX_BYTES) fs.writeFileSync(LOG_FILE, '');
    fs.appendFileSync(LOG_FILE, `${line}\n`);
  } catch { /* 日志写失败不影响主流程 */ }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ------------------------------------------------------------------ *
 *  文件名 / 路径处理
 * ------------------------------------------------------------------ */

// Windows 文件名非法字符 + 控制字符，一律拒绝（单段内不允许 / 和 \）
const ILLEGAL_CHARS = /[\\/:*?"<>|\u0000-\u001f]/;
const MAX_ID_LENGTH = 120;
const MAX_DEPTH = 5;

/** 本机时区的 YYYY-MM-DD */
function localDate(date) {
  const pad = (v) => String(v).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 便于当文件名的本地时间戳：20261120-134512 */
function localStamp(date) {
  const pad = (v) => String(v).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** 单段（文件夹名或笔记名）的规整与校验 */
function normalizeSegment(part) {
  let seg = String(part == null ? '' : part).normalize('NFC').trim().replace(/\s+/g, ' ');
  if (seg.toLowerCase().endsWith('.md')) seg = seg.slice(0, -3).trim();
  if (!seg || seg.length > MAX_ID_LENGTH) return null;
  if (ILLEGAL_CHARS.test(seg)) return null;
  if (seg.startsWith('.') || seg.startsWith('- ')) return null;
  return seg;
}

/** 笔记 id / 分类路径：A/B/C 这样的层级；每段规则与文件名相同，拒绝 .. 与空段 */
function normalizeId(raw) {
  if (typeof raw !== 'string') return null;
  const parts = raw.normalize('NFC').trim().replace(/\s+/g, ' ').split('/');
  if (parts.length > MAX_DEPTH + 1) return null;
  const segs = [];
  for (const part of parts) {
    const seg = normalizeSegment(part);
    if (!seg) return null;
    segs.push(seg);
  }
  return segs.join('/');
}

function notePath(id) {
  return path.join(NOTES_DIR, `${id}.md`);
}

/* ------------------------------------------------------------------ *
 *  笔记读写
 * ------------------------------------------------------------------ */

function makePreview(content) {
  return String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')          // 代码块
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')    // 图片
    .replace(/^:::\w.*$/gm, ' ')              // 容器标记
    .replace(/^\|.*$/gm, (line) => line.replace(/\|/g, ' '))  // 表格行保留文字
    .replace(/==|~~/g, '')
    .replace(/[#>*_`~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

async function listNotes() {
  const notes = [];

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;

      if (entry.isDirectory()) {
        if (!prefix && (entry.name === 'assets' || entry.name === '.trash')) continue;
        await walk(path.join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }

      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const name = entry.name.slice(0, -3);
      const id = prefix ? `${prefix}/${name}` : name;
      const full = path.join(dir, entry.name);
      try {
        const stat = await fsp.stat(full);
        const content = await fsp.readFile(full, 'utf8');
        notes.push({
          id,
          folder: prefix,
          mtime: stat.mtimeMs,
          size: content.length,
          preview: makePreview(content),
        });
      } catch {
        /* 文件正在被改写时忽略这一次 */
      }
    }
  }

  await walk(NOTES_DIR, '');
  notes.sort((a, b) => b.mtime - a.mtime);
  return notes;
}

async function readNote(id) {
  const content = await fsp.readFile(notePath(id), 'utf8');
  const stat = await fsp.stat(notePath(id));
  return { id, content, mtime: stat.mtimeMs };
}

/** 按「本地日期」聚合每天的改动量：哪个文件最后改于那天，就算那天写过 */
async function activitySummary(dayCount = 371) {
  const notes = await listNotes();
  const byDate = new Map();
  for (const note of notes) {
    const d = localDate(new Date(note.mtime));
    if (!byDate.has(d)) byDate.set(d, { n: 0, chars: 0, ids: [] });
    const bucket = byDate.get(d);
    bucket.n += 1;
    bucket.chars += note.size;
    bucket.ids.push(note.id);
  }

  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (dayCount - 1));

  const days = [];
  const dayNotes = {};
  let totalChars = 0;
  let activeDays = 0;
  for (let i = 0; i < dayCount; i += 1) {
    const date = new Date(since);
    date.setDate(since.getDate() + i);
    const d = localDate(date);
    const bucket = byDate.get(d);
    days.push({ d, n: bucket ? bucket.n : 0, chars: bucket ? bucket.chars : 0 });
    if (bucket) {
      activeDays += 1;
      totalChars += bucket.chars;
      dayNotes[d] = bucket.ids;
    }
  }

  return {
    today: localDate(new Date()),
    days,
    notes: dayNotes,
    total: { notes: notes.length, chars: totalChars, activeDays },
  };
}

/** 先写临时文件再改名，避免写入过程中断电 / 崩溃留下半截文件 */
async function writeNote(id, content) {
  const target = notePath(id);
  const dir = path.dirname(target);
  if (dir !== NOTES_DIR) await fsp.mkdir(dir, { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, content, 'utf8');
  try {
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true });
    throw err;
  }
}

/* ------------------------------------------------------------------ *
 *  版本快照（notes/.history/<笔记 id 拍平>/<时间戳>.md）
 * ------------------------------------------------------------------ */

const HISTORY_DIR = path.join(NOTES_DIR, '.history');
fs.mkdirSync(HISTORY_DIR, { recursive: true });
const HISTORY_KEEP = 30;          // 每篇笔记最多留 30 个版本
const HISTORY_GAP_MS = 60 * 1000; // 60 秒内的连续保存合并成一个版本
const HISTORY_MIN_CHARS = 200;    // 或者字数变化超过 200 也立刻留一版

function historyDir(id) {
  return path.join(HISTORY_DIR, id.split('/').join('_'));
}

async function listHistory(id) {
  const dir = historyDir(id);
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    try {
      const stat = await fsp.stat(path.join(dir, entry.name));
      items.push({ name: entry.name.slice(0, -3), time: stat.mtimeMs, size: stat.size });
    } catch { /* 忽略读不到的文件 */ }
  }
  items.sort((a, b) => b.time - a.time);
  return items;
}

/** 保存前的旧版本留档：节流（60 秒）+ 大改（±200 字）立刻留 */
async function snapshotNote(id, prevContent, nextContent) {
  if (typeof prevContent !== 'string' || !prevContent.trim()) return null;
  if (prevContent === nextContent) return null;

  const items = await listHistory(id);
  const latest = items[0];
  const delta = Math.abs(String(nextContent || '').length - prevContent.length);
  const recent = latest && (Date.now() - latest.time) < HISTORY_GAP_MS;
  if (recent && delta < HISTORY_MIN_CHARS) return null;

  const dir = historyDir(id);
  await fsp.mkdir(dir, { recursive: true });
  let name = localStamp(new Date());
  let file = `${name}.md`;
  let i = 1;
  while (fs.existsSync(path.join(dir, file))) {
    i += 1;
    file = `${name}-${i}.md`;
  }
  await fsp.writeFile(path.join(dir, file), prevContent, 'utf8');

  const all = await listHistory(id);
  for (const old of all.slice(HISTORY_KEEP)) {
    await fsp.rm(path.join(dir, `${old.name}.md`), { force: true }).catch(() => {});
  }
  return file.slice(0, -3);
}

async function readHistory(id, name) {
  const safe = String(name || '').replace(/[^\w\-]/g, '');
  if (!safe) throw Object.assign(new Error('版本名不合法'), { status: 400 });
  const full = path.join(historyDir(id), `${safe}.md`);
  if (!full.startsWith(HISTORY_DIR)) throw Object.assign(new Error('版本名不合法'), { status: 400 });
  const content = await fsp.readFile(full, 'utf8');
  const stat = await fsp.stat(full);
  return { name: safe, content, time: stat.mtimeMs };
}

/* ------------------------------------------------------------------ *
 *  全文搜索（直接扫 .md，散文级笔记量下够快）
 * ------------------------------------------------------------------ */

async function searchNotes(query, limit = 40) {
  const q = String(query || '').trim();
  if (!q) return { q, total: 0, items: [] };
  const needle = q.toLowerCase();
  const items = [];

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.trash' || entry.name === '.history') continue;
        await walk(full, prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      try {
        const content = await fsp.readFile(full, 'utf8');
        const lower = content.toLowerCase();
        let hits = 0;
        let pos = lower.indexOf(needle);
        const snippets = [];
        while (pos >= 0 && hits < 5) {
          hits += 1;
          if (snippets.length < 2) {
            const from = Math.max(0, pos - 28);
            const to = Math.min(content.length, pos + needle.length + 42);
            snippets.push(content.slice(from, to).replace(/\s+/g, ' ').trim());
          }
          pos = lower.indexOf(needle, pos + needle.length);
        }
        if (hits) {
          items.push({
            id: prefix ? `${prefix}/${entry.name.slice(0, -3)}` : entry.name.slice(0, -3),
            hits,
            snippet: snippets[0] || '',
            mtime: (await fsp.stat(full)).mtimeMs,
          });
        }
      } catch { /* 读不到就跳过 */ }
    }
  }

  await walk(NOTES_DIR, '');
  items.sort((a, b) => b.hits - a.hits || b.mtime - a.mtime);
  const total = items.reduce((sum, it) => sum + it.hits, 0);
  return { q, total, items: items.slice(0, limit), noteCount: items.length };
}

/* ---------- 跨笔记待办汇总 ---------- */

const TODO_LINE_RE = /^(\s*)([-*+]|\d+[.)])\s+\[([ xX])\]\s*(.*)$/;

async function scanTodos(limit = 800) {
  const items = [];
  let total = 0;
  let doneCount = 0;

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.trash' || entry.name === '.history') continue;
        await walk(full, prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const id = prefix ? `${prefix}/${entry.name.slice(0, -3)}` : entry.name.slice(0, -3);
      let content;
      try {
        content = await fsp.readFile(full, 'utf8');
      } catch { continue; }
      const lines = content.split('\n');
      let heading = '';
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const h = /^#{1,6}\s+(.+)$/.exec(line);
        if (h) { heading = h[1].trim().replace(/[#`*_]/g, '').trim(); continue; }
        const m = TODO_LINE_RE.exec(line);
        if (!m) continue;
        total += 1;
        const done = m[3].toLowerCase() === 'x';
        if (done) doneCount += 1;
        if (items.length >= limit) continue;
        items.push({
          id,
          line: i,
          text: m[4].trim().slice(0, 240),
          done,
          indent: m[1].length,
          heading,
        });
      }
    }
  }

  await walk(NOTES_DIR, '');
  return { total, done: doneCount, open: total - doneCount, items };
}

async function toggleTodo(rawId, lineNo) {
  const id = normalizeId(rawId);
  if (!id) {
    const err = new Error('笔记名不合法');
    err.status = 400;
    throw err;
  }
  const line = Number(lineNo);
  if (!Number.isInteger(line) || line < 0) {
    const err = new Error('行号不合法');
    err.status = 400;
    throw err;
  }
  const { content } = await readNote(id);
  const lines = content.split('\n');
  if (line >= lines.length) {
    const err = new Error('这一行已经变了，刷新列表再试');
    err.status = 409;
    throw err;
  }
  const m = TODO_LINE_RE.exec(lines[line]);
  if (!m) {
    const err = new Error('这一行已经变了，刷新列表再试');
    err.status = 409;
    throw err;
  }
  const marking = m[3].toLowerCase() !== 'x';
  const next = lines.slice();
  next[line] = `${m[1]}${m[2]} [${marking ? 'x' : ' '}] ${m[4]}`;
  const nextContent = next.join('\n');
  await writeNote(id, nextContent);
  await snapshotNote(id, content, nextContent).catch(() => {});
  return { ok: true, id, line, done: marking, text: m[4].trim() };
}

async function createNote(seed, wantedName) {
  const wanted = normalizeId(wantedName);
  let id;
  if (wanted && !fs.existsSync(notePath(wanted))) {
    id = wanted;
  } else {
    const base = wanted || '未命名笔记';
    id = base;
    let counter = 1;
    while (fs.existsSync(notePath(id))) {
      counter += 1;
      id = `${base} ${counter}`;
    }
  }
  const content = typeof seed === 'string' && seed.trim()
    ? seed
    : `# ${id.split('/').pop()}\n\n`;
  await writeNote(id, content);
  return id;
}

/** 删除 = 移到 notes/.trash，避免误删后无法找回（路径里的 / 拍平进文件名） */
async function trashNote(id) {
  const src = notePath(id);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const flat = id.split('/').join('_');
  let file = `${flat}__${stamp}.md`;
  let i = 1;
  while (fs.existsSync(path.join(TRASH_DIR, file))) {
    i += 1;
    file = `${flat}__${stamp}-${i}.md`;
  }
  await fsp.rename(src, path.join(TRASH_DIR, file));
}

async function listTrash() {
  const entries = await fsp.readdir(TRASH_DIR, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    const full = path.join(TRASH_DIR, entry.name);
    try {
      const stat = await fsp.stat(full);
      const base = entry.name.slice(0, -3);
      const sep = base.lastIndexOf('__');
      items.push({
        file: entry.name,
        id: sep > 0 ? base.slice(0, sep) : base,
        time: stat.mtimeMs,
        size: stat.size,
      });
    } catch { /* 忽略并发删除 */ }
  }
  items.sort((a, b) => b.time - a.time);
  return items;
}

/** 从回收站恢复；文件重名时自动加序号 */
async function restoreTrashNote(file) {
  if (typeof file !== 'string' || !file) {
    throw Object.assign(new Error('缺少 file'), { status: 400 });
  }
  if (ILLEGAL_CHARS.test(file) || file.includes('..') || file.startsWith('.')) {
    throw Object.assign(new Error('文件名不合法'), { status: 400 });
  }
  const src = path.join(TRASH_DIR, file);
  if (!src.startsWith(TRASH_DIR)) throw Object.assign(new Error('文件名不合法'), { status: 400 });
  if (!fs.existsSync(src)) throw Object.assign(new Error('回收站里没有这个文件'), { status: 404 });

  const base = file.slice(0, -3);
  const sep = base.lastIndexOf('__');
  let id = normalizeId(sep > 0 ? base.slice(0, sep) : base) || '已恢复的笔记';
  let n = 1;
  while (fs.existsSync(notePath(id))) {
    n += 1;
    id = `${id.replace(/ \(\d+\)$/, '')} (${n})`;
  }
  await fsp.rename(src, notePath(id));
  return id;
}

async function renameNote(oldId, newId) {
  if (oldId === newId) return newId;
  if (fs.existsSync(notePath(newId))) {
    const err = new Error('已存在同名笔记');
    err.status = 409;
    throw err;
  }
  if (!fs.existsSync(notePath(oldId))) {
    throw Object.assign(new Error('笔记不存在'), { status: 404 });
  }
  const target = notePath(newId);
  const dir = path.dirname(target);
  if (dir !== NOTES_DIR) await fsp.mkdir(dir, { recursive: true });
  await fsp.rename(notePath(oldId), target);
  return newId;
}

/** 列出全部分类（文件夹）路径，供侧栏树使用 */
async function listFolders() {
  const out = [];
  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      if (!prefix && (entry.name === 'assets' || entry.name === '.trash')) continue;
      const p = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push(p);
      await walk(path.join(dir, entry.name), p);
    }
  }
  await walk(NOTES_DIR, '');
  out.sort((a, b) => a.localeCompare(b, 'zh'));
  return out;
}

/** 删除分类：先把里面所有笔记移进回收站，再删空目录 */
async function deleteFolder(rawPath) {
  const p = normalizeId(rawPath);
  if (!p) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  const dir = path.join(NOTES_DIR, p);
  if (!dir.startsWith(NOTES_DIR)) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  if (!fs.existsSync(dir)) throw Object.assign(new Error('分类不存在'), { status: 404 });
  if (!fs.statSync(dir).isDirectory()) throw Object.assign(new Error('不是分类'), { status: 400 });

  async function collect(d, prefix) {
    const ids = [];
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      return ids;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        ids.push(...(await collect(full, prefix ? `${prefix}/${entry.name}` : entry.name)));
      } else if (entry.name.toLowerCase().endsWith('.md')) {
        const name = entry.name.slice(0, -3);
        ids.push(prefix ? `${prefix}/${name}` : name);
      }
    }
    return ids;
  }

  const ids = await collect(dir, p);
  for (const id of ids) await trashNote(id);
  await fsp.rm(dir, { recursive: true, force: true });
  return { path: p, moved: ids.length };
}
/** 把笔记移到另一个分类（目标分类必须已存在；传空表示根目录） */
async function moveNote(id, toFolder) {
  const src = normalizeId(id);
  if (!src) throw Object.assign(new Error('笔记名不合法'), { status: 400 });
  const dest = toFolder == null || String(toFolder).trim() === '' ? '' : normalizeId(toFolder);
  if (dest === null) throw Object.assign(new Error('目标分类不合法'), { status: 400 });
  if (!fs.existsSync(notePath(src))) throw Object.assign(new Error('笔记不存在'), { status: 404 });

  const dir = dest ? path.join(NOTES_DIR, dest) : NOTES_DIR;
  if (!dir.startsWith(NOTES_DIR)) throw Object.assign(new Error('目标分类不合法'), { status: 400 });
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw Object.assign(new Error('目标分类不存在'), { status: 404 });
  }

  const base = src.split('/').pop();
  const newId = dest ? `${dest}/${base}` : base;
  if (newId === src) return newId;
  if (fs.existsSync(notePath(newId))) {
    throw Object.assign(new Error('目标分类里已有同名笔记'), { status: 409 });
  }
  await fsp.rename(notePath(src), notePath(newId));
  return newId;
}

/** 把分类移到另一个分类下（传空表示根）；目标分类必须已存在 */
async function moveFolder(fromPath, toFolder) {
  const from = normalizeId(fromPath);
  if (!from) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  const dest = toFolder == null || String(toFolder).trim() === '' ? '' : normalizeId(toFolder);
  if (dest === null) throw Object.assign(new Error('目标分类不合法'), { status: 400 });

  if (dest) {
    const dir = path.join(NOTES_DIR, dest);
    if (!dir.startsWith(NOTES_DIR)) throw Object.assign(new Error('目标分类不合法'), { status: 400 });
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw Object.assign(new Error('目标分类不存在'), { status: 404 });
    }
  }

  const base = from.split('/').pop();
  const to = dest ? `${dest}/${base}` : base;
  return renameFolder(from, to);
}

async function createFolder(rawPath) {
  const p = normalizeId(rawPath);
  if (!p) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  const dir = path.join(NOTES_DIR, p);
  if (!dir.startsWith(NOTES_DIR)) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  if (fs.existsSync(dir)) throw Object.assign(new Error('已存在同名分类'), { status: 409 });
  await fsp.mkdir(dir, { recursive: true });
  return p;
}

/** 重命名分类（可同时改父级路径，相当于移动） */
async function renameFolder(fromPath, toPath) {
  const from = normalizeId(fromPath);
  const to = normalizeId(toPath);
  if (!from || !to) throw Object.assign(new Error('分类名不合法'), { status: 400 });
  const src = path.join(NOTES_DIR, from);
  const dst = path.join(NOTES_DIR, to);
  if (!src.startsWith(NOTES_DIR) || !dst.startsWith(NOTES_DIR)) {
    throw Object.assign(new Error('分类名不合法'), { status: 400 });
  }
  if (!fs.existsSync(src)) throw Object.assign(new Error('分类不存在'), { status: 404 });
  if (!fs.statSync(src).isDirectory()) throw Object.assign(new Error('不是分类'), { status: 400 });
  if (fs.existsSync(dst)) throw Object.assign(new Error('已存在同名分类'), { status: 409 });
  if (dst.startsWith(`${src}${path.sep}`)) {
    throw Object.assign(new Error('不能移动到自己的子分类里'), { status: 400 });
  }
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  await fsp.rename(src, dst);
  return to;
}

/* ------------------------------------------------------------------ *
 *  HTTP 工具
 * ------------------------------------------------------------------ */

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(new Error('内容过大'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

/** 二进制读取（用于图片上传） */
function readRawBody(req, limit = MAX_ASSET_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(Object.assign(new Error('图片超过 25MB'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/* ------------------------------------------------------------------ *
 *  接口
 * ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  const route = url.pathname;
  const idParam = url.searchParams.get('id');
  const pathParam = url.searchParams.get('path');

  // 上传图片（粘贴截图 / 拖入图片时调用）
  if (route === '/api/assets' && req.method === 'POST') {
    const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_TYPES[rawType];
    if (!ext) return sendJson(res, 400, { error: '只支持 PNG / JPG / GIF / WEBP / BMP 图片' });
    const buf = await readRawBody(req);
    if (!buf.length) return sendJson(res, 400, { error: '文件为空' });
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${ext}`;
    await fsp.writeFile(path.join(ASSETS_DIR, name), buf);
    return sendJson(res, 201, { path: `assets/${name}`, url: `/assets/${name}` });
  }

  // 列表
  if (route === '/api/notes' && req.method === 'GET') {
    return sendJson(res, 200, await listNotes());
  }

  // 新建（可指定名字，用于 [[双链]] 点击后创建）
  if (route === '/api/notes' && req.method === 'POST') {
    const body = await readBody(req);
    const newId = await createNote(body.content, body.name);
    log(`新建笔记 ${newId} ← ua=${String(req.headers['user-agent'] || '').slice(0, 30)} ref=${req.headers.referer || '-'}`);
    return sendJson(res, 201, { id: newId });
  }

  // 回收站
  if (route === '/api/trash' && req.method === 'GET') {
    return sendJson(res, 200, await listTrash());
  }

  if (route === '/api/trash/restore' && req.method === 'POST') {
    const body = await readBody(req);
    const restoredId = await restoreTrashNote(body.file);
    return sendJson(res, 200, { id: restoredId });
  }

  // 页面心跳：服务据此判断窗口是否还开着
  if (route === '/api/heartbeat') {
    return sendJson(res, 200, { ok: true, at: Date.now() });
  }

  // 窗口关闭信标
  if (route === '/api/shutdown' && (req.method === 'POST' || req.method === 'GET')) {
    scheduleShutdown();
    return sendJson(res, 200, { ok: true });
  }

  if (route === '/api/notes/info' && req.method === 'GET') {
    return sendJson(res, 200, { dir: NOTES_DIR, port: PORT });
  }

  // 写作热力图：按天聚合
  if (route === '/api/activity' && req.method === 'GET') {
    const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 371, 30), 742);
    try {
      return sendJson(res, 200, await activitySummary(days));
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 全文搜索：返回每篇命中次数和第一条上下文
  if (route === '/api/search' && req.method === 'GET') {
    const q = String(url.searchParams.get('q') || '').slice(0, 100);
    if (!q.trim()) return sendJson(res, 200, { q, total: 0, items: [], noteCount: 0 });
    try {
      return sendJson(res, 200, await searchNotes(q));
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 版本快照：列表 / 读取 / 恢复
  if (route === '/api/history' && req.method === 'GET') {
    const id = normalizeId(idParam);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    try {
      return sendJson(res, 200, { id, items: await listHistory(id) });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (route === '/api/history/read' && req.method === 'GET') {
    const id = normalizeId(idParam);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    try {
      return sendJson(res, 200, await readHistory(id, url.searchParams.get('name')));
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/history/restore' && req.method === 'POST') {
    const body = await readBody(req);
    const id = normalizeId(body.id);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    try {
      const snap = await readHistory(id, body.name);
      let prev = null;
      try { prev = (await readNote(id)).content; } catch { /* 笔记被删了也允许恢复 */ }
      await writeNote(id, snap.content);
      if (prev !== null) await snapshotNote(id, prev, snap.content).catch(() => {});
      let mtime = Date.now();
      try { mtime = (await fsp.stat(notePath(id))).mtimeMs; } catch { /* 用时间戳 */ }
      log(`回滚 ${id} ← ${snap.name}`);
      return sendJson(res, 200, { ok: true, id, mtime, content: snap.content });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // 跨笔记待办：汇总 / 勾选
  if (route === '/api/todos' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await scanTodos());
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (route === '/api/todo/toggle' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      return sendJson(res, 200, await toggleTodo(body.id, body.line));
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // 只看时间戳，用来检测外部程序是否改过文件（不读正文，开销极小）
  if (route === '/api/note/stat' && req.method === 'GET') {
    const id = normalizeId(idParam);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    try {
      const stat = await fsp.stat(notePath(id));
      return sendJson(res, 200, { id, mtime: stat.mtimeMs, size: stat.size });
    } catch {
      return sendJson(res, 404, { error: '笔记不存在' });
    }
  }

  // 把磁盘上的当前版本另存为 xxx.conflict-时间戳，返回新笔记 id
  if (route === '/api/note/backup' && req.method === 'POST') {
    const body = await readBody(req);
    const id = normalizeId(body.id);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    if (!fs.existsSync(notePath(id))) return sendJson(res, 404, { error: '笔记不存在' });
    try {
      const { content } = await readNote(id);
      const newId = await createNote(content, `${id}.conflict-${localStamp(new Date())}`);
      log(`冲突备份 ${id} → ${newId}`);
      return sendJson(res, 201, { id: newId });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 单篇：读取 / 保存 / 删除
  if (route === '/api/note') {
    const id = normalizeId(idParam);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });

    if (req.method === 'GET') {
      try {
        return sendJson(res, 200, await readNote(id));
      } catch {
        return sendJson(res, 404, { error: '笔记不存在' });
      }
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.content !== 'string') {
        return sendJson(res, 400, { error: '缺少 content' });
      }
      let prev = null;
      try {
        prev = (await readNote(id)).content;
      } catch { /* 首次写入（新建/恢复）没有旧版本 */ }
      await writeNote(id, body.content);
      if (prev !== null) {
        snapshotNote(id, prev, body.content).catch(() => { /* 快照失败不影响保存 */ });
      }
      let mtime = Date.now();
      try {
        mtime = (await fsp.stat(notePath(id))).mtimeMs;
      } catch { /* 取不到就退回时间戳 */ }
      return sendJson(res, 200, { ok: true, id, mtime });
    }

    if (req.method === 'DELETE') {
      try {
        await trashNote(id);
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 404, { error: '笔记不存在' });
      }
    }
  }

  // 重命名
  if (route === '/api/note/rename' && req.method === 'POST') {
    const body = await readBody(req);
    const oldId = normalizeId(body.id);
    const newId = normalizeId(body.name);
    if (!oldId || !newId) return sendJson(res, 400, { error: '笔记名不合法' });
    if (!fs.existsSync(notePath(oldId))) return sendJson(res, 404, { error: '笔记不存在' });
    const finalId = await renameNote(oldId, newId);
    return sendJson(res, 200, { id: finalId });
  }

  // 新建分类（知识库 / 分类都是文件夹）
  if (route === '/api/folders' && req.method === 'GET') {
    return sendJson(res, 200, { folders: await listFolders() });
  }

  if (route === '/api/folder' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const p = await createFolder(body.path);
      log(`新建分类 ${p}`);
      return sendJson(res, 201, { path: p });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/folder' && req.method === 'DELETE') {
    try {
      const res2 = await deleteFolder(pathParam);
      log(`删除分类 ${res2.path}，转移 ${res2.moved} 篇笔记到回收站`);
      return sendJson(res, 200, { ok: true, moved: res2.moved });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // 重命名 / 移动分类
  if (route === '/api/folder/rename' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const p = await renameFolder(body.path, body.name);
      log(`分类改名 ${body.path} → ${p}`);
      return sendJson(res, 200, { path: p });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // 移动笔记 / 分类到别的分类
  if (route === '/api/note/move' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const newId = await moveNote(body.id, body.toFolder);
      log(`移动笔记 → ${newId}`);
      return sendJson(res, 200, { id: newId });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/folder/move' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const p = await moveFolder(body.path, body.toFolder);
      log(`移动分类 → ${p}`);
      return sendJson(res, 200, { path: p });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

/* ------------------------------------------------------------------ *
 *  静态资源
 * ------------------------------------------------------------------ */

async function serveStatic(res, pathname) {
  const decoded = decodeURIComponent(pathname);
  const isAsset = decoded.startsWith('/assets/');
  const base = isAsset ? ASSETS_DIR : PUBLIC_DIR;
  const rel = isAsset
    ? decoded.slice('/assets/'.length)
    : (decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, ''));
  const file = path.join(base, rel);
  if (!file.startsWith(base)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('forbidden');
  }
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': isAsset ? 'max-age=86400' : 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
}

/* ------------------------------------------------------------------ *
 *  启动
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 *  生命周期：窗口关掉后自动退出
 * ------------------------------------------------------------------ */

let lastActivity = Date.now();
let hasClient = false;
let shutdownPending = false;

/** 收到"窗口关闭"信标后：等 5.2 秒，确认没有新心跳（页面刷新或用户点了"取消"）再退出 */
function scheduleShutdown() {
  if (process.env.LOCALNOTE_KEEPALIVE === '1') return;
  if (shutdownPending) return;
  shutdownPending = true;
  const beaconAt = Date.now();
  setTimeout(() => {
    shutdownPending = false;
    if (lastActivity <= beaconAt + 200) {
      log('窗口已关闭，LocalNote 服务退出。');
      process.exit(0);
    }
    // 否则视为页面刷新 / 关闭被取消，仍有客户端在用，取消退出
  }, 5200);
}

// 兜底：客户端异常消失（崩溃、被强杀）时，10 分钟没有心跳也退出
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const gap = now - lastTick;
  lastTick = now;
  if (gap > 5 * 60 * 1000) {
    // 机器休眠 / 定时器被长时间挂起，跳过这一轮，避免误判
    lastActivity = now;
    return;
  }
  if (hasClient && now - lastActivity > 10 * 60 * 1000) {
    if (process.env.LOCALNOTE_KEEPALIVE !== '1') {
      log('长时间没有客户端心跳，LocalNote 服务退出。');
      process.exit(0);
    }
  }
}, 30000).unref();

const server = http.createServer(async (req, res) => {
  lastActivity = Date.now();
  hasClient = true;
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return await serveStatic(res, url.pathname);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, err.status || 500, { error: err.message || '服务异常' });
    } else {
      res.end();
    }
  }
});

let windowOpened = false;

function openWindow() {
  if (process.env.LOCALNOTE_NO_OPEN === '1' || windowOpened) return;
  windowOpened = true;
  const url = `http://${HOST}:${PORT}/`;
  const candidates = [
    process.env.LOCALNOTE_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const exe = candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  });
  if (!exe) {
    log(`未找到 Chrome/Edge，请手动用浏览器打开：${url}`);
    return;
  }
  const profile = path.join(process.env.LOCALAPPDATA || ROOT, 'LocalNoteProfile');
  const args = [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,860',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  try {
    exec(`"${exe}" ${args.map((a) => `"${a}"`).join(' ')}`, () => {});
  } catch {
    log(`打开独立窗口失败，请手动访问：${url}`);
  }
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    log(`端口 ${PORT} 已被占用：LocalNote 可能已经在运行，直接打开窗口。`);
    openWindow();
    setTimeout(() => process.exit(0), 1500);
    return;
  }
  log(`服务启动失败：${err.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  log('LocalNote 已启动');
  log(`  地址：http://${HOST}:${PORT}`);
  log(`  笔记目录：${NOTES_DIR}`);
  log('  关闭窗口后服务会自动退出');
  openWindow();
});
