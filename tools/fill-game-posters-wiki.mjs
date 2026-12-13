#!/usr/bin/env node
/**
 * 从 Wikipedia 官方 box art 补全 game.yaml 缺失海报。
 *
 * 决策链依据 AGENTS.md §8「游戏（game-）：官网包装图优先」：
 *   任天堂独占 / 无 Steam 收录的知名游戏，其 Wikipedia 条目封面（box art）
 *   属官方/权威图源，下载后用 sharp 统一 480×720（2:3），写入 image 字段。
 *
 * 输入：--map 指定一个 JSON 映射文件（{ "game-id": "https://upload.wikimedia.org/..." }），
 *      人工核验过 URL 与游戏对应关系，不做自动搜索，杜绝搜错图。
 * 防坏图：下载后 file 语义校验 + sharp 解码验证，HTML/占位图一律不入库。
 *
 * 用法：
 *   node tools/fill-game-posters-wiki.mjs --map tools/game-wiki-map.json --dry-run
 *   node tools/fill-game-posters-wiki.mjs --map tools/game-wiki-map.json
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
const MAP_PATH = arg('map', '');
const IDS = arg('ids', '').split(',').filter(Boolean);

if (!MAP_PATH || !fs.existsSync(path.join(REPO, MAP_PATH))) {
  console.error('用法：node tools/fill-game-posters-wiki.mjs --map tools/game-wiki-map.json [--dry-run] [--ids game-114,game-115]');
  process.exit(1);
}
const MAP = JSON.parse(fs.readFileSync(path.join(REPO, MAP_PATH), 'utf8'));

// 解析 game.yaml，找出缺 image 且在白名单内的条目
function loadTargets() {
  const txt = fs.readFileSync(YAML, 'utf8');
  const lines = txt.split('\n');
  const targets = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(/^- id:\s*(\S+)/);
    if (m) {
      cur = { id: m[1], start: i, hasImage: false, end: i };
      continue;
    }
    if (cur) {
      if (/^  image:/.test(l)) cur.hasImage = true;
      if (/^- id:/.test(l)) { /* next block */ }
      cur.end = i;
    }
  }
  // 精确收集每个条目块范围
  const blocks = [];
  let b = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^- id:\s*(\S+)/);
    if (m) {
      if (b) blocks.push(b);
      b = { id: m[1], start: i, hasImage: false, end: i };
      continue;
    }
    if (b) {
      if (/^  image:/.test(lines[i])) b.hasImage = true;
      b.end = i;
    }
  }
  if (b) blocks.push(b);

  const out = [];
  for (const blk of blocks) {
    if (blk.hasImage) continue;
    if (!MAP[blk.id]) continue;
    if (IDS.length && !IDS.includes(blk.id)) continue;
    // 标题（用于日志）
    const head = lines.slice(blk.start, blk.start + 20).join('\n');
    const title = (head.match(/^  title:\s*"([^"]*)"/m) || [])[1] || '';
    out.push({ ...blk, title, lines, idx: blk.start });
  }
  return out;
}

async function downloadAndConvert(src, out) {
  const tmp = path.join('/tmp', `wdp-wiki-${process.pid}-${Date.now()}.jpg`);
  try {
    execFileSync('curl', ['-s', '-L', '--max-time', '60', '--retry', '3', '--retry-delay', '2', '-A', UA, '-o', tmp, src], { stdio: 'ignore' });
    const buf = fs.readFileSync(tmp);
    // 校验是图片（非 HTML）
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50;
    const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
    if (!isJpg && !isPng && !isWebp) return { ok: false, why: '非图片' };
    const sharp = (await import('sharp')).default;
    await sharp(tmp).resize(480, 720, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toFile(out);
    return { ok: true };
  } catch (e) {
    return { ok: false, why: e.message };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

async function main() {
  const targets = loadTargets();
  console.log(`待处理 ${targets.length} 条（${DRY ? 'dry-run' : '正式'}）`);
  let ok = 0, fail = 0;
  for (let k = 0; k < targets.length; k++) {
    const t = targets[k];
    const src = MAP[t.id];
    console.log(`[${k + 1}/${targets.length}] ${t.id} ${t.title.slice(0, 30)} → ${src.slice(0, 70)}`);
    if (DRY) { ok++; continue; }
    const out = path.join(IMGDIR, `${t.id}.jpg`);
    const r = await downloadAndConvert(src, out);
    if (r.ok) {
      // 写回 image 字段（插到 added: 行后）
      const lines = t.lines;
      let insertAt = -1;
      for (let i = t.start; i < Math.min(t.end + 1, lines.length); i++) {
        if (/^  added:/.test(lines[i])) { insertAt = i; break; }
      }
      if (insertAt < 0) { insertAt = t.end; }
      const newLine = `  image: ${t.id}.jpg`;
      lines.splice(insertAt + 1, 0, newLine);
      fs.writeFileSync(YAML, lines.join('\n'), 'utf8');
      console.log(`    ✓ ${out} (480×720)`);
      ok++;
    } else {
      console.log(`    ✗ 失败: ${r.why}`);
      fail++;
    }
  }
  console.log(`\n==== 汇总 ====`);
  console.log(`成功 ${ok} / 失败 ${fail}`);
}

main();
