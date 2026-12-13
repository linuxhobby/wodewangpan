#!/usr/bin/env node
/**
 * 从 Bing 图片搜索补全 game.yaml 缺失海报。
 *
 * 决策链依据 AGENTS.md §8「游戏（game-）：官网包装图优先」：
 *   Steam / Wikipedia 均无收录的小众、日系、同人游戏，用 Bing 图片搜索
 *   找真实 box art / 封面（优先 mobygames、nintendolife、launchbox 等游戏封面库），
 *   下载后用 sharp 统一 480×720（2:3），写入 image 字段。
 *
 * 输入：--map 指定 JSON 映射文件 { "game-id": { "query": "搜索词", "url": "指定URL(可选)" } }。
 *   query 用于 Bing 搜索，命中结果取第一张；url 为人工核验过的直链时优先使用。
 * 防坏图：下载后 file 语义校验 + sharp 解码验证，HTML/占位图一律不入库。
 * 禁止 AI 文生图（AGENTS.md 红线）。
 *
 * 用法：
 *   node tools/fill-game-posters-bing.mjs --map tools/game-bing-map.json --dry-run
 *   node tools/fill-game-posters-bing.mjs --map tools/game-bing-map.json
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
  console.error('用法：node tools/fill-game-posters-bing.mjs --map tools/game-bing-map.json [--dry-run] [--ids game-114,game-115]');
  process.exit(1);
}
const MAP = JSON.parse(fs.readFileSync(path.join(REPO, MAP_PATH), 'utf8'));

// 封面库域名优先级（实体盒扫描 / 官方封面库优先，通用图库靠后）
const COVER_DOMAINS = [
  'cdn.thegamesdb.net',      // TheGamesDB 实体盒扫描
  'cdn.mobygames.com',       // MobyGames
  'www.mobygames.com',
  'gamefaqs.gamespot.com',   // GameFAQs box art
  'images.launchbox-app.com',// LaunchBox DB
  'images.nintendolife.com', // Nintendo Life
  'cdn2.spong.com', 'cdn3.spong.com', 'cdn4.spong.com', // Spong
  'syltefar.com',
];
const AVOID = ['youtube.com', 'ytimg.com', 'icon', 'logo', 'wallpaper'];

function domainRank(u) {
  for (let i = 0; i < COVER_DOMAINS.length; i++) if (u.includes(COVER_DOMAINS[i])) return i;
  return COVER_DOMAINS.length;
}

function isAvoid(u) {
  const low = u.toLowerCase();
  return AVOID.some((a) => low.includes(a));
}

function bingSearch(query) {
  const u = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=0&count=35&mmasync=1`;
  try {
    const html = execFileSync('curl', ['-s', '--max-time', '20', '-A', UA, u], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const urls = [...html.matchAll(/&quot;murl&quot;:&quot;(.*?)&quot;/g)].map((m) => m[1].replace(/\\\//g, '/'));
    // 封面库域名优先，剔除 icon/logo/banner/截图/视频封面
    const ranked = urls
      .filter((x) => !isAvoid(x))
      .sort((a, b) => domainRank(a) - domainRank(b));
    return ranked;
  } catch {
    return [];
  }
}

function loadTargets() {
  const lines = fs.readFileSync(YAML, 'utf8').split('\n');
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
    const head = lines.slice(blk.start, blk.start + 20).join('\n');
    const title = (head.match(/^  title:\s*"([^"]*)"/m) || [])[1] || '';
    out.push({ ...blk, title, lines });
  }
  return out;
}

async function downloadAndConvert(src, out) {
  const tmp = path.join('/tmp', `wdp-bing-${process.pid}-${Date.now()}.jpg`);
  try {
    execFileSync('curl', ['-s', '-L', '--max-time', '60', '--retry', '2', '-A', UA, '-o', tmp, src], { stdio: 'ignore' });
    const buf = fs.readFileSync(tmp);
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

async function probeSize(src) {
  const tmp = path.join('/tmp', `wdp-probe-${process.pid}-${Date.now()}.jpg`);
  try {
    execFileSync('curl', ['-s', '-L', '--max-time', '30', '-A', UA, '-o', tmp, src], { stdio: 'ignore' });
    const buf = fs.readFileSync(tmp);
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50;
    const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
    if (!isJpg && !isPng && !isWebp) return null;
    const sharp = (await import('sharp')).default;
    const meta = await sharp(tmp).metadata();
    return { w: meta.width, h: meta.height, src };
  } catch {
    return null;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

// 从候选 URL 里选第一张竖版（高 > 宽）图
async function pickPortrait(urls) {
  for (const u of urls.slice(0, 8)) {
    const m = await probeSize(u);
    if (m && m.h > m.w) return m;
  }
  return null;
}

async function main() {
  const targets = loadTargets();
  console.log(`待处理 ${targets.length} 条（${DRY ? 'dry-run' : '正式'}）`);
  let ok = 0, fail = 0;
  for (let k = 0; k < targets.length; k++) {
    const t = targets[k];
    const cfg = MAP[t.id];
    let src = typeof cfg === 'string' ? cfg : (cfg.url || '');
    const query = typeof cfg === 'string' ? '' : (cfg.query || '');
    let chosen = null;
    if (src) {
      chosen = { src };
    } else if (query) {
      const urls = bingSearch(query);
      chosen = await pickPortrait(urls);
      console.log(`[${k + 1}/${targets.length}] ${t.id} ${t.title.slice(0, 26)} | q="${query}" → ${chosen ? `${chosen.w}x${chosen.h} ${chosen.src.slice(0, 50)}` : '无竖版'}`);
      if (!chosen) { fail++; continue; }
    }
    if (DRY) { ok++; continue; }
    const out = path.join(IMGDIR, `${t.id}.jpg`);
    const r = await downloadAndConvert(chosen.src, out);
    if (r.ok) {
      const lines = t.lines;
      let insertAt = -1;
      for (let i = t.start; i < Math.min(t.end + 1, lines.length); i++) {
        if (/^  added:/.test(lines[i])) { insertAt = i; break; }
      }
      if (insertAt < 0) insertAt = t.end;
      lines.splice(insertAt + 1, 0, `  image: ${t.id}.jpg`);
      fs.writeFileSync(YAML, lines.join('\n'), 'utf8');
      console.log(`    ✓ ${out} (480×720)`);
      ok++;
    } else {
      console.log(`    ✗ 失败: ${r.why}`);
      fail++;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  console.log(`\n==== 汇总 ====`);
  console.log(`成功 ${ok} / 失败 ${fail}`);
}

main();
