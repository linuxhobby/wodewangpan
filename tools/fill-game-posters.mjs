#!/usr/bin/env node
/**
 * 批量补全 data/game.yaml 缺失海报（Steam 官方竖版图源）。
 *
 * 决策链依据 AGENTS.md §8「游戏（game-）：官网包装图优先」：
 *   Steam 商店竖版海报 = 发行方在 Steam 上架的官方素材，属第一手图源；
 *   下载后用 sharp 统一 480×720（2:3），写入 image 字段。
 *   Steam 未命中的条目不硬凑，交给后续 TMDB / 官网 / 自绘流程单独处理。
 *
 * 防搜错：tags 中提取的英文名与 Steam 返回名做归一化相似度校验，低于阈值直接跳过并报告。
 * 防坏图：下载后 file 语义校验（JPEG magic）+ sharp 解码验证，HTML/占位图一律不入库。
 * 写入：只在目标条目 added: 行后插入 `image: <id>.jpg`，逐行保留原 LF 行尾。
 *
 * 用法：
 *   node tools/fill-game-posters.mjs --dry-run                  # 只探测匹配，不下载不写盘
 *   node tools/fill-game-posters.mjs --limit 20                 # 只处理前 20 条
 *   node tools/fill-game-posters.mjs --ids game-114,game-115    # 指定条目
 *   node tools/fill-game-posters.mjs                            # 处理全部缺失条目
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { execFileSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const YAML = path.join(REPO, 'data', 'game.yaml');
const IMGDIR = path.join(REPO, 'static', 'images', 'game');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const DRY = argv.includes('--dry-run');
const USE_MAP = argv.includes('--map'); // 用人工核验的 tools/game-poster-map.json，跳过算法搜索
const LIMIT = Number(arg('limit', '0')) || 0;
const IDS = arg('ids', '').split(',').filter(Boolean);
const MIN_SIM = Number(arg('min-sim', '0.90'));
const MAP = USE_MAP ? JSON.parse(fs.readFileSync(path.join(REPO, 'tools', 'game-poster-map.json'), 'utf8')) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 开发商 / 平台 / 通用词，不作为游戏名候选
const STOP = /^(nintendo|nintendo switch|switch|playstation|ps4|ps5|pc|pc移植|macos|windows|steam|roguelike|roguelite|arpg|rpg|stg|dmg|zip|nsp|tf card|collection|vol|series|inc|studio|studios|games|game|soft|works|team|ltd|co|outright games|torpor games|zen studios|leap studio|focuspoint|jupiter|taito|sega|capcom|nintendo switch online)$/i;

function englishCandidates(tags) {
  return tags
    // 长度 >=5：单字母/短词（Key、Tekken、GRIME）被长名包含会造成误匹配
    .filter((t) => /^[A-Za-z0-9 &:'\-\.]+$/.test(t) && /[A-Za-z]{3}/.test(t) && t.length >= 5)
    .filter((t) => !STOP.test(t.trim()))
    .sort((a, b) => b.length - a.length);
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  // 数字必须一致：铁拳6(Tekken 6) 与 TEKKEN 8 只差数字，不能靠剥离数字蒙混过关。
  const dx = (x.match(/\d+/g) || []).join('');
  const dy = (y.match(/\d+/g) || []).join('');
  if (dx && dy && dx !== dy) return 0.3;
  // 包含关系要小心：短名被长名包含常是误匹配（CarGo→Cargo Hunters、Level 5→Level 5C、
  // Tears of the Kingdom→Tears of the Lost Kingdom）。只有长度足够接近才认。
  const short = x.length <= y.length ? x : y;
  const long = x.length <= y.length ? y : x;
  if (long.includes(short)) {
    const ratio = short.length / long.length;
    if (ratio >= 0.86) return 0.95;
    return 0.4 + ratio * 0.2; // 压到阈值以下，交人工确认
  }
  const d = levenshtein(x, y);
  return Math.max(0, 1 - d / Math.max(x.length, y.length));
}

function curl(url, extra = []) {
  return execFileSync('curl', ['-s', '--max-time', '25', '-A', UA, ...extra, url], {
    encoding: 'utf8', maxBuffer: 8e6, stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function steamSearch(q) {
  try {
    const raw = curl(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`);
    const j = JSON.parse(raw);
    return (j.items || []).filter((x) => x.type === 'app').slice(0, 6);
  } catch { return []; }
}

// 候选名是结果名的「完整词前缀」时回收（副标题拉低分数导致的误杀）：
//   Vagrus → Vagrus - The Riven Realms / Dreadrock 2 → Dungeons of Dreadrock 2 ... The Dead King's Secret
// 下个字符必须是词边界，避免 CarGo→Cargo Hunters、Tears of the Kingdom→Tears of the Lost Kingdom 这类误配。
const SUBTITLE = /\s*[-–—:：]\s*|\bthe\b|\blegacy\b|\bremaster\w*\b|\bedition\b|\bcollection\b|\banniversary\b|\bdefinitive\b/i;
function strongPrefix(cand, name) {
  const a = norm(cand), b = norm(name);
  if (a.length < 5 || !b.startsWith(a)) return false;
  if (a === b) return false;
  // 结果名多出的部分必须看起来像副标题，而不是另一个实义词（Cargo→Cargo Hunters 的 Hunters）
  const rest = name.slice(cand.length).trim();
  return SUBTITLE.test(rest) && rest.length > 0;
}

function pickMatch(cands, items) {
  let best = null;
  for (const c of cands) {
    for (const it of items) {
      let sim = similarity(c, it.name);
      if (sim < MIN_SIM && strongPrefix(c, it.name)) sim = 0.9; // 回收副标题误杀
      if (!best || sim > best.sim) best = { cand: c, name: it.name, id: it.id, sim, prefix: strongPrefix(c, it.name) };
    }
  }
  return best;
}

function isJpeg(file, min = 8000) {
  try {
    if (fs.statSync(file).size < min) return false;
    const h = fs.readFileSync(file).subarray(0, 3);
    return h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;
  } catch { return false; }
}

function fetchTo(u, out) {
  try {
    execFileSync('curl', ['-s', '-L', '--max-time', '40', '-o', out, '-w', '%{http_code}', u], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    });
    return isJpeg(out);
  } catch { return false; }
}

// 取 Steam 官方素材。优先竖版 library_600x900；新版 appid 走 appdetails 的 hash 路径；
// 都没有则退回横版 header.jpg（调用方用 fit 合成竖版）。返回 'portrait' | 'landscape' | null。
function downloadPoster(appid, out) {
  const direct = [
    `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`,
  ];
  for (const u of direct) if (fetchTo(u, out)) return 'portrait';

  // 新版 appid：从 appdetails 拿真实图片 URL（含 hash），header URL 的 hash 同样适用于同目录其它图
  let headerUrl = null;
  try {
    const j = JSON.parse(curl(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english`));
    const data = j[String(appid)]?.data;
    if (data?.header_image) {
      headerUrl = data.header_image;
      const m = headerUrl.match(/(store_item_assets\/steam\/apps\/\d+\/[^/]+\/)/);
      if (m) {
        const base = 'https://shared.akamai.steamstatic.com/' + m[1];
        if (fetchTo(base + 'library_600x900.jpg', out)) return 'portrait';
        if (fetchTo(base + 'library_hero.jpg', out)) return 'portrait';
      }
    }
  } catch { /* appdetails 失败则走 header 兜底 */ }

  const headers = headerUrl
    ? [headerUrl]
    : [`https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`];
  for (const u of headers) if (fetchTo(u, out)) return 'landscape';
  try { fs.unlinkSync(out); } catch { /* ignore */ }
  return null;
}

