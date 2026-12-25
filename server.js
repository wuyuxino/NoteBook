'use strict';

/**
 * NoteBook —— 本地 Markdown 笔记服务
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
const crypto = require('crypto');
const zlib = require('zlib');
const { exec, execFile } = require('child_process');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
// 允许测试把笔记目录指到临时目录，避免碰真实笔记（正常启动时走默认值）
const NOTES_DIR = process.env.NOTEBOOK_NOTES_DIR
  ? path.resolve(process.env.NOTEBOOK_NOTES_DIR)
  : path.join(ROOT, 'notes');
const TRASH_DIR = path.join(NOTES_DIR, '.trash');
const ASSETS_DIR = path.join(NOTES_DIR, 'assets');
const ORDER_FILE = path.join(NOTES_DIR, '.order.json');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 5173;

fs.mkdirSync(NOTES_DIR, { recursive: true });
fs.mkdirSync(TRASH_DIR, { recursive: true });
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// 允许粘贴上传的图片类型
const ASSET_TYPES = {
  // 图片
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'image/svg+xml': '.svg',
  // 视频
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'video/ogg': '.ogv',
  // 音频
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.webm',
  // 文档 / 压缩包
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/x-7z-compressed': '.7z',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'application/gzip': '.gz',
  'application/x-tar': '.tar',
};
const MAX_ASSET_BYTES = 200 * 1024 * 1024;

/* 扩展名 → 扩展名（用于 Content-Type 缺失时按文件名兜底放行） */
const ASSET_TYPES_EXT = {};
for (const ext of new Set(Object.values(ASSET_TYPES))) ASSET_TYPES_EXT[ext] = ext;

function extFromFileName(name) {
  let decoded = String(name || '');
  try { decoded = decodeURIComponent(decoded); } catch { /* 不是百分号编码就原样用 */ }
  const e = path.extname(decoded).toLowerCase();
  return ASSET_TYPES_EXT[e] || null;
}

/* ------------------------------------------------------------------ *
 * 文件头（magic number）校验：防止把可执行文件 / 脚本改后缀混进 assets。
 * 按扩展名对应规则嗅探前若干字节，头与类型不符即拒绝。
 * ------------------------------------------------------------------ */
function startsWithBytes(buf, hex) {
  const bytes = hex.split(' ').map((h) => parseInt(h, 16));
  if (buf.length < bytes.length) return false;
  return bytes.every((b, i) => buf[i] === b);
}

function sniffAsset(ext, buf) {
  switch (ext) {
    case '.png': return startsWithBytes(buf, '89 50 4E 47 0D 0A 1A 0A');
    case '.jpg':
    case '.jpeg': return startsWithBytes(buf, 'FF D8 FF');
    case '.gif': return startsWithBytes(buf, '47 49 46 38'); // GIF8a / GIF89a
    case '.bmp': return startsWithBytes(buf, '42 4D');
    case '.svg': {
      // SVG 是文本，嗅探 <svg 标签（容忍前导 BOM / 空白 / xml 声明）
      const head = buf.toString('utf8', 0, 512).trimStart();
      return /^<\?xml[\s\S]*?<svg|^<svg/i.test(head);
    }
    case '.webp': {
      // 图片 WebP = RIFF....WEBP；音视频 WebM = EBML 头，同一扩展名两种容器都放行
      const riff = buf.length >= 12 && startsWithBytes(buf, '52 49 46 46') && buf.toString('ascii', 8, 12) === 'WEBP';
      const ebml = startsWithBytes(buf, '1A 45 DF A3');
      return riff || ebml;
    }
    case '.mp4':
    case '.mov':
    case '.m4a': return buf.length >= 12 && startsWithBytes(buf, '00 00 00') && buf.toString('ascii', 4, 8) === 'ftyp';
    case '.mkv': return startsWithBytes(buf, '1A 45 DF A3');
    case '.ogv':
    case '.ogg': return startsWithBytes(buf, '4F 67 67 53'); // OggS
    case '.mp3': {
      if (startsWithBytes(buf, '49 44 33')) return true;      // ID3 标签
      return startsWithBytes(buf, 'FF FB') || startsWithBytes(buf, 'FF F3') || startsWithBytes(buf, 'FF F2');
    }
    case '.wav': return buf.length >= 12 && startsWithBytes(buf, '52 49 46 46') && buf.toString('ascii', 8, 12) === 'WAVE';
    case '.pdf': return startsWithBytes(buf, '25 50 44 46');   // %PDF
    case '.zip': return startsWithBytes(buf, '50 4B 03 04') || startsWithBytes(buf, '50 4B 05 06') || startsWithBytes(buf, '50 4B 07 08');
    case '.7z': return startsWithBytes(buf, '37 7A BC AF 27 1C');
    case '.rar': return startsWithBytes(buf, '52 61 72 21');
    case '.gz': return startsWithBytes(buf, '1F 8B');
    case '.tar': {
      // ustar 魔数在偏移 257；过短的包可能没有，放宽不拦
      if (buf.length < 262) return true;
      return buf.toString('ascii', 257, 262) === 'ustar';
    }
    default: return false;
  }
}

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
  // 视频
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.ogv': 'video/ogg',
  // 音频
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.oga': 'audio/ogg',
  // 文档 / 压缩包
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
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

/**
 * 从正文提取 #标签。
 * - 先剔除代码块 / 行内代码，避免把代码里的 # 当成标签；
 * - 行首 `# 标题` 的井号是标题，不计；标签前必须是空白或行首，
 *   避免 URL fragment、`abc#tag` 这类被误抓；
 * - 标签字符：中文、字母、数字、下划线、连字符、斜杠（分层 #工作/项目）；
 * - 大小写归一去重，保留首次出现的原样写法。
 */
const TAG_RE = /(^|\s)#([^\s#.,;:，。、：；！!?？()（）\[\]{}"'`<>|]+)/g;

function extractTags(content) {
  const text = String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ');
  const tags = [];
  const seen = new Set();
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text))) {
    let tag = String(m[2] || '').trim().replace(/[\/\-_]+$/, '');
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

/* ------------------------------------------------------------------ *
 * 笔记索引缓存：以 mtimeMs + 字节数为指纹，未变的文件复用预览 / 正文，
 * 避免列表、全文搜索、待办汇总每篇都全量读盘；外部程序改动会改变指纹，
 * 下次 stat 比对不一致即自动重建该条目。
 * ------------------------------------------------------------------ */
const noteCache = new Map();

function cacheKey(stat) { return `${stat.mtimeMs}|${stat.size}`; }

/* ------------------------------------------------------------------ *
 *  全文搜索倒排索引：字符 bigram（单字退化为 unigram）→ 文档集合。
 *  索引只负责召回候选，命中次数 / 上下文片段仍在候选上用既有
 *  子串匹配精确计算，结果口径与逐篇扫描一致；索引与笔记缓存同生命周期，
 *  写盘 / 删除 / 改名 / 移动 / 恢复时同步失效。
 * ------------------------------------------------------------------ */
const inverted = new Map();   // gram -> Set<noteId>
const docIndex = new Map();   // noteId -> Set<gram>

function normalizeIndexText(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, '');
}

function gramsOf(text) {
  const s = normalizeIndexText(text);
  const set = new Set();
  if (!s) return set;
  if (s.length === 1) { set.add(s); return set; }
  for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2));
  return set;
}

function removeDocFromIndex(id) {
  const grams = docIndex.get(id);
  if (!grams) return;
  for (const g of grams) {
    const set = inverted.get(g);
    if (set) {
      set.delete(id);
      if (!set.size) inverted.delete(g);
    }
  }
  docIndex.delete(id);
}

function indexDoc(id, content) {
  removeDocFromIndex(id);
  const grams = gramsOf(content);
  docIndex.set(id, grams);
  for (const g of grams) {
    let set = inverted.get(g);
    if (!set) { set = new Set(); inverted.set(g, set); }
    set.add(id);
  }
}

async function getCachedNote(id, full) {
  const stat = await fsp.stat(full);
  const key = cacheKey(stat);
  const hit = noteCache.get(id);
  if (hit && hit.key === key) return hit;
  const content = await fsp.readFile(full, 'utf8');
  const entry = {
    key,
    mtime: stat.mtimeMs,
    chars: content.length,
    preview: makePreview(content),
    tags: extractTags(content),
    content,
  };
  noteCache.set(id, entry);
  indexDoc(id, content);
  return entry;
}

