#!/usr/bin/env node
/**
 * 多源游戏海报补全工具（IGDB / RAWG / TheGamesDB / SteamGridDB）。
 * 为 data/game.yaml 中「缺 image 字段」的游戏搜封面并补齐。
 *
 * 设计原则（与 llm-prepare / llm-apply 一致）：脚本只做机械活，不做匹配判断。
 *   中文名直搜 IGDB 0 命中，须靠 title 破折号后的英文名 / tags 里的别名；
 *   英文名候选常命中错误游戏（"Switch"→脑力训练），自动选第一个会污染数据。
 *   故三步走：
 *     1) plan   ：扫描缺图条目 → 提英文候选 → 逐源搜索（按 fallback 顺序）→ 候选清单一柄
 *     2) 复核   ：人工/LLM 在候选 JSON 里为每条填 picked（来源+封面 URL），不要的 skip
 *     3) apply  ：读确认结果 → 下载封面 → sharp 转 500x750 → 写 static/images/game/<id>.jpg → 回写 image
 *
 * 用法：
 *   node tools/quark-cron/igdb-poster.mjs probe                       # 自检各源连通/凭据/解析
 *   node tools/quark-cron/igdb-poster.mjs plan                         # 全部缺图条目，多源搜索
 *   node tools/quark-cron/igdb-poster.mjs plan --ids game-227,game-165 # 指定条目
 *   node tools/quark-cron/igdb-poster.mjs plan --sources igdb,rawg     # 只跑指定源
 *   node tools/quark-cron/igdb-poster.mjs apply --input <plan.json> [--dry-run]
 *
 * 凭据：~/.config/wodewangpan-gameposter.env（RAWG_KEY / THEGAMESDB_KEY / STEAMGRID_KEY）
 *   留空的源自动跳过；IGDB 走 pipeworx 免密网关，无需 key。
 *
 * 安全约束：
 *   - 只碰「无 image 字段」的条目；已有 image 一律跳过，不覆盖。
 *   - apply 只接受 plan 产生且带 picked.cover_url 的条目，且 URL 域名须在白名单。
 *   - 封面经 sharp 验证为真实图片才落盘，统一转 500x750 JPEG。
 *   - 脚本不执行任何 git 操作；提交/推送由调用方决定。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import yaml from 'js-yaml';
import sharp from 'sharp';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const REPO = process.env.WDP_REPO || path.resolve(HERE, '..', '..');
const CACHE = process.env.WDP_CACHE_DIR || path.join(os.homedir(), '.cache', 'quark-sync');
const DATA = path.join(REPO, 'data', 'game.yaml');
const IMG_DIR = path.join(REPO, 'static', 'images', 'game');
const TMP_DIR = path.join(CACHE, 'igdb-poster-tmp');
const CRED = process.env.WDP_GAMEPOSTER_CRED || path.join(os.homedir(), '.config', 'wodewangpan-gameposter.env');
const GW = process.env.IGDB_GW || 'https://gateway.pipeworx.io/igdb/mcp';

const argv = process.argv.slice(2);
const CMD = argv[0] || '';
const argVal = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const has = (name) => argv.includes(name);

// 平台/类型/公司等噪声词：这些拉丁 tag 不是游戏名，搜出来必错
const NOISE = new Set([
  'switch', 'nintendo switch', 'pc', 'ps4', 'ps5', 'xbox', 'xbox360', 'xbox 360', 'mac', 'macos', 'ios', 'android',
  'nsp', 'xci', 'dmg', 'apk', 'rpg', 'arpg', 'jrpg', 'fps', 'stg', 'roguelike', 'hd', 'remaster', 'remake',
  'nintendo', 'sony', 'sega', 'capcom', 'konami', 'ubisoft', 'gameloft', 'level-5', 'square enix', 'ea',
  'bundle', 'edition', 'deluxe', 'udp', '中文', '移植', '补丁', '本体', '升级档',
]);

// 封面 URL 允许域名白名单（按来源）
const COVER_HOSTS = [
  'images.igdb.com', 'media.rawg.io', 'images.thegamesdb.net', 'cdn.cloudflare.steamstatic.com',
];
function coverHostOk(url) {
  try { return COVER_HOSTS.includes(new URL(url).hostname); } catch { return false; }
}

function stamp() { return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); }

/** 读凭据 env（KEY=VALUE 行，忽略注释/空行） */
function loadCreds() {
  const out = {};
  if (fs.existsSync(CRED)) {
    for (const line of fs.readFileSync(CRED, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
    }
  }
  return out;
}
const CRED_VALUES = loadCreds();
const keyOf = (name) => process.env[name] || CRED_VALUES[name] || '';

/** 从 title 破折号后 + tags 提取拉丁候选词（去重、过滤噪声、保序） */
function candidates(e) {
  const out = [];
  const push = (s) => {
    const m = String(s || '').match(/[A-Za-z][A-Za-z0-9.'’&:+\- ]{1,}/g) || [];
    for (let x of m) {
      x = x.trim().replace(/\s+/g, ' ');
      if (x.length < 3) continue;
      if (NOISE.has(x.toLowerCase())) continue;
      if (/^\d+$/.test(x)) continue;
      out.push(x);
    }
  };
  const parts = String(e.title).split(/\s*[-—–]\s*/);
  if (parts.length > 1) push(parts[parts.length - 1]);
  for (const t of (e.tags || [])) push(t);
  return [...new Set(out)].slice(0, 5);
}

/* ------------------------------------------------------------------ *
 * 来源适配器：统一返回 [{ id, name, year, cover_url, source, extra }]
 * ------------------------------------------------------------------ */

/** IGDB（pipeworx 免密网关） */
async function searchIgdb(q, limit) {
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'igdb_search_games', arguments: { query: q, limit } } };
  const r = await fetch(GW, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const txt = j?.result?.content?.[0]?.text || '{}';
  const d = JSON.parse(txt);
  return (d.games || []).map((g) => ({
    id: String(g.id), name: g.name, slug: g.slug,
    year: (g.first_release_date || '').slice(0, 4),
    cover_url: g.cover_url || null, source: 'igdb',
    platforms: (g.platforms || []).slice(0, 4),
  }));
}

/** RAWG（key: ?key=） */
async function searchRawg(q, limit) {
  const key = keyOf('RAWG_KEY');
  if (!key) throw new Error('NO_KEY');
  const u = `https://api.rawg.io/api/games?key=${encodeURIComponent(key)}&search=${encodeURIComponent(q)}&page_size=${limit}`;
  const r = await fetch(u, { signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  return (d.results || []).map((g) => ({
    id: String(g.id), name: g.name, slug: g.slug,
    year: (g.released || '').slice(0, 4),
    cover_url: g.background_image || null, source: 'rawg',
    platforms: (g.platforms || []).slice(0, 4).map((p) => p?.platform?.name).filter(Boolean),
  }));
}

/** TheGamesDB v1.1（key: ?apikey=；boxart 需拼 base_url+filename） */
async function searchTgdb(q, limit) {
  const key = keyOf('THEGAMESDB_KEY');
  if (!key) throw new Error('NO_KEY');
  const base = 'https://api.thegamesdb.net/v1.1/Games/ByGameName';
  const u = `${base}?apikey=${encodeURIComponent(key)}&name=${encodeURIComponent(q)}&fields=release_date,platforms&include=boxart`;
  const r = await fetch(u, { signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  const inc = d.include || {};
  const baseUrl = inc.boxart?.base_url?.large || inc.boxart?.base_url?.thumb || 'https://images.thegamesdb.net/Images/Boxart/Original/';
  const boxByGame = inc.boxart?.data || {};
  const games = d.data?.games || [];
  return games.slice(0, limit).map((g) => {
    const arts = boxByGame[String(g.id)] || [];
    const front = arts.find((a) => /front/i.test(a.side || '')) || arts[0];
    return {
      id: String(g.id), name: g.game_title || g.name, slug: '',
      year: g.release_date ? String(g.release_date).slice(0, 4) : '',
      cover_url: front ? `${baseUrl}${front.filename}` : null,
      source: 'thegamesdb', platforms: [],
    };
  });
}

/** SteamGridDB（Bearer token；grids 是横版/竖版图，作候选供复核） */
async function searchSteamgrid(q, limit) {
  const key = keyOf('STEAMGRID_KEY');
  if (!key) throw new Error('NO_KEY');
  const H = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  const gr = await fetch(`https://www.steamgriddb.com/api/v2/games/autocomplete/${encodeURIComponent(q)}`,
    { headers: H, signal: AbortSignal.timeout(45000) });
  if (!gr.ok) throw new Error(`autocomplete HTTP ${gr.status}`);
  const gdata = await gr.json();
  const games = (gdata.data || []).slice(0, limit);
  const out = [];
  for (const g of games) {
    let cover = null;
    try {
      const ir = await fetch(`https://www.steamgriddb.com/api/v2/grids/${g.id}?dimensions=600x900&types=static`,
        { headers: H, signal: AbortSignal.timeout(30000) });
      if (ir.ok) cover = ((await ir.json()).data || [])[0]?.url || null;
    } catch { /* 单条取图失败不影响其他 */ }
    out.push({ id: String(g.id), name: g.name, slug: '', year: '',
      cover_url: cover, source: 'steamgrid', platforms: [] });
  }
  return out;
}

const SOURCES = [
  { name: 'igdb', fn: searchIgdb, needsKey: false, label: 'IGDB（免密）' },
  { name: 'rawg', fn: searchRawg, needsKey: true, label: 'RAWG' },
  { name: 'thegamesdb', fn: searchTgdb, needsKey: true, label: 'TheGamesDB' },
  { name: 'steamgrid', fn: searchSteamgrid, needsKey: true, label: 'SteamGridDB（二创）' },
];

function activeSources() {
  const only = argVal('--sources');
  const allow = only ? new Set(only.split(',').map((s) => s.trim())) : null;
  return SOURCES.filter((s) => {
    if (allow && !allow.has(s.name)) return false;
    if (s.needsKey && !keyOf({ rawg: 'RAWG_KEY', thegamesdb: 'THEGAMESDB_KEY', steamgrid: 'STEAMGRID_KEY' }[s.name])) return false;
    return true;
  });
}

function loadMissing(idsFilter) {
  const entries = yaml.load(fs.readFileSync(DATA, 'utf8'));
  let missing = entries.filter((e) => !e.image);
  if (idsFilter) {
    const set = new Set(idsFilter.split(',').map((s) => s.trim()).filter(Boolean));
    missing = missing.filter((e) => set.has(e.id));
  }
  return missing;
}

/** probe：自检各源 */
async function doProbe() {
  console.log('=== 海报源自检 ===');
  console.log(`凭据文件：${CRED} ${fs.existsSync(CRED) ? '✓' : '✗ 不存在'}`);
  const q = 'zelda';
  for (const s of SOURCES) {
    const keyVar = { rawg: 'RAWG_KEY', thegamesdb: 'THEGAMESDB_KEY', steamgrid: 'STEAMGRID_KEY' }[s.name];
    if (s.needsKey && !keyOf(keyVar)) { console.log(`  - ${s.label.padEnd(18)} 未配置 ${keyVar}，跳过`); continue; }
    try {
      const r = await s.fn(q, 2);
      const withCover = r.filter((x) => x.cover_url).length;
      console.log(`  ✓ ${s.label.padEnd(18)} 连通，返回 ${r.length} 条，含封面 ${withCover}`);
      if (r[0]) console.log(`      样例：${r[0].name} ${r[0].cover_url || '(无封面)'}`);
    } catch (err) {
      console.log(`  ✗ ${s.label.padEnd(18)} 失败：${err.message}`);
    }
  }
}

async function doPlan() {
  const ids = argVal('--ids');
  const missing = loadMissing(ids);
  if (!missing.length) { console.log('没有缺 image 的游戏条目，退出。'); return; }
  const srcs = activeSources();
  if (!srcs.length) { console.error('没有任何可用来源（IGDB 应始终可用；其他源需在凭据文件填 key）。'); process.exit(1); }
  console.log(`>>> plan：${missing.length} 条缺图游戏；启用来源：${srcs.map((s) => s.label).join(' → ')}`);
  const items = [];
  for (let i = 0; i < missing.length; i++) {
    const e = missing[i];
    const cands = candidates(e);
    const hits = [];
    const seen = new Set();
    // 按源顺序 fallback：先跑完 IGDB，不够再下一个源
    for (const s of srcs) {
      let srcHits = 0;
      for (const q of cands) {
        try {
          for (const g of await s.fn(q, 6)) {
            if (!g.cover_url) continue;
            const k = `${g.source}:${g.id}`;
            if (seen.has(k)) continue;
            seen.add(k);
            hits.push({ ...g, via: q });
            srcHits++;
          }
        } catch (err) {
          if (err.message !== 'NO_KEY') console.warn(`  ! ${e.id} [${s.name}]「${q}」失败：${err.message}`);
        }
        if (hits.length >= 10) break;
      }
      if (hits.length >= 6) break; // 已有足够候选，停止降级到后续源
    }
    // 按名称命中度粗排（最终由人/LLM 定 picked）
    hits.sort((a, b) => {
      const score = (g) => cands.reduce((n, c) => n + (g.name.toLowerCase().includes(c.toLowerCase()) ? c.length : 0), 0);
      return score(b) - score(a);
    });
    items.push({
      id: e.id, title: e.title, tags: e.tags || [], queries: cands,
      candidates: hits.slice(0, 10),
      // 复核后填：{ source, id, name, cover_url }
      picked: null,
      skip: false,
    });
    const bySrc = {};
    hits.forEach((h) => { bySrc[h.source] = (bySrc[h.source] || 0) + 1; });
    console.log(`  [${i + 1}/${missing.length}] ${e.id} ${e.title} → ${hits.length} 候选 (${Object.entries(bySrc).map(([k, v]) => k + ':' + v).join(' ')})`);
  }
  const out = path.join(CACHE, `poster-plan-${stamp()}.json`);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), sources: srcs.map((s) => s.name), total: items.length, items }, null, 2));
  console.log(`\n候选清单已写：${out}`);
  console.log('下一步：复核 JSON，为每条填 picked（从 candidates 选，含 source/id/name/cover_url），不需要的设 skip:true；然后 apply。');
}

async function downloadCover(url) {
  if (!coverHostOk(url)) throw new Error(`封面域名不在白名单：${url}`);
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`下载 HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1024) throw new Error('文件过小，疑似错误页');
  await sharp(buf).metadata(); // 验证是真图片
  return buf;
}

/** 在条目块内插入 image 字段（只作用于无 image 的目标 id，精确文本操作） */
function setImageField(raw, id, imageName) {
  const lines = raw.split(/\r?\n/);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const start = lines.findIndex((l) => l.trim() === `- id: ${id}`);
  if (start < 0) throw new Error(`找不到条目 ${id}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^- id: \S+/.test(lines[i])) { end = i; break; }
  const block = lines.slice(start, end);
  if (block.some((l) => /^\s*image:/.test(l))) throw new Error(`${id} 已有 image 字段，拒绝覆盖`);
  let at = -1;
  for (let i = 0; i < block.length; i++) if (/^\s*added:/.test(block[i])) { at = i; break; }
  if (at < 0) for (let i = 0; i < block.length; i++) if (/^\s*description:/.test(block[i])) { at = i; break; }
  if (at < 0) throw new Error(`${id} 找不到插入锚点`);
  block.splice(at + 1, 0, `  image: ${imageName}`);
  lines.splice(start, end - start, ...block);
  return lines.join(eol);
}

async function doApply() {
  const input = argVal('--input');
  if (!input) { console.error('apply 需要 --input <plan.json>'); process.exit(1); }
  const plan = JSON.parse(fs.readFileSync(input, 'utf8'));
  const dry = has('--dry-run');
  const todo = (plan.items || []).filter((it) => !it.skip && it.picked?.cover_url);
  console.log(`>>> apply：${todo.length} 条待补${dry ? '（dry-run，不落盘）' : ''}`);
  let raw = fs.readFileSync(DATA, 'utf8');
  const applied = [], failed = [];
  for (const it of todo) {
    try {
      const buf = await downloadCover(it.picked.cover_url);
      const imageName = `${it.id}.jpg`;
      if (!dry) {
        await sharp(buf).rotate().resize(500, 750, { fit: 'cover' }).jpeg({ quality: 88 })
          .toFile(path.join(IMG_DIR, imageName));
        raw = setImageField(raw, it.id, imageName);
      }
      applied.push({ id: it.id, name: it.picked.name, source: it.picked.source || '?', image: imageName });
      console.log(`  ✓ ${it.id} ← ${it.picked.name} [${it.picked.source || '?'}]${dry ? ' (dry)' : ''}`);
    } catch (err) {
      failed.push({ id: it.id, reason: err.message });
      console.warn(`  ✗ ${it.id}：${err.message}`);
    }
  }
  if (!dry && applied.length) {
    fs.writeFileSync(DATA, raw);
    console.log(`\n已回写 data/game.yaml（${applied.length} 条 image 字段）。`);
    console.log('请自行 npm run build 校验、git 提交；本脚本不执行 git 操作。');
  }
  const report = path.join(CACHE, `poster-apply-${stamp()}.json`);
  fs.writeFileSync(report, JSON.stringify({ applied, failed }, null, 2));
  console.log(`报告：${report}`);
}

if (CMD === 'probe') await doProbe();
else if (CMD === 'plan') await doPlan();
else if (CMD === 'apply') await doApply();
else {
  console.log(`多源游戏海报补全工具
  probe                                  自检各源连通/凭据/解析
  plan   [--ids a,b] [--sources igdb,rawg] 生成候选清单
  apply  --input <plan.json> [--dry-run]   按复核结果下载并回写
  来源：igdb(免密) / rawg / thegamesdb / steamgrid(二创)`);
}