async function toPoster(src, out, kind) {
  const sharp = (await import('sharp')).default;
  const sh = sharp(src);
  if (kind === 'landscape') {
    // 横版 header（约 460×215）：模糊铺满作底 + 清晰原图等比居中，遵守 poster.mjs fit 口径
    const meta = await sh.metadata();
    const blurBuf = await sharp(src).resize(480, 720, { fit: 'cover' }).blur(24)
      .linear(0.82, 0).toColorspace('srgb').toBuffer();
    const fgH = Math.max(1, Math.round((meta.height || 215) * 480 / (meta.width || 460)));
    const fg = await sharp(src).resize(480, fgH, { kernel: 'lanczos3' }).toColorspace('srgb').toBuffer();
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await sharp(blurBuf).composite([{ input: fg, left: 0, top: Math.max(0, Math.round((720 - fgH) / 2)) }])
      .jpeg({ quality: 82, mozjpeg: true }).toFile(out);
    return;
  }
  await sh.resize(480, 720, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
}

// ── YAML 解析与写入 ─────────────────────────────────────────
const raw = fs.readFileSync(YAML, 'utf8');
const lines = raw.split('\n');
const blocks = [];
let start = -1;
for (let i = 0; i < lines.length; i++) {
  if (/^- id: /.test(lines[i])) {
    if (start >= 0) blocks.push({ start, end: i });
    start = i;
  }
}
if (start >= 0) blocks.push({ start, end: lines.length });

const targets = [];
for (const b of blocks) {
  const head = lines.slice(b.start, b.end).join('\n');
  const id = (head.match(/^- id:\s*(\S+)/) || [])[1];
  if (!id || /^\s+image:/m.test(head)) continue;
  if (IDS.length && !IDS.includes(id)) continue;
  if (MAP && !MAP[id]) continue; // --map：只处理核验白名单内的条目
  const title = (head.match(/^\s+title:\s*"([^"]*)"/m) || [])[1] || '';
  const tagStr = (head.match(/^\s+tags:\s*\[([^\]]*)\]/m) || [])[1] || '';
  const tags = [...tagStr.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  targets.push({ id, title, tags, ...b });
}

if (LIMIT) targets.splice(LIMIT);
console.log(`待处理 ${targets.length} 条${DRY ? '（dry-run）' : ''}`);

const results = { ok: [], low: [], miss: [], fail: [] };
const inserts = []; // { afterLine, id }

for (let k = 0; k < targets.length; k++) {
  const t = targets[k];
  const label = `${t.id} ${t.title.slice(0, 28)}`;
  let best;
  if (MAP) {
    // 白名单模式：appid 来自人工核验映射，不再搜索、不再判相似度
    const m = MAP[t.id];
    best = { id: m.appid, name: m.steam, sim: m.sim, prefix: false };
  } else {
    const cands = englishCandidates(t.tags);
    if (!cands.length) {
      results.miss.push({ ...t, why: '无英文名候选' });
      console.log(`[${k + 1}/${targets.length}] ${t.id} 无英文名候选: ${t.title}`);
      continue;
    }
    const items = steamSearch(cands[0]);
    best = pickMatch(cands, items);
    if (!best || best.sim < MIN_SIM) {
      const got = best ? `${best.name}(${best.sim.toFixed(2)})` : '无结果';
      results.low.push({ ...t, cands, got });
      console.log(`[${k + 1}/${targets.length}] ${label} 低置信跳过 候选=${cands.slice(0, 2).join('/')} 命中=${got}`);
      continue;
    }
  }
  console.log(`[${k + 1}/${targets.length}] ${label} → Steam ${best.name} (id=${best.id}, sim=${best.sim.toFixed(2)})`);
  if (DRY) { results.ok.push({ ...t, best }); continue; }

  const tmp = path.join('/tmp', `wdp-${t.id}-${process.pid}.jpg`);
  const out = path.join(IMGDIR, `${t.id}.jpg`);
  const kind = downloadPoster(best.id, tmp);
  if (!kind) {
    results.fail.push({ ...t, best, why: '海报下载失败或非 JPEG' });
    console.log(`    ✗ 下载失败`);
    continue;
  }
  try {
    await toPoster(tmp, out, kind);
    fs.unlinkSync(tmp);
    // 定位 added: 行（YAML 中 image: 紧跟 added: 之后）
    let after = -1;
    for (let i = t.start; i < t.end; i++) {
      if (/^\s+added:/.test(lines[i])) after = i;
    }
    if (after < 0) {
      results.fail.push({ ...t, best, why: '未找到 added: 行' });
      console.log(`    ✗ 未找到 added: 行`);
      continue;
    }
    inserts.push({ after, id: t.id });
    results.ok.push({ ...t, best });
    console.log(`    ✓ ${out} (480×720)`);
  } catch (e) {
    results.fail.push({ ...t, best, why: `sharp 处理失败: ${e.message}` });
    console.log(`    ✗ sharp 失败: ${e.message}`);
  }
  await sleep(250);
}

if (!DRY && inserts.length) {
  // 从后往前插入，避免行号偏移
  const byLine = new Map();
  for (const x of inserts) {
    if (!byLine.has(x.after)) byLine.set(x.after, []);
    byLine.get(x.after).push(`  image: ${x.id}.jpg`);
  }
  const outLines = [];
  for (let i = 0; i < lines.length; i++) {
    outLines.push(lines[i]);
    if (byLine.has(i)) outLines.push(...byLine.get(i));
  }
  fs.writeFileSync(YAML, outLines.join('\n'));
  console.log(`\n写入 image 字段 ${inserts.length} 条`);
}

console.log(`\n==== 汇总 ====`);
console.log(`成功 ${results.ok.length} / 低置信跳过 ${results.low.length} / 无候选 ${results.miss.length} / 失败 ${results.fail.length}`);
if (results.low.length) {
  console.log('\n低置信清单（需人工/其他图源）:');
  results.low.forEach((x) => console.log(`  ${x.id} | ${x.title} | 候选=${x.cands.slice(0, 2).join('/')} | ${x.got}`));
}
if (results.fail.length) {
  console.log('\n失败清单:');
  results.fail.forEach((x) => console.log(`  ${x.id} | ${x.title} | ${x.why}`));
}
fs.writeFileSync(path.join('/tmp', `wdp-poster-report-${DRY ? 'dry' : 'run'}.json`), JSON.stringify(results, null, 2));