function invalidateNote(id) { noteCache.delete(id); removeDocFromIndex(id); }
function invalidateAllNotes() { noteCache.clear(); inverted.clear(); docIndex.clear(); }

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
        const cached = await getCachedNote(id, full);
        notes.push({
          id,
          folder: prefix,
          mtime: cached.mtime,
          size: cached.chars,
          preview: cached.preview,
          tags: cached.tags,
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

/** 标签汇总：跨笔记统计每个标签出现的篇数，按篇数降序、名字排序 */
async function tagSummary() {
  const notes = await listNotes();
  const map = new Map();
  for (const note of notes) {
    for (const tag of note.tags || []) {
      const key = tag.toLowerCase();
      const entry = map.get(key);
      if (entry) entry.count += 1;
      else map.set(key, { tag, count: 1 });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh'));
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
  invalidateNote(id);
}

/* ------------------------------------------------------------------ *
 *  版本快照（notes/.history/<笔记 id 拍平>/<时间戳>.md）
 * ------------------------------------------------------------------ */

const HISTORY_DIR = path.join(NOTES_DIR, '.history');
fs.mkdirSync(HISTORY_DIR, { recursive: true });
const HISTORY_KEEP = 30;          // 每篇笔记最多留 30 个版本
const HISTORY_GAP_MS = 60 * 1000; // 60 秒内的连续保存合并成一个版本
const HISTORY_MIN_CHARS = 200;    // 或者字数变化超过 200 也立刻留一版
// 全库上限：只有「每篇 30 版」的话，笔记越多总量越涨且永不回收
// （48 篇时实测 613 文件 / 6.6MB，500 篇就是 70MB 级别的纯增量）
const HISTORY_TOTAL_MAX_FILES = 6000;
const HISTORY_TOTAL_MAX_BYTES = 300 * 1024 * 1024;
const HISTORY_PRUNE_GAP_MS = 5 * 60 * 1000; // 最多 5 分钟扫一次全库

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
  pruneHistoryGlobal().catch(() => {}); // 节流：最多 5 分钟算一次全库总量
  return file.slice(0, -3);
}

let lastHistoryPrune = 0;
let historyPruneRunning = false;

/**
 * 全库历史清理：每篇 30 版只保证「单篇不爆」，总量仍需一条 LRU 兜底。
 * 超过文件数或总字节上限时，从最老的版本开始删，并顺手清空目录。
 */
async function pruneHistoryGlobal({ force = false, maxFiles = HISTORY_TOTAL_MAX_FILES, maxBytes = HISTORY_TOTAL_MAX_BYTES } = {}) {
  if (historyPruneRunning) return { skipped: 'running' };
  if (!force && Date.now() - lastHistoryPrune < HISTORY_PRUNE_GAP_MS) return { skipped: 'throttled' };
  historyPruneRunning = true;
  lastHistoryPrune = Date.now();
  try {
    let dirs = [];
    try { dirs = await fsp.readdir(HISTORY_DIR, { withFileTypes: true }); } catch { return { files: 0 }; }
    const all = [];
    for (const dir of dirs) {
      if (!dir.isDirectory()) continue;
      const full = path.join(HISTORY_DIR, dir.name);
      let entries = [];
      try { entries = await fsp.readdir(full, { withFileTypes: true }); } catch { continue; }
      let alive = 0;
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
        try {
          const stat = await fsp.stat(path.join(full, entry.name));
          all.push({ full: path.join(full, entry.name), mtime: stat.mtimeMs, size: stat.size, dir: full });
          alive += 1;
        } catch { /* 读不到就跳过 */ }
      }
      if (alive === 0) await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
    }

    let totalBytes = all.reduce((sum, f) => sum + f.size, 0);
    const before = { files: all.length, bytes: totalBytes };
    if (all.length <= maxFiles && totalBytes <= maxBytes) {
      return { ...before, removed: 0 };
    }

    all.sort((a, b) => a.mtime - b.mtime); // 最老的先删
    let removed = 0;
    for (const file of all) {
      if (all.length - removed <= maxFiles && totalBytes <= maxBytes) break;
      await fsp.rm(file.full, { force: true }).catch(() => {});
      totalBytes -= file.size;
      removed += 1;
    }
    return { ...before, removed, after: { files: all.length - removed, bytes: totalBytes } };
  } finally {
    historyPruneRunning = false;
  }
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

/* ---------- 搜索语法解析 ----------
 * 全部大小写不敏感，`-` 前缀表示排除：
 *   tag:工作         正文 #标签 命中（`#工作/项目` 这种分层标签也算）
 *   path:智慧转播     笔记路径（id）包含
 *   title:跟球        文件名包含
 *   before:2026-12   修改时间早于（不含）该时间点
 *   after:2026-01    修改时间不早于该时间点
 *   date:2026-12     修改时间落在该年 / 该月 / 该日
 *   "精确短语"        按整串匹配（内部空格不拆）
 *   -词              排除包含该词的笔记
 *   has:image        正文里有图片
 *   todo:open        还有没勾完的待办（todo:done 全部勾完 / todo:any 有清单）
 *   link:笔记名       正文里有指向该笔记的 [[双链]]（名字或路径前缀都行）
 *   orphan:          这篇没有任何出链（正文里一个 [[ ]] 都没有）
 */
const SEARCH_KV_KEYS = new Set(['tag', 'path', 'in', 'title', 'before', 'after', 'date', 'has', 'todo', 'link', 'orphan']);

/** 布尔型过滤项（`orphan:` 这种冒号后面可以什么都不写） */
const SEARCH_BOOL_KEYS = new Set(['orphan']);

/**
 * 把 `2026` / `2026-12` / `2026-12-16` 解析成毫秒时间戳。
 * isEnd=true 时返回该粒度的**下一个**时间点（右开边界），供 before / date 使用。
 */
function parseTimeBoundary(raw, isEnd) {
  const m = /^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?$/.exec(String(raw || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) : null;
  const d = m[3] ? Number(m[3]) : null;
  if (mo != null && (mo < 1 || mo > 12)) return null;
  if (d != null && (d < 1 || d > 31)) return null;
  const start = new Date(y, (mo || 1) - 1, d || 1).getTime();
  if (!Number.isFinite(start)) return null;
  if (!isEnd) return start;
  if (d != null) return start + 24 * 3600 * 1000;
  if (mo != null) return new Date(y, mo, 1).getTime();
  return new Date(y + 1, 0, 1).getTime();
}

function parseSearchQuery(raw) {
  const parsed = {
    raw: String(raw || '').trim(),
    text: [], phrases: [], negText: [],
    tags: [], negTags: [], paths: [], titles: [],
    before: null, after: null,
    hasImage: false, todo: '', links: [], orphan: false,
  };
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(parsed.raw))) {
    if (m[1] != null) {
      const p = m[1].trim().toLowerCase();
      if (p) parsed.phrases.push(p);
      continue;
    }
    let word = m[2];
    let neg = false;
    if (word.length > 1 && word.startsWith('-')) { neg = true; word = word.slice(1); }
    const kv = /^([A-Za-z]+):(.*)$/.exec(word);
    const key = kv ? kv[1].toLowerCase() : '';
    if (kv && SEARCH_KV_KEYS.has(key)) {
      const val = kv[2].trim();
      if (!val && !SEARCH_BOOL_KEYS.has(key)) continue;
      if (key === 'tag') (neg ? parsed.negTags : parsed.tags).push(val.toLowerCase());
      else if (key === 'path' || key === 'in') { if (!neg) parsed.paths.push(val.toLowerCase()); }
      else if (key === 'title') { if (!neg) parsed.titles.push(val.toLowerCase()); }
      else if (key === 'before') { const t = parseTimeBoundary(val, false); if (t) parsed.before = t; }
      else if (key === 'after') { const t = parseTimeBoundary(val, false); if (t) parsed.after = t; }
      else if (key === 'date') {
        const from = parseTimeBoundary(val, false);
        const to = parseTimeBoundary(val, true);
        if (from && to) { parsed.after = from; parsed.before = to; }
      } else if (key === 'has') {
        const v = val.toLowerCase();
        if (!neg && (v === 'image' || v === 'img' || v === '图片' || v === '图')) parsed.hasImage = true;
      } else if (key === 'todo') {
        const v = val.toLowerCase();
        const map = { open: 'open', undone: 'open', 未完成: 'open', done: 'done', 完成: 'done', any: 'any', all: 'any' };
        if (!neg && map[v]) parsed.todo = map[v];
      } else if (key === 'link') {
        if (!neg && val) parsed.links.push(val.toLowerCase());
      } else if (key === 'orphan') {
        // orphan: / orphan:1 / orphan:yes 都算开启；-orphan: 表示「只要有出链的」
        const on = !val || /^(1|yes|true|y|是)$/i.test(val);
        if (on) parsed.orphan = !neg;
      }
      continue;
    }
    const low = word.toLowerCase();
    if (neg) parsed.negText.push(low);
    else parsed.text.push(low);
  }
  return parsed;
}

async function searchNotes(query, limit = 40) {
  const q = String(query || '').trim();
  if (!q) return { q, total: 0, items: [], noteCount: 0 };
  const parsed = parseSearchQuery(q);

  // 自由词 AND：一篇必须同时包含所有词（短语按整串）；过滤项另算，见 walk()
  const terms = parsed.text.concat(parsed.phrases);
  const multi = terms.length > 1;
  const needle = terms[0] || '';
  const items = [];

  /** 统计某子串在 lower 中的出现次数（单篇上限 5，与原口径一致） */
  function countToken(lower, token) {
    let hits = 0;
    let pos = lower.indexOf(token);
    while (pos >= 0 && hits < 5) {
      hits += 1;
      pos = lower.indexOf(token, pos + token.length);
    }
    return hits;
  }

  /** 取 pos 处前后上下文片段 */
  function snippetAt(content, pos, tokLen) {
    const from = Math.max(0, pos - 28);
    const to = Math.min(content.length, pos + tokLen + 42);
    return content.slice(from, to).replace(/\s+/g, ' ').trim();
  }

  // 倒排索引召回：单词沿用整串 bigram 交集；多词取各词召回集合的并集，
  // 精排阶段再做 AND 过滤，保证不漏召回。未进索引（缓存未热）的文档放行兜底。
  // 纯过滤查询（只有 tag: / path: 之类，没有自由词）不做召回裁剪，直接全扫。
  let candidates = null;
  if (!terms.length) {
    candidates = null;
  } else if (!multi) {
    const qNorm = normalizeIndexText(needle);
    const qGrams = qNorm.length >= 2 ? gramsOf(needle) : null;
    if (qGrams && qGrams.size) {
      candidates = null;
      for (const g of qGrams) {
        const set = inverted.get(g);
        if (!set) { candidates = new Set(); break; }
        candidates = candidates ? new Set([...candidates].filter((x) => set.has(x))) : new Set(set);
      }
    }
  } else {
    candidates = new Set();
    let anyHit = false;
    for (const t of terms) {
      const grams = normalizeIndexText(t).length >= 2 ? gramsOf(t) : null;
      if (!grams || !grams.size) continue;
      for (const g of grams) {
        const set = inverted.get(g);
        if (set) { anyHit = true; for (const id of set) candidates.add(id); }
      }
    }
    if (!anyHit) candidates = new Set();
  }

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

      // 路径 / 文件名过滤不读正文，先判掉，省一次读盘
      if (parsed.paths.length) {
        const idLower = id.toLowerCase();
        if (!parsed.paths.every((p) => idLower.includes(p))) continue;
      }
      if (parsed.titles.length) {
        const base = id.split('/').pop().toLowerCase();
        if (!parsed.titles.every((t) => base.includes(t))) continue;
      }

      if (candidates && docIndex.has(id) && !candidates.has(id)) continue;
      try {
        const cached = await getCachedNote(id, full);
        const content = cached.content;
        const lower = content.toLowerCase();
        let hits = 0;
        let snippet = '';

        // 时间过滤（按磁盘 mtime，和列表里显示的「最近修改」同一个口径）
        if (parsed.before && !(cached.mtime < parsed.before)) continue;
        if (parsed.after && !(cached.mtime >= parsed.after)) continue;

        // 标签过滤：#工作 能命中 #工作/项目
        if (parsed.tags.length || parsed.negTags.length) {
          const tagList = extractTags(content).map((t) => t.toLowerCase());
          const hitTag = (t) => tagList.some((x) => x.includes(t));
          if (parsed.tags.length && !parsed.tags.every(hitTag)) continue;
          if (parsed.negTags.length && parsed.negTags.some(hitTag)) continue;
        }

        // 正文内容类过滤：has:image / todo: / link: / orphan:
        if (parsed.hasImage && !/!\[[^\]\n]*\]\([^)\s]+/.test(content)) continue;

        if (parsed.todo) {
          const marks = content.match(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/gm) || [];
          if (!marks.length) continue;
          if (parsed.todo === 'open' && !marks.some((l) => /\[\s*\]/.test(l))) continue;
          if (parsed.todo === 'done' && !marks.some((l) => /\[[xX]\]/.test(l))) continue;
        }

        if (parsed.links.length) {
          const targets = [];
          const lre = /\[\[([^\]\n]+)\]\]/g;
          let lm;
          while ((lm = lre.exec(content))) {
            const t = wikiTarget(lm[1]).toLowerCase();
            if (t) targets.push(t);
          }
          if (!parsed.links.every((want) => targets.some((t) => t.includes(want)))) continue;
        }

        if (parsed.orphan) {
          // 出链口径：围栏代码块里的 [[ ]] 不算（和反向链接扫描一致）
          const body = content.replace(/^\s*```[\s\S]*?^\s*```/gm, '');
          if (/\[\[[^\]\n]+\]\]/.test(body.replace(/`[^`\n]*`/g, ''))) continue;
        }

        if (terms.length) {
          const perTerm = terms.map((t) => countToken(lower, t));
          if (perTerm.some((c) => c === 0)) continue;          // AND：缺任一词即不命中
          if (parsed.negText.some((t) => lower.includes(t))) continue;
          hits = perTerm.reduce((s, c) => s + c, 0);
          let bestPos = -1;
          let bestTok = '';
          for (const t of terms) {
            const p = lower.indexOf(t);
            if (p >= 0 && (bestPos < 0 || p < bestPos)) { bestPos = p; bestTok = t; }
          }
          snippet = bestPos >= 0 ? snippetAt(content, bestPos, bestTok.length) : '';
        } else {
          // 纯过滤查询：命中数记 1，片段取第一行有内容的正文
          if (parsed.negText.some((t) => lower.includes(t))) continue;
          hits = 1;
          snippet = content.split('\n').map((l) => l.trim()).find((l) => l) || '';
          snippet = snippet.slice(0, 90);
        }

        if (hits) {
          items.push({ id, hits, snippet, mtime: cached.mtime });
        }
      } catch { /* 读不到就跳过 */ }
    }
  }

  await walk(NOTES_DIR, '');
  items.sort((a, b) => b.hits - a.hits || b.mtime - a.mtime);
  const total = items.reduce((sum, it) => sum + it.hits, 0);
  return {
    q,
    total,
    items: items.slice(0, limit),
    noteCount: items.length,
    parsed: {
      terms,
      tags: parsed.tags,
      negTags: parsed.negTags,
      paths: parsed.paths,
      titles: parsed.titles,
      negText: parsed.negText,
      before: parsed.before,
      after: parsed.after,
      hasImage: parsed.hasImage,
      todo: parsed.todo,
      links: parsed.links,
      orphan: parsed.orphan,
    },
  };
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
        content = (await getCachedNote(id, full)).content;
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

/* ---------- 反向链接：谁在正文里用 [[双链]] 引用了本篇 ---------- */

const WIKI_LINK_RE = /\[\[([^\]\n]+)\]\]/g;

/**
 * `[[笔记名#小节标题]]` 里 `#` 之后是标题锚点，链接目标只是 `#` 之前那一段。
 * `[[#小节]]`（本篇内跳转）目标为空串，调用方按「无目标」处理。
 */
function wikiTarget(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const i = s.indexOf('#');
  return (i >= 0 ? s.slice(0, i) : s).trim();
}

/**
 * 扫描所有笔记，返回链接到 targetId 的条目。
 * 匹配口径与前端双链一致：`[[目标]]` 的目标可以是完整 id，
 * 也可以只是不带分类的笔记名（basename 兜底）。代码块 / 行内代码里的不算引用。
 */
async function scanBacklinks(targetId) {
  const base = targetId.includes('/') ? targetId.slice(targetId.lastIndexOf('/') + 1) : targetId;
  const items = [];
  const seen = new Set();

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
      if (id === targetId) continue; // 自引不算反向链接
      let content;
      try {
        content = (await getCachedNote(id, full)).content;
      } catch { continue; }

      const lines = content.split('\n');
      let inCode = false;
      let heading = '';
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
        if (inCode) continue;
        const h = /^#{1,6}\s+(.+)$/.exec(line);
        if (h) heading = h[1].trim().replace(/[#`*_]/g, '').trim();
        const clean = line.replace(/`[^`]*`/g, ' ');
        WIKI_LINK_RE.lastIndex = 0;
        let m;
        while ((m = WIKI_LINK_RE.exec(clean))) {
          const target = wikiTarget(m[1]);
          if (target !== targetId && target !== base) continue;
          const key = `${id}:${i}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const snippet = clean.replace(/\[\[[^\]]+\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
          items.push({ id, line: i, text: snippet || target, heading });
          break; // 同一行只记一条
        }
      }
    }
  }

  await walk(NOTES_DIR, '');
  items.sort((a, b) => a.id.localeCompare(b.id, 'zh') || a.line - b.line);
  return { target: targetId, count: items.length, items };
}

/**
 * 未链接提及：正文里出现了「本篇笔记名」但没有写成 [[双链]] 的行。
 * 已经写成双链的行归反向链接，这里不再重复；行内代码与代码块不算。
 * index 是该行里笔记名的起始下标，前端据此把那一处包成 [[...]]。
 */
async function scanMentions(targetId) {
  const base = targetId.includes('/') ? targetId.slice(targetId.lastIndexOf('/') + 1) : targetId;
  const items = [];
  if (base.length < 2) return { target: targetId, count: 0, items };
  const MAX_ITEMS = 300;

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (items.length >= MAX_ITEMS) return;
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.trash' || entry.name === '.history') continue;
        await walk(full, prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const id = prefix ? `${prefix}/${entry.name.slice(0, -3)}` : entry.name.slice(0, -3);
      if (id === targetId) continue;
      let content;
      try {
        content = (await getCachedNote(id, full)).content;
      } catch { continue; }

      const lines = content.split('\n');
      let inCode = false;
      let heading = '';
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
        if (inCode) continue;
        if (line.indexOf(base) < 0) {
          const h = /^#{1,6}\s+(.+)$/.exec(line);
          if (h) heading = h[1].trim().replace(/[#`*_]/g, '').trim();
          continue;
        }
        const h = /^#{1,6}\s+(.+)$/.exec(line);
        if (h) heading = h[1].trim().replace(/[#`*_]/g, '').trim();

        // 把行内代码与已有双链替换成等长空格，长度不变才能把下标映射回原行
        let masked = line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
        let linkedHere = false;
        masked = masked.replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
          const t = String(inner).trim();
          if (t === targetId || t === base) linkedHere = true;
          return ' '.repeat(m.length);
        });
        if (linkedHere) continue;

        const idx = masked.indexOf(base);
        if (idx < 0) continue;
        const snippet = line.replace(/\s+/g, ' ').trim().slice(0, 120);
        items.push({ id, line: i, index: idx, text: snippet, heading });
        if (items.length >= MAX_ITEMS) return;
      }
    }
  }

  await walk(NOTES_DIR, '');
  items.sort((a, b) => a.id.localeCompare(b.id, 'zh') || a.line - b.line);
  return { target: targetId, count: items.length, items };
}

/* ---------- 孤立笔记：没有任何链接与标签、容易被遗忘的笔记 ---------- */

/**
 * 把全库双链扫一遍，得到每篇笔记的出链与入链，再按「有没有标签」分桶。
 * 分类口径：
 *   isolated  零出链、零入链、零标签 —— 真正的孤岛
 *   noLink    有标签但完全没有链接 —— 靠标签还找得到
 *   noTag     有链接但没有任何标签 —— 找得到，但检索时容易漏
 */
async function scanOrphanNotes() {
  const notes = await listNotes();
  const byBase = new Map();
  const byId = new Map();
  for (const n of notes) {
    const base = n.id.includes('/') ? n.id.slice(n.id.lastIndexOf('/') + 1) : n.id;
    byId.set(n.id, n);
    if (!byBase.has(base)) byBase.set(base, n.id);
  }
  const outLinks = new Map();
  const inLinks = new Map();
  const resolve = (t) => (byId.has(t) ? t : (byBase.get(t) || null));

  async function walk(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.trash' || entry.name === '.history') continue;
        await walk(path.join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const id = prefix ? `${prefix}/${entry.name.slice(0, -3)}` : entry.name.slice(0, -3);
      let cached;
      try { cached = await getCachedNote(id, path.join(dir, entry.name)); } catch { continue; }
      const lines = cached.content.split('\n');
      let inCode = false;
      for (const line of lines) {
        if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
        if (inCode) continue;
        const clean = line.replace(/`[^`]*`/g, ' ');
        WIKI_LINK_RE.lastIndex = 0;
        let m;
        while ((m = WIKI_LINK_RE.exec(clean))) {
          const target = resolve(wikiTarget(m[1]));
          if (!target || target === id) continue;
          if (!outLinks.has(id)) outLinks.set(id, new Set());
          outLinks.get(id).add(target);
          if (!inLinks.has(target)) inLinks.set(target, new Set());
          inLinks.get(target).add(id);
        }
      }
    }
  }
  await walk(NOTES_DIR, '');

  const buckets = { isolated: [], noLink: [], noTag: [] };
  for (const n of notes) {
    const out = outLinks.get(n.id) || new Set();
    const inb = inLinks.get(n.id) || new Set();
    const tags = n.tags || [];
    const row = {
      id: n.id, folder: n.folder, mtime: n.mtime,
      out: out.size, in: inb.size, tags: tags.length,
    };
    if (!out.size && !inb.size && !tags.length) buckets.isolated.push(row);
    else if (!out.size && !inb.size) buckets.noLink.push(row);
    else if (!tags.length) buckets.noTag.push(row);
  }
  const byTime = (a, b) => a.mtime - b.mtime; // 最久没动过的排前面
  for (const key of Object.keys(buckets)) buckets[key].sort(byTime);
  return {
    total: notes.length,
    counts: {
      isolated: buckets.isolated.length,
      noLink: buckets.noLink.length,
      noTag: buckets.noTag.length,
    },
    ...buckets,
  };
}

/* ---------- 关系图谱：汇总所有 [[双链]]，返回节点与边 ---------- */
async function buildGraph() {
  const notes = await listNotes();
  const byId = new Map();
  const byBase = new Map();
  for (const n of notes) {
    const base = n.id.includes('/') ? n.id.slice(n.id.lastIndexOf('/') + 1) : n.id;
    byId.set(n.id, { id: n.id, base, folder: n.folder, tags: n.tags || [] });
    if (!byBase.has(base)) byBase.set(base, n.id);
  }

  function resolveTarget(target) {
    if (!target) return null;
    if (byId.has(target)) return target;
    if (byBase.has(target)) return byBase.get(target);
    return null;
  }

  const edges = new Map();
  async function walk(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (!prefix && (entry.name === 'assets' || entry.name === '.trash' || entry.name === '.history')) continue;
        await walk(path.join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const name = entry.name.slice(0, -3);
      const id = prefix ? `${prefix}/${name}` : name;
      let cached;
      try { cached = await getCachedNote(id, path.join(dir, entry.name)); } catch { continue; }
      const lines = cached.content.split('\n');
      let inCode = false;
      for (const line of lines) {
        if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
        if (inCode) continue;
        const clean = line.replace(/`[^`]*`/g, ' ');
        WIKI_LINK_RE.lastIndex = 0;
        let m;
        while ((m = WIKI_LINK_RE.exec(clean))) {
          const target = resolveTarget(wikiTarget(m[1]));
          if (!target || target === id) continue;
          edges.set(`${id}→${target}`, { source: id, target });
        }
      }
    }
  }
  await walk(NOTES_DIR, '');

  return { nodes: [...byId.values()], edges: [...edges.values()] };
}


/* ---------- 孤儿附件：未被任何现存 / 回收站笔记引用的 assets 文件 ---------- */
// 文件名允许中文等非 ASCII 字符（附件可改成「说明书封面.pdf」这种可读名），
// 但不能含右括号 / 空白 / 引号 / 尖括号 / 反引号 / 反斜杠——这些是 md 链接里的边界。
// 左边界只要不是字母 / 数字 / 下划线 / 点 / 连字符即可：这样 `xassets/` 不会误命中，
// 而「见：assets/图.png」「中文前缀assets/图.png」这类写法也能认出来。
const ASSET_REF_RE = /(?:^|[^A-Za-z0-9._-])assets\/([^)\s"'<`\\]+)/g;

function collectAssetRefs(content, used, id) {
  ASSET_REF_RE.lastIndex = 0;
  let m;
  while ((m = ASSET_REF_RE.exec(content))) {
    if (!used.has(m[1])) used.set(m[1], new Set());
    if (id) used.get(m[1]).add(id);
  }
}

/** 返回 Map<文件名, Set<引用它的笔记 id>>（回收站的记成 回收站/文件名） */
async function collectReferencedAssets() {
  const used = new Map();
  // 现存笔记（走缓存正文）
  async function walkLive(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.history') continue;
        await walkLive(full, prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.md')) continue;
      const id = prefix ? `${prefix}/${entry.name.slice(0, -3)}` : entry.name.slice(0, -3);
      let content;
      try { content = (await getCachedNote(id, full)).content; } catch { continue; }
      collectAssetRefs(content, used, id);
    }
  }
  await walkLive(NOTES_DIR, '');

  // 回收站里的笔记也算在用（恢复后仍需要这些附件），保守不误删
  let trashEntries;
  try { trashEntries = await fsp.readdir(TRASH_DIR, { withFileTypes: true }); } catch { trashEntries = []; }
  for (const entry of trashEntries) {
    if (entry.name.startsWith('.') || !entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    try { collectAssetRefs(await fsp.readFile(path.join(TRASH_DIR, entry.name), 'utf8'), used, `回收站/${entry.name}`); } catch { /* 忽略 */ }
  }
  return used;
}

async function scanAssets(all = false) {
  const used = await collectReferencedAssets();

  const items = [];
  let totalBytes = 0;
  async function walkAssets(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walkAssets(full); continue; }
      if (!entry.isFile()) continue;
      const refSet = used.get(entry.name);
      const refs = refSet ? refSet.size : 0;
      if (!all && refs) continue;   // 当前附件平铺按 basename 去重
      let stat;
      try { stat = await fsp.stat(full); } catch { continue; }
      items.push({ name: entry.name, size: stat.size, mtime: stat.mtimeMs, refs });
      totalBytes += stat.size;
    }
  }
  await walkAssets(ASSETS_DIR);
  items.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  return { items, totalBytes, referenced: used.size, all: !!all };
}

/** 附件改名：只改 basename，扩展名必须保持；随后同步替换全库（含回收站）引用 */
const ASSET_NAME_RE = /^[^\\/\x00-\x1f]{1,160}$/;

function checkAssetName(raw, ext) {
  const input = String(raw || '').trim();
  if (!input) throw Object.assign(new Error('名字不能为空'), { status: 400 });
  if (!ASSET_NAME_RE.test(input)) throw Object.assign(new Error('名字里不能有 / \\ 或控制字符，长度不超过 160'), { status: 400 });
  if (input.startsWith('.')) throw Object.assign(new Error('名字不能以点开头'), { status: 400 });
  const hasExt = /\.[A-Za-z0-9]{1,8}$/.test(input);
  if (!hasExt) return input + ext;
  if (!input.toLowerCase().endsWith(ext.toLowerCase())) {
    throw Object.assign(new Error(`扩展名要保持 ${ext}，不能改类型`), { status: 400 });
  }
  return input;
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

async function replaceAssetRefs(oldName, newName) {
  const touched = [];
  const files = [];
  async function walk(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.history') continue;
        await walk(full);
        continue;
      }
      if (entry.name.toLowerCase().endsWith('.md')) files.push({ full, id: null });
    }
  }
  await walk(NOTES_DIR);
  let trashEntries;
  try { trashEntries = await fsp.readdir(TRASH_DIR, { withFileTypes: true }); } catch { trashEntries = []; }
  for (const entry of trashEntries) {
    if (entry.name.startsWith('.') || !entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    files.push({ full: path.join(TRASH_DIR, entry.name), id: `回收站/${entry.name}` });
  }

  const re = new RegExp(`assets/${escapeRe(oldName)}(?![A-Za-z0-9._-])`, 'g');
  for (const f of files) {
    let text;
    try { text = await fsp.readFile(f.full, 'utf8'); } catch { continue; }
    if (!text.includes(`assets/${oldName}`)) continue;
    const next = text.replace(re, `assets/${newName}`);
    if (next === text) continue;
    await fsp.writeFile(f.full, next);
    if (f.id) touched.push(f.id);
    else {
      // 现存笔记：把相对路径换回 id
      touched.push(path.relative(NOTES_DIR, f.full).replace(/\\/g, '/').replace(/\.md$/i, ''));
    }
  }
  return touched;
}

/** 把一组 [[老目标]] → [[新目标]] 的规则应用到全库正文（含回收站，跳过 .history）。
 *  rules: [[from, to], ...]；返回 { count, touched }。 */
async function applyWikiRules(rules) {
  const list = (rules || []).filter(([from, to]) => from && to && from !== to);
  if (!list.length) return { count: 0, touched: [] };
  const compiled = list.map(([from, to]) => ({
    // 末尾的 (#标题) 是可选的锚点：`[[老名#小节]]` 改名后要变成 `[[新名#小节]]`，锚点不能被吃掉
    re: new RegExp(`\\[\\[\\s*${escapeRe(from)}\\s*(#[^\\]\\n]*)?\\]\\]`, 'g'),
    // 用函数返回，避免新名字里的 $& 之类被当成替换模式
    to: (anchor) => `[[${to}${anchor || ''}]]`,
  }));

  const files = [];
  async function walk(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.history') continue;
        await walk(full);
        continue;
      }
      if (entry.name.toLowerCase().endsWith('.md')) files.push({ full, id: null });
    }
  }
  await walk(NOTES_DIR);
  let trashEntries;
  try { trashEntries = await fsp.readdir(TRASH_DIR, { withFileTypes: true }); } catch { trashEntries = []; }
  for (const entry of trashEntries) {
    if (entry.name.startsWith('.') || !entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    files.push({ full: path.join(TRASH_DIR, entry.name), id: `回收站/${entry.name}` });
  }

  let count = 0;
  const touched = [];
  for (const f of files) {
    let text;
    try { text = await fsp.readFile(f.full, 'utf8'); } catch { continue; }
    if (!text.includes('[[')) continue;
    let next = text;
    for (const r of compiled) {
      next = next.replace(r.re, (whole, anchor) => {
        count += 1;
        return r.to(anchor);
      });
    }
    if (next === text) continue;
    await fsp.writeFile(f.full, next);
    if (f.id) touched.push(f.id);
    else touched.push(path.relative(NOTES_DIR, f.full).replace(/\\/g, '/').replace(/\.md$/i, ''));
  }
  for (const id of touched) if (!id.startsWith('回收站/')) invalidateNote(id);
  return { count, touched };
}

/** 笔记改名 / 移动后，把别处的 [[双链]] 一起挪到新 id 上。
 *  口径与前端 resolveNoteId 一致：先认完整 id，认不到再认短名（最后一段）。
 *  短名只在"全库只有它叫这个名字"时才跟着改，避免把同名笔记的链接带偏。 */
async function replaceWikiLinks(oldId, newId, opts = {}) {
  if (!oldId || !newId || oldId === newId) return { count: 0, touched: [] };
  const baseOf = (id) => (String(id).includes('/') ? String(id).slice(String(id).lastIndexOf('/') + 1) : String(id));
  const oldBase = baseOf(oldId);
  const newBase = baseOf(newId);

  // 短名是否有歧义：还有别的笔记也叫这个短名，就不动 [[短名]]，只动完整 id
  let baseUnique = opts.baseUnique;
  if (baseUnique === undefined) {
    const notes = await listNotes();
    baseUnique = notes.every((n) => n.id === newId || baseOf(n.id) !== oldBase);
  }

  const rules = [[oldId, newId]];
  if (baseUnique && oldBase !== newBase) rules.push([oldBase, newBase]);
  return applyWikiRules(rules);
}

async function renameAsset(oldName, rawNew) {
  if (!ASSET_NAME_RE.test(String(oldName || '') ) || String(oldName).includes('/')) {
    throw Object.assign(new Error('附件名不合法'), { status: 400 });
  }
  const ext = path.extname(oldName);
  const newName = checkAssetName(rawNew, ext);
  const from = path.join(ASSETS_DIR, oldName);
  if (!from.startsWith(ASSETS_DIR)) throw Object.assign(new Error('附件名不合法'), { status: 400 });
  let stat;
  try { stat = await fsp.stat(from); } catch { throw Object.assign(new Error('附件不存在'), { status: 404 }); }
  if (!stat.isFile()) throw Object.assign(new Error('附件不存在'), { status: 404 });
  const to = path.join(ASSETS_DIR, newName);
  if (newName === oldName) return { name: newName, replaced: [] };
  if (fs.existsSync(to)) throw Object.assign(new Error('已存在同名附件'), { status: 409 });
  await fsp.rename(from, to);
  const replaced = await replaceAssetRefs(oldName, newName);
  return { name: newName, replaced };
}


/* ------------------------------------------------------------------ *
 *  附件图片尺寸：给预览里的 <img> 补 width/height，消掉滚动回流
 *  （纯读文件头，不解码像素；PNG / JPEG / GIF / WebP / BMP / SVG）
 * ------------------------------------------------------------------ */

function imageDimsFromBuffer(buf) {
  if (!buf || buf.length < 16) return null;
  // PNG：IHDR 里固定 8 字节签名后是长度+类型，宽高在偏移 16 / 20（大端）
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    if (buf.length < 24) return null;
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  // GIF：逻辑屏幕宽高在 6 / 8（小端）
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  // BMP
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return { w: Math.abs(buf.readInt32LE(18)), h: Math.abs(buf.readInt32LE(22)) };
  }
  // WebP：VP8 / VP8L / VP8X 三种块，宽高各有一套编码
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X' && buf.length >= 30) {
      return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === 'VP8 ' && buf.length >= 30) {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (kind === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  // JPEG：扫 SOFn 段
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i += 1; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return null;
  }
  return null;
}

function imageDimsFromSvg(text) {
  const tag = /<svg[^>]*>/i.exec(text);
  if (!tag) return null;
  const head = tag[0];
  const wAttr = /\swidth="([\d.]+)/.exec(head);
  const hAttr = /\sheight="([\d.]+)/.exec(head);
  if (wAttr && hAttr) return { w: Math.round(Number(wAttr[1])), h: Math.round(Number(hAttr[1])) };
  const vb = /viewBox="([-\d.\s]+)"/i.exec(head);
  if (vb) {
    const parts = vb[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) return { w: Math.round(parts[2]), h: Math.round(parts[3]) };
  }
  return null;
}

const assetMetaCache = new Map(); // name → { mtime, size, w, h }

/** 列出 assets 目录里图片的真实像素尺寸（按 name+mtime+size 缓存，重扫很便宜） */
async function scanAssetMeta() {
  let entries = [];
  try { entries = await fsp.readdir(ASSETS_DIR, { withFileTypes: true }); } catch { return {}; }
  const out = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (!/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) continue;
    const full = path.join(ASSETS_DIR, name);
    let stat;
    try { stat = await fsp.stat(full); } catch { continue; }
    const cached = assetMetaCache.get(name);
    if (cached && cached.mtime === stat.mtimeMs && cached.size === stat.size) {
      out[name] = [cached.w, cached.h];
      continue;
    }
    let dims = null;
    try {
      if (/\.svg$/i.test(name)) {
        dims = imageDimsFromSvg(await fsp.readFile(full, 'utf8'));
      } else {
        const fh = await fsp.open(full, 'r');
        try {
          const buf = Buffer.alloc(65536);
          const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
          dims = imageDimsFromBuffer(buf.subarray(0, bytesRead));
        } finally {
          await fh.close();
        }
      }
    } catch { dims = null; }
    if (dims && dims.w > 0 && dims.h > 0) {
      assetMetaCache.set(name, { mtime: stat.mtimeMs, size: stat.size, w: dims.w, h: dims.h });
      out[name] = [dims.w, dims.h];
    } else {
      assetMetaCache.delete(name);
    }
  }
  return out;
}

async function assetStats() {
  let files = 0;
  let bytes = 0;
  async function walk(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full); continue; }
      if (!entry.isFile()) continue;
      let stat;
      try { stat = await fsp.stat(full); } catch { continue; }
      files += 1;
      bytes += stat.size;
    }
  }
  await walk(ASSETS_DIR);
  return { assetFiles: files, assetBytes: bytes };
}

