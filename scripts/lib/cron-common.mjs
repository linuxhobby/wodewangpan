/**
 * 夸克 cron 编排脚本的公共底座：路径布局、env 加载、子进程封装、锁。
 *
 * 集中到这里的原因：resource-sync / trending-daily / prestore-move / share-update
 * 各自复制了 REPO/SKILL/CACHE 推导、loadEnvFile、spawnSync 包装与 pid 锁，
 * 口径漂移会直接导致误同步。本模块是这些能力的唯一实现，各编排脚本只写业务。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readEnvFile } from './feishu.mjs';

/** 由调用方传入 import.meta.url，推导统一的三层路径布局。 */
export function cronPaths(metaUrl) {
  const HERE = path.dirname(fileURLToPath(metaUrl));
  const REPO = process.env.WDP_REPO || path.resolve(HERE, '..', '..');
  const SKILL = path.join(REPO, 'tools', 'vendor', 'quark-resource-sync');
  const CACHE = process.env.WDP_CACHE_DIR || path.join(os.homedir(), '.cache', 'quark-sync');
  const ENV_FILE = path.join(os.homedir(), '.config', 'wodewangpan-tmdb.env');
  return { HERE, REPO, SKILL, CACHE, ENV_FILE };
}

/** 加载 TMDB 凭据文件；显式环境变量优先，文件只填默认值。 */
export function loadCronEnv(envFile, { die = (m) => { throw new Error(m); } } = {}) {
  if (!fs.existsSync(envFile)) die(`缺凭据 ${envFile}`);
  for (const [k, v] of Object.entries(readEnvFile(envFile))) {
    if (k && process.env[k] === undefined) process.env[k] = v;
  }
}

/** 注入所有编排脚本共用的环境变量，并校验必需路径存在。 */
export function initCronEnv({ REPO, SKILL, CACHE }) {
  process.env.WDP_REPO = REPO;
  process.env.WDP_CACHE_DIR = CACHE;
  process.env.QUARK_REPO = process.env.QUARK_REPO || REPO;
  for (const p of [SKILL, CACHE, path.join(SKILL, 'scripts')]) {
    if (!fs.existsSync(p)) throw new Error(`缺路径：${p}`);
  }
}

/** 统一的子进程封装：记录日志、截取尾部输出、返回结构化结果。 */
export function makeRun({ cwd, log = () => {} }) {
  return function run(label, cmd, args, opts = {}) {
    const r = spawnSync(cmd, args, {
      cwd: opts.cwd || cwd,
      encoding: 'utf8',
      maxBuffer: opts.maxBuffer || 64 * 1024 * 1024,
      timeout: opts.timeout || 900000,
      env: process.env,
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    log(`\n===== ${label} =====`);
    if (out) log(out.split('\n').slice(-40).join('\n'));
    return {
      ok: r.status === 0,
      code: r.status,
      out,
      error: r.error ? String(r.error.message || r.error) : '',
    };
  };
}

/**
 * pid 锁：用 mkdir 原子抢锁，释放时校验 token，避免旧实例退出删掉新实例的锁。
 * 返回 release()（幂等）；抢不到返回 null。
 */
export function acquireLock(lockPath, { staleMs = 30 * 60 * 1000 } = {}) {
  const dir = path.dirname(lockPath);
  fs.mkdirSync(dir, { recursive: true });
  const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  try {
    fs.writeFileSync(lockPath, token, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let stale = false;
    try {
      stale = Date.now() - fs.statSync(lockPath).mtimeMs > staleMs;
    } catch { stale = true; }
    if (!stale) return null;
    fs.rmSync(lockPath, { force: true });
    try { fs.writeFileSync(lockPath, token, { flag: 'wx' }); } catch { return null; }
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (fs.readFileSync(lockPath, 'utf8') === token) fs.rmSync(lockPath, { force: true });
    } catch { /* 锁已不存在 */ }
  };
  process.once('exit', release);
  process.once('SIGINT', () => { release(); process.exit(130); });
  process.once('SIGTERM', () => { release(); process.exit(143); });
  return release;
}