async function deleteOrphanAssets(names) {
  if (!Array.isArray(names)) throw Object.assign(new Error('参数不合法'), { status: 400 });
  const safe = [];
  for (const raw of names) {
    const name = String(raw || '');
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) {
      throw Object.assign(new Error(`文件名不合法：${name}`), { status: 400 });
    }
    safe.push(name);
  }
  let freed = 0;
  let deleted = 0;
  for (const name of safe) {
    const full = path.join(ASSETS_DIR, name);
    if (!full.startsWith(ASSETS_DIR)) continue;
    try {
      const stat = await fsp.stat(full);
      await fsp.rm(full, { force: true });
      freed += stat.size;
      deleted += 1;
    } catch { /* 已被删除 / 不存在则跳过 */ }
  }
  return { deleted, freedBytes: freed };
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
  invalidateNote(id);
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
  invalidateAllNotes();
  return id;
}

async function renameNote(oldId, newId) {
  if (oldId === newId) return { id: newId, links: 0 };
  if (fs.existsSync(notePath(newId))) {
    const err = new Error('已存在同名笔记');
    err.status = 409;
    throw err;
  }
  if (!fs.existsSync(notePath(oldId))) {
    throw Object.assign(new Error('笔记不存在'), { status: 404 });
  }
  // 短名有无歧义要在改名之前判断：改完之后 listNotes 里就没有老 id 了
  const baseOf = (id) => (String(id).includes('/') ? String(id).slice(String(id).lastIndexOf('/') + 1) : String(id));
  const oldBase = baseOf(oldId);
  const notes = await listNotes();
  const baseUnique = notes.every((n) => n.id === oldId || baseOf(n.id) !== oldBase);

  const target = notePath(newId);
  const dir = path.dirname(target);
  if (dir !== NOTES_DIR) await fsp.mkdir(dir, { recursive: true });
  await fsp.rename(notePath(oldId), target);
  invalidateNote(oldId);
  const links = await replaceWikiLinks(oldId, newId, { baseUnique });
  return { id: newId, links: links.count };
}

/** 列出全部分类（文件夹）路径，供侧栏树使用 */
/* ---------- 手动排序：notes/.order.json 记录各父级下笔记 / 子分类的先后 ---------- */

let orderCache = null;

async function readOrder() {
  if (orderCache) return orderCache;
  try {
    const raw = await fsp.readFile(ORDER_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    orderCache = {
      notes: (parsed && parsed.notes) || {},
      folders: (parsed && parsed.folders) || {},
    };
  } catch {
    orderCache = { notes: {}, folders: {} };
  }
  return orderCache;
}

async function writeOrder() {
  await fsp.writeFile(ORDER_FILE, JSON.stringify(orderCache, null, 2), 'utf8');
}

/** 设置某父级下一类条目的完整有序 id 列表；顺带清掉空父级 */
async function saveOrderEntry(kind, parent, ids) {
  const order = await readOrder();
  const bucket = kind === 'folder' ? order.folders : order.notes;
  const clean = [...new Set((Array.isArray(ids) ? ids : []).filter(Boolean))];
  if (clean.length) bucket[parent || ''] = clean;
  else delete bucket[parent || ''];
  await writeOrder();
  return order;
}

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
  if (newId === src) return { id: newId, links: 0 };
  if (fs.existsSync(notePath(newId))) {
    throw Object.assign(new Error('目标分类里已有同名笔记'), { status: 409 });
  }
  await fsp.rename(notePath(src), notePath(newId));
  invalidateNote(src);
  // 移动只改路径、不改短名，所以只需把 [[完整id]] 换掉
  const links = await replaceWikiLinks(src, newId, { baseUnique: false });
  return { id: newId, links: links.count };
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
  // 先把分类下所有笔记的老 id 收集出来（改完就找不到了）
  const moved = [];
  async function collect(dir, prefix) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'assets' || entry.name === '.history') continue;
        await collect(full, `${prefix}/${entry.name}`);
        continue;
      }
      if (entry.name.toLowerCase().endsWith('.md')) moved.push(`${prefix}/${entry.name.slice(0, -3)}`);
    }
  }
  await collect(src, from);

  await fsp.mkdir(path.dirname(dst), { recursive: true });
  await fsp.rename(src, dst);
  invalidateAllNotes();
  // 每个笔记的完整 id 变了（短名不变），把全库 [[老完整id]] 一起换掉
  const rules = moved.map((oldId) => [oldId, `${to}${oldId.slice(from.length)}`]);
  const links = await applyWikiRules(rules);
  return { path: to, links: links.count };
}

/* ------------------------------------------------------------------ *
 *  零依赖 ZIP 打包（STORE 不压缩，仅用于本地整库备份）
 *  条目 = { name: 正斜杠相对路径, data: Buffer }；文件名按 UTF-8 写入。
 * ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function dosDateTime(date) {
  const d = date || new Date();
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const dt = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0xf) << 5) | (d.getDate() & 0x1f);
  return { time: time & 0xffff, date: dt & 0xffff };
}

function buildZip(entries) {
  const { time, date } = dosDateTime(new Date());
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const data = e.data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);            // 解压所需版本
    local.writeUInt16LE(0x0800, 6);        // 文件名 UTF-8
    local.writeUInt16LE(0, 8);             // method: STORE
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);   // 压缩后大小
    local.writeUInt32LE(data.length, 22);   // 原始大小
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);            // extra 长度
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);          // 制作版本
    central.writeUInt16LE(20, 6);          // 解压所需版本
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);          // extra
    central.writeUInt16LE(0, 32);          // comment
    central.writeUInt16LE(0, 34);          // 起始盘
    central.writeUInt16LE(0, 36);          // 内部属性
    central.writeUInt32LE(0, 38);          // 外部属性
    central.writeUInt32LE(offset, 42);     // 本地头偏移
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const cdStart = offset;
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

/** 收集整库备份条目：现存 .md 笔记 + assets 附件；跳过 .trash / .history / 点开头目录 */
async function collectBackupEntries() {
  const entries = [];

  async function walkNotes(dir, relPrefix) {
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (rel === 'assets') continue;     // 附件单独整目录打包
        await walkNotes(full, rel);
        continue;
      }
      if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.md')) continue;
      entries.push({ name: `notes/${rel}`, data: await fsp.readFile(full) });
    }
  }

  async function walkAssets(dir, relPrefix) {
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) { await walkAssets(full, rel); continue; }
      if (!ent.isFile()) continue;
      entries.push({ name: `notes/assets/${rel}`, data: await fsp.readFile(full) });
    }
  }

  await walkNotes(NOTES_DIR, '');
  await walkAssets(ASSETS_DIR, '');

  const noteCount = entries.filter((e) => e.name.startsWith('notes/') && !e.name.startsWith('notes/assets/')).length;
  const assetCount = entries.filter((e) => e.name.startsWith('notes/assets/')).length;
  const totalBytes = entries.reduce((s, e) => s + e.data.length, 0);
  const manifest = {
    app: 'NoteBook',
    exportedAt: new Date().toISOString(),
    noteCount,
    assetCount,
    totalBytes,
    entries: entries.map((e) => e.name),
  };
  entries.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') });
  return entries;
}

/* ------------------------------------------------------------------ *
 *  零依赖 ZIP 解包（导入备份用）
 *  支持 STORE(0) 与 DEFLATE(8)，拒绝 Zip64；只读不改磁盘。
 * ------------------------------------------------------------------ */

const RESTORE_MAX_ENTRIES = 20000;
const RESTORE_MAX_BYTES = 512 * 1024 * 1024;

function findEocd(buf) {
  const stop = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= stop; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('不是有效的 zip 文件');
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('不是有效的 zip（找不到目录结尾标记）');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('暂不支持 Zip64，请用 NoteBook 导出的备份');
  }
  if (count > RESTORE_MAX_ENTRIES) throw new Error(`条目太多（${count}），超过 ${RESTORE_MAX_ENTRIES} 上限`);
  if (cdOffset + cdSize > buf.length) throw new Error('zip 目录越界，文件可能已损坏');

  const files = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 目录项损坏');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + cmtLen;

    if (flags & 0x0001) throw new Error('不支持加密的 zip');
    if (name.endsWith('/')) continue;                 // 目录项
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) {
      throw new Error(`zip 局部头损坏：${name}`);
    }
    const start = localOff + 30 + buf.readUInt16LE(localOff + 26) + buf.readUInt16LE(localOff + 28);
    if (start + csize > buf.length) throw new Error(`zip 数据越界：${name}`);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      try {
        data = zlib.inflateRawSync(raw, { maxOutputLength: usize + 1024 });
      } catch (err) {
        throw new Error(`解压失败：${name}（${err.message}）`);
      }
    } else continue;                                   // 其它压缩方式直接跳过
    files.push({ name, data });
  }
  return files;
}

/** 备份条目名 → { kind, id } ；不认识的返回 null */
function classifyBackupName(rawName) {
  let name = String(rawName || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!name || name.endsWith('/')) return null;
  const segs = name.split('/');
  if (segs.some((s) => !s || s.startsWith('.') || s === '__MACOSX')) return null;
  if (segs[0] === 'notes') name = segs.slice(1).join('/');
  if (!name) return null;
  if (name === 'manifest.json' || name.toLowerCase() === 'desktop.ini' || name === 'Thumbs.db') return null;
  if (name.startsWith('assets/')) {
    const asset = name.slice('assets/'.length);
    if (!asset || asset.includes('/')) return { kind: 'asset-invalid', name: asset };
    return { kind: 'asset', name: asset };
  }
  if (!name.toLowerCase().endsWith('.md')) return { kind: 'other', name };
  const id = normalizeId(name.slice(0, -3));
  if (!id) return { kind: 'note-invalid', name };
  return { kind: 'note', id };
}

/** 覆盖前把磁盘上的旧版本塞进 .history，导入覆盖也能回退 */
async function archiveBeforeImport(id) {
  let cur;
  try { cur = await fsp.readFile(notePath(id), 'utf8'); } catch { return; }
  if (!cur.trim()) return;
  const dir = historyDir(id);
  await fsp.mkdir(dir, { recursive: true });
  const base = `${localStamp(new Date())}-导入前`;
  let file = `${base}.md`;
  let i = 1;
  while (fs.existsSync(path.join(dir, file))) { i += 1; file = `${base}-${i}.md`; }
  await fsp.writeFile(path.join(dir, file), cur, 'utf8');
}

/** 同名笔记的「保留两份」名字：A → A（导入） → A（导入2） */
function importedName(id, n) {
  const idx = id.lastIndexOf('/');
  const dir = idx >= 0 ? id.slice(0, idx + 1) : '';
  const base = idx >= 0 ? id.slice(idx + 1) : id;
  const suffix = n === 1 ? '（导入）' : `（导入${n}）`;
  return normalizeId(`${dir}${base}${suffix}`);
}

/**
 * 从备份 zip 还原：mode = skip | rename | overwrite，dry=true 只统计不落盘。
 */
async function restoreBackupZip(buf, { mode = 'skip', dry = false } = {}) {
  if (!['skip', 'rename', 'overwrite'].includes(mode)) mode = 'skip';
  const files = readZip(buf);
  const result = {
    mode,
    dry,
    files: files.length,
    notes: { added: 0, renamed: 0, overwritten: 0, skipped: 0, invalid: 0 },
    assets: { added: 0, renamed: 0, skipped: 0 },
    conflicts: [],
    manifest: null,
    bytes: 0,
  };
  if (files.reduce((s, f) => s + f.data.length, 0) > RESTORE_MAX_BYTES) {
    throw new Error('备份解包后超过 512MB，请分批导入');
  }

  const touched = new Set();
  for (const file of files) {
    if (file.name === 'manifest.json' && !result.manifest) {
      try { result.manifest = JSON.parse(file.data.toString('utf8')); } catch { /* 忽略坏 manifest */ }
      continue;
    }
    const hit = classifyBackupName(file.name);
    if (!hit) continue;

    if (hit.kind === 'note-invalid') { result.notes.invalid += 1; continue; }
    if (hit.kind === 'asset-invalid') { continue; }   // 附件目录里夹子目录，不认识就跳过
    if (hit.kind === 'other') continue;

    if (hit.kind === 'asset') {
      const name = path.basename(hit.name);
      if (!name || name.startsWith('.') || /[\\/]/.test(name)) continue;
      const full = path.join(ASSETS_DIR, name);
      if (fs.existsSync(full)) {
        let same = false;
        try { same = Buffer.compare(await fsp.readFile(full), file.data) === 0; } catch { /* 读不到就当不同 */ }
        if (same) { result.assets.skipped += 1; continue; }
        // 同名不同内容：加后缀，别覆盖已有附件（可能被别的笔记引用）
        const ext = path.extname(name);
        const stem = name.slice(0, name.length - ext.length);
        let n = 2;
        let alt = `${stem}-${n}${ext}`;
        while (fs.existsSync(path.join(ASSETS_DIR, alt))) { n += 1; alt = `${stem}-${n}${ext}`; }
        if (!dry) await fsp.mkdir(ASSETS_DIR, { recursive: true });
        if (!dry) await fsp.writeFile(path.join(ASSETS_DIR, alt), file.data);
        result.assets.renamed += 1;
        continue;
      }
      if (!dry) {
        await fsp.mkdir(ASSETS_DIR, { recursive: true });
        await fsp.writeFile(full, file.data);
      }
      result.assets.added += 1;
      result.bytes += file.data.length;
      continue;
    }

    // 笔记
    const id = hit.id;
    if (touched.has(id)) { result.notes.skipped += 1; continue; }
    touched.add(id);
    const exists = fs.existsSync(notePath(id));
    if (!exists) {
      if (!dry) await writeNote(id, file.data.toString('utf8'));
      result.notes.added += 1;
      result.bytes += file.data.length;
      continue;
    }
    if (result.conflicts.length < 30) result.conflicts.push(id);
    if (mode === 'skip') { result.notes.skipped += 1; continue; }
    if (mode === 'overwrite') {
      if (!dry) {
        await archiveBeforeImport(id);
        await writeNote(id, file.data.toString('utf8'));
      }
      result.notes.overwritten += 1;
      continue;
    }
    // rename：保留两份
    let n = 1;
    let alt = importedName(id, n);
    while (!alt || fs.existsSync(notePath(alt))) { n += 1; alt = importedName(id, n); }
    if (!dry) await writeNote(alt, file.data.toString('utf8'));
    result.notes.renamed += 1;
  }

  if (!dry) {
    invalidateAllNotes();
    if (result.notes.added || result.notes.renamed || result.notes.overwritten) {
      readOrder().catch(() => {});
    }
  }
  return result;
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
        reject(Object.assign(new Error('附件超过 200MB'), { status: 413 }));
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

let restoreRunning = false;   // 导入备份期间挡住并发请求，避免两次导入互相覆盖

async function handleApi(req, res, url) {
  const route = url.pathname;
  const idParam = url.searchParams.get('id');
  const pathParam = url.searchParams.get('path');

  // 上传图片（粘贴截图 / 拖入图片时调用）
  if (route === '/api/assets' && req.method === 'POST') {
    const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = ASSET_TYPES[rawType] || extFromFileName(req.headers['x-file-name']);
    if (!ext) return sendJson(res, 400, { error: '只支持图片 / 视频 / 音频 / PDF / 压缩包' });
    const buf = await readRawBody(req);
    if (!buf.length) return sendJson(res, 400, { error: '文件为空' });
    if (!sniffAsset(ext, buf)) return sendJson(res, 400, { error: `文件头与 ${ext} 类型不符，已拒绝` });
    // 按内容 sha256 前 16 位命名：相同附件重复上传直接复用，不产生第二份
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const name = `${hash}${ext}`;
    const full = path.join(ASSETS_DIR, name);
    if (!fs.existsSync(full)) await fsp.writeFile(full, buf);
    return sendJson(res, 201, { path: `assets/${name}`, url: `/assets/${name}` });
  }

  // 列表
  if (route === '/api/notes' && req.method === 'GET') {
    return sendJson(res, 200, await listNotes());
  }

  // 标签汇总（篇数）
  if (route === '/api/tags' && req.method === 'GET') {
    return sendJson(res, 200, await tagSummary());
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

  // 实时事件流：外部程序改动笔记时由服务端主动推送，页面不再定时轮询
  if (route === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    res.write(`data: ${JSON.stringify({ type: 'hello', at: Date.now() })}\n\n`);
    sseClients.add(res);
    lastActivity = Date.now();
    hasClient = true;
    // 连接断了就摘掉，别把已死的 socket 留在集合里
    const drop = () => { sseClients.delete(res); };
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
    return;   // 不 end()，连接一直挂着
  }

  // 窗口关闭信标
  if (route === '/api/shutdown' && (req.method === 'POST' || req.method === 'GET')) {
    scheduleShutdown();
    return sendJson(res, 200, { ok: true });
  }

  if (route === '/api/notes/info' && req.method === 'GET') {
    return sendJson(res, 200, { dir: NOTES_DIR, port: PORT });
  }

  // 整库备份：全部现存 .md + assets 附件打成一个 zip 下载（不含 .trash / .history）
  if (route === '/api/backup' && req.method === 'GET') {
    try {
      const entries = await collectBackupEntries();
      const zip = buildZip(entries);
      const stamp = localStamp(new Date());
      const fname = `notebook-backup-${stamp}.zip`;
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': zip.length,
        'Content-Disposition': `attachment; filename="notebook-backup-${stamp}.zip"; filename*=UTF-8''${encodeURIComponent(fname)}`,
        'Cache-Control': 'no-store',
      });
      res.end(zip);
      log(`整库备份导出：${entries.length - 1} 个文件，${(zip.length / 1024).toFixed(1)} KB`);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 整库还原：上传备份 zip；?dry=1 只预览，?mode=skip|rename|overwrite 决定同名笔记怎么处理
  if (route === '/api/restore' && req.method === 'POST') {
    if (restoreRunning) return sendJson(res, 409, { error: '上一次导入还没结束，稍等一下' });
    restoreRunning = true;
    try {
      const dry = url.searchParams.get('dry') === '1';
      const mode = String(url.searchParams.get('mode') || 'skip');
      const buf = await readRawBody(req, RESTORE_MAX_BYTES);
      if (!buf.length) return sendJson(res, 400, { error: '没有收到文件内容' });
      const result = await restoreBackupZip(buf, { mode, dry });
      if (!dry) {
        const n = result.notes;
        log(`整库导入(${mode})：新增 ${n.added} / 保留两份 ${n.renamed} / 覆盖 ${n.overwritten} / 跳过 ${n.skipped}；附件 +${result.assets.added}`);
      }
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 400, { error: err.message || '导入失败' });
    } finally {
      restoreRunning = false;
    }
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

  // 反向链接：哪些笔记用 [[双链]] 引用了当前这篇；顺带给出「提到但没链接」的行
  if (route === '/api/backlinks' && req.method === 'GET') {
    const id = normalizeId(idParam);
    if (!id) return sendJson(res, 400, { error: '笔记名不合法' });
    try {
      const data = await scanBacklinks(id);
      data.mentions = await scanMentions(id);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 孤立笔记：按「有链接 / 有标签」分桶，给定期清理用
  if (route === '/api/notes/orphans' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await scanOrphanNotes());
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 孤儿附件：未被任何现存 / 回收站笔记引用的 assets 文件
  if (route === '/api/assets/orphans' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await scanAssets(url.searchParams.get('all') === '1'));
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 附件图片尺寸表：预览渲染时给 <img> 补 width/height，避免图片加载完页面跳一下
  if (route === '/api/assets/meta' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await scanAssetMeta());
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 附件改名（保留扩展名），并把全库引用一并替换
  if (route === '/api/assets/rename' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const result = await renameAsset(String(body.name || ''), String(body.to || ''));
      log(`附件改名 ${body.name} → ${result.name}，更新 ${result.replaced.length} 篇笔记`);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/assets/orphans/delete' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const result = await deleteOrphanAssets(body.names);
      log(`清理孤儿附件：删除 ${result.deleted} 个，释放 ${(result.freedBytes / 1024).toFixed(1)} KB`);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/stats' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await assetStats());
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // 关系图谱：节点（笔记）+ 边（双链），只读聚合
  if (route === '/api/graph' && req.method === 'GET') {
    try {
      return sendJson(res, 200, await buildGraph());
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
      return sendJson(res, 200, { ok: true, id, mtime, tags: extractTags(body.content) });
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
    const out = await renameNote(oldId, newId);
    return sendJson(res, 200, { id: out.id, links: out.links });
  }

  // 新建分类（知识库 / 分类都是文件夹）
  // 手动排序：读取 / 保存各父级下笔记、子分类的先后顺序
  if (route === '/api/order' && req.method === 'GET') {
    const order = await readOrder();
    return sendJson(res, 200, order);
  }

  if (route === '/api/order' && req.method === 'POST') {
    const body = await readBody(req);
    const kind = body.kind === 'folder' ? 'folder' : 'note';
    const parent = typeof body.parent === 'string' ? body.parent : '';
    if (!Array.isArray(body.ids)) return sendJson(res, 400, { error: 'ids 必须是数组' });
    try {
      const order = await saveOrderEntry(kind, parent, body.ids);
      return sendJson(res, 200, { ok: true, order });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (route === '/api/folders' && req.method === 'GET') {
    return sendJson(res, 200, { folders: await listFolders() });
  }

  // 批量加标签：给多篇正文末尾追加 #tag（已带的跳过，返回逐篇结果）
  if (route === '/api/notes/tag' && req.method === 'POST') {
    const body = await readBody(req);
    const tag = String(body.tag || '').trim().replace(/^#+/, '');
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!tag) return sendJson(res, 400, { error: '标签不能为空' });
    if (/[\s#|]/.test(tag)) return sendJson(res, 400, { error: '标签里不能有空格、# 或 |' });
    if (!ids.length) return sendJson(res, 400, { error: '没有选中的笔记' });
    const out = { ok: 0, skipped: 0, failed: 0, changed: [] };
    const needle = new RegExp(`(^|\\s)#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`);
    for (const raw of ids) {
      const id = normalizeId(raw);
      if (!id) { out.failed += 1; continue; }
      try {
        const { content } = await readNote(id);
        if (needle.test(content)) { out.skipped += 1; continue; }
        await writeNote(id, `${content.replace(/\s*$/, '')}\n\n#${tag}\n`);
        out.ok += 1;
        out.changed.push(id);
      } catch {
        out.failed += 1;
      }
    }
    log(`批量加标签 #${tag}：成功 ${out.ok}，本来就有 ${out.skipped}，失败 ${out.failed}`);
    return sendJson(res, 200, out);
  }

  // 在系统文件管理器里定位：只允许 notes 目录内的路径，防止拿它当任意文件浏览器
  if (route === '/api/reveal' && req.method === 'POST') {
    const body = await readBody(req);
    const raw = typeof body.path === 'string' ? body.path.trim() : '';
    if (!raw) return sendJson(res, 400, { error: '缺少路径' });
    if (path.isAbsolute(raw)) return sendJson(res, 400, { error: '路径必须是 notes 下的相对路径' });
    const abs = path.resolve(NOTES_DIR, raw.replace(/^[\\/]+/, ''));
    const rel = path.relative(NOTES_DIR, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return sendJson(res, 400, { error: '路径必须落在 notes 目录内' });
    }
    let st;
    try {
      st = await fs.promises.stat(abs);
    } catch {
      return sendJson(res, 404, { error: '文件或目录不存在' });
    }
    // dryRun 只回报绝对路径（前端复制路径用），不弹资源管理器
    if (body.dryRun === true) return sendJson(res, 200, { ok: true, path: abs });
    try {
      if (process.platform === 'win32') {
        if (st.isDirectory()) execFile('explorer.exe', [abs]);
        else execFile('explorer.exe', [`/select,${abs}`]);
      } else if (process.platform === 'darwin') {
        execFile('open', st.isDirectory() ? [abs] : ['-R', abs]);
      } else {
        execFile('xdg-open', [st.isDirectory() ? abs : path.dirname(abs)]);
      }
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
    log(`资源管理器定位 ${abs}`);
    return sendJson(res, 200, { ok: true, path: abs });
  }

  if (route === '/api/folder' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const p = await createFolder(body.path);      log(`新建分类 ${p}`);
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
      const out = await renameFolder(body.path, body.name);
      log(`分类改名 ${body.path} → ${out.path}，同步双链 ${out.links} 处`);
      return sendJson(res, 200, { path: out.path, links: out.links });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  // 移动笔记 / 分类到别的分类
  if (route === '/api/note/move' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const out = await moveNote(body.id, body.toFolder);
      log(`移动笔记 → ${out.id}，同步双链 ${out.links} 处`);
      return sendJson(res, 200, { id: out.id, links: out.links });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  if (route === '/api/folder/move' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const out = await moveFolder(body.path, body.toFolder);
      log(`移动分类 → ${out.path}，同步双链 ${out.links} 处`);
      return sendJson(res, 200, { path: out.path, links: out.links });
    } catch (err) {
      return sendJson(res, err.status || 500, { error: err.message });
    }
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

/* ------------------------------------------------------------------ *
 *  静态资源
 * ------------------------------------------------------------------ */

async function serveStatic(req, res, pathname) {
  const decoded = decodeURIComponent(pathname);
  const isAsset = decoded.startsWith('/assets/');
  const baseDir = isAsset ? ASSETS_DIR : PUBLIC_DIR;
  const rel = isAsset
    ? decoded.slice('/assets/'.length)
    : (decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, ''));
  const file = path.join(baseDir, rel);
  if (!file.startsWith(baseDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('forbidden');
  }
  try {
    const data = await fsp.readFile(file);
    const size = data.length;
    const mime = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const hdrs = {
      'Content-Type': mime,
      'Cache-Control': isAsset ? 'max-age=86400' : 'no-store',
      'Accept-Ranges': 'bytes',
    };
    // Range 支持：浏览器内置 PDF 阅读器必须靠它分块加载，
    // 否则会拿 200 全量重试，在 iframe 里表现为反复重新加载
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    if (m && (m[1] || m[2])) {
      let start;
      let end;
      if (m[1]) {
        start = Number(m[1]);
        end = m[2] ? Number(m[2]) : size - 1;
      } else {
        start = Math.max(0, size - Number(m[2]));
        end = size - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
        res.writeHead(416, { ...hdrs, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 });
        return res.end();
      }
      if (end > size - 1) end = size - 1;
      res.writeHead(206, { ...hdrs, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      return res.end(data.subarray(start, end + 1));
    }
    res.writeHead(200, { ...hdrs, 'Content-Length': size });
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
  if (process.env.NOTEBOOK_KEEPALIVE === '1' || process.env.LOCALNOTE_KEEPALIVE === '1') return;
  if (shutdownPending) return;
  shutdownPending = true;
  const beaconAt = Date.now();
  setTimeout(() => {
    shutdownPending = false;
    // 还有 SSE 长连接挂着就说明页面还在（用户点了"取消"或只是刷新），不退出
    if (sseClients.size > 0) return;
    if (lastActivity <= beaconAt + 200) {
      log('窗口已关闭，NoteBook 服务退出。');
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
    if ((process.env.NOTEBOOK_KEEPALIVE !== '1' && process.env.LOCALNOTE_KEEPALIVE !== '1')) {
      log('长时间没有客户端心跳，NoteBook 服务退出。');
      process.exit(0);
    }
  }
}, 30000).unref();

/* ------------------------------------------------------------------ *
 *  实时通知：fs.watch 监听笔记目录，经 SSE 推给页面
 *  取代原来的「每 2.5 秒查一次 mtime + 每 4 秒一次心跳」
 * ------------------------------------------------------------------ */

const sseClients = new Set();

function sseSend(payload) {
  if (!sseClients.size) return;
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(frame); } catch { sseClients.delete(res); }
  }
}

// 每 20 秒一个注释帧：保活连接，同时顺手刷新「客户端还活着」的时间戳
setInterval(() => {
  if (!sseClients.size) return;
  lastActivity = Date.now();
  for (const res of sseClients) {
    try { res.write(': ping\n\n'); } catch { sseClients.delete(res); }
  }
}, 20000).unref();

let watchTimer = null;
let pendingIds = new Set();
let pendingStructural = false;

function flushWatch() {
  watchTimer = null;
  if (!pendingIds.size && !pendingStructural) return;
  const ids = [...pendingIds];
  const structural = pendingStructural;
  pendingIds = new Set();
  pendingStructural = false;
  sseSend({ type: 'fs', ids, structural, at: Date.now() });
}

/** 文件名 → 笔记 id；隐藏目录（.history / .trash）、assets、非 .md 一律不管 */
function noteIdFromWatchName(name) {
  const rel = String(name).replace(/\\/g, '/');
  if (!rel.endsWith('.md')) return null;
  const segs = rel.split('/');
  if (segs.some((s) => !s || s.startsWith('.'))) return null;
  if (segs[0] === 'assets') return null;
  return rel.slice(0, -3);
}

let notesWatcher = null;

function startWatcher() {
  if (notesWatcher) return notesWatcher;
  try {
    notesWatcher = fs.watch(NOTES_DIR, { recursive: true }, (evt, filename) => {
      if (!filename) {
        pendingStructural = true;
      } else {
        const id = noteIdFromWatchName(filename);
        if (id) {
          pendingIds.add(id);
          // rename 在 fs.watch 里同时表示「新建 / 删除 / 改名」，列表结构要跟着刷
          if (evt === 'rename') pendingStructural = true;
        } else {
          const segs = String(filename).replace(/\\/g, '/').split('/');
          const quiet = segs.some((s) => s.startsWith('.')) || segs[0] === 'assets';
          if (!quiet) pendingStructural = true;   // 新建 / 删除分类目录
        }
      }
      if (watchTimer) return;
      watchTimer = setTimeout(flushWatch, 220);
    });
    notesWatcher.on('error', (err) => log(`目录监听出错：${err.message}`));
    log(`已监听笔记目录改动：${NOTES_DIR}`);
  } catch (err) {
    log(`目录监听启动失败（外部改动靠手动刷新）：${err.message}`);
  }
  return notesWatcher;
}

function stopWatcher() {
  if (watchTimer) { clearTimeout(watchTimer); watchTimer = null; }
  if (!notesWatcher) return;
  try { notesWatcher.close(); } catch { /* 已经关了 */ }
  notesWatcher = null;
}

const server = http.createServer(async (req, res) => {
  lastActivity = Date.now();
  hasClient = true;
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return await serveStatic(req, res, url.pathname);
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
  if (process.env.NOTEBOOK_NO_OPEN === '1' || process.env.LOCALNOTE_NO_OPEN === '1' || windowOpened) return;
  windowOpened = true;
  const url = `http://${HOST}:${PORT}/`;
  const candidates = [
    process.env.NOTEBOOK_BROWSER || process.env.LOCALNOTE_BROWSER,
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
  const profile = path.join(process.env.LOCALAPPDATA || ROOT, 'NoteBookProfile');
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
    log(`端口 ${PORT} 已被占用：NoteBook 可能已经在运行，直接打开窗口。`);
    openWindow();
    setTimeout(() => process.exit(0), 1500);
    return;
  }
  log(`服务启动失败：${err.message}`);
  process.exit(1);
});

/** 冷启动后台预热：把现存笔记逐篇读入内存缓存并建好倒排索引，避免千篇规模时首次列表 / 搜索一波读盘。
 *  不阻塞启动接口；预热期间到来的请求走既有懒加载兜底，不漏召回。 */
async function warmupCache() {
  const t = Date.now();
  try {
    const notes = await listNotes();
    log(`预热完成：${notes.length} 篇已入缓存与索引，耗时 ${Date.now() - t} ms`);
  } catch (err) {
    log(`预热失败（不影响使用，按需懒加载）：${err.message}`);
  }
}

// 只有直接运行（node server.js）才监听端口；被测试 require 时只导出函数，不占端口
if (require.main === module) {
  server.listen(PORT, HOST, () => {
    log('NoteBook 已启动');
    log(`  地址：http://${HOST}:${PORT}`);
    log(`  笔记目录：${NOTES_DIR}`);
    log('  关闭窗口后服务会自动退出');
    openWindow();
    startWatcher();
    // 延后片刻再后台预热，先把窗口 / 首屏放出去
    setTimeout(() => { warmupCache(); }, 300);
    // 启动时清一次历史版本（超过全库上限就按最老优先删）
    setTimeout(() => { pruneHistoryGlobal({ force: true }).catch(() => {}); }, 1200);
  });
}

module.exports = {
  // 路径与命名
  normalizeSegment,
  normalizeId,
  notePath,
  MAX_ID_LENGTH,
  // 正文解析
  makePreview,
  extractTags,
  // 附件
  ASSET_REF_RE,
  collectAssetRefs,
  checkAssetName,
  replaceAssetRefs,
  renameAsset,
  sniffAsset,
  // 附件图片尺寸 / 历史版本清理
  imageDimsFromBuffer,
  imageDimsFromSvg,
  scanAssetMeta,
  pruneHistoryGlobal,
  // 双链
  applyWikiRules,
  replaceWikiLinks,
  wikiTarget,
  // 笔记操作（测试里直接调，验证磁盘结果）
  listNotes,
  readNote,
  writeNote,
  renameNote,
  moveNote,
  createNote,
  trashNote,
  renameFolder,
  moveFolder,
  createFolder,
  // 链接分析（测试里直接调，免起服务）
  scanBacklinks,
  scanMentions,
  scanOrphanNotes,
  // 搜索（语法解析与全文检索）
  searchNotes,
  parseSearchQuery,
  parseTimeBoundary,
  // 打包
  buildZip,
  // 打包还原（导入备份）
  readZip,
  restoreBackupZip,
  classifyBackupName,
  // 实时事件（测试里验证 fs.watch → SSE 链路）
  noteIdFromWatchName,
  startWatcher,
  stopWatcher,
  sseClients,
  httpServer: server,
  // 常量（测试断言用）
  NOTES_DIR,
  TRASH_DIR,
  ASSETS_DIR,
};
