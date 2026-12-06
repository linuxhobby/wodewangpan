/**
 * manager 的副作用出口：构建预览、变更预览、提交推送、删除脚本包装。
 *
 * 安全边界：只走 git remote，不接 SSH / rsync / VPS 路径；remote 地址运行时读取并显示，
 * 不在代码里硬编码。所有子进程都不经 shell，参数白名单拼接。
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import {
  FOLLOWING_LOCAL,
  FOLLOWING_TRACKED,
  exportManifest,
  readFollowingManifest,
  stringifyManifest,
} from '../../scripts/lib/following-manifest.mjs';
import { categorySlug } from '../../scripts/lib/data.js';
import { atomicWrite } from './atomic.mjs';
import { diffTexts } from './yaml-patch.mjs';
import { all as allResources, get } from './resources.mjs';
import { CONFIG_DIR, ROOT } from './paths.mjs';

/** 异步子进程：长任务（git push / build / 删除脚本）不阻塞管理端事件循环，/health 与别的视图仍可响应。 */
function run(cmd, args, timeout = 120000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let bytes = 0;
    let settled = false;
    const MAX = 64 * 1024 * 1024;
    const finish = (code, error = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: error ? 4 : code ?? 1, out, error });
    };
    const collect = (chunk) => {
      bytes += chunk.length;
      if (bytes <= MAX) out += chunk.toString('utf8');
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (e) => finish(4, e.message));
    child.on('close', (code) => finish(code));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(4, `超时 ${timeout}ms`);
    }, timeout);
  });
}

async function git(args, timeout) {
  return run('git', args, timeout);
}

function section(title, text) {
  return `\n── ${title} ──\n${text || '（无）'}\n`;
}

/** 孤儿配图：static/images/<slug>/<id>.jpg 存在，但 data/*.yaml 已无对应 id。只读。 */
function findOrphanImages() {
  const ids = new Set(allResources().map((it) => String(it.id)));
  const root = path.join(ROOT, 'static', 'images');
  const out = [];
  if (!fs.existsSync(root)) return out;
  for (const slug of fs.readdirSync(root, { withFileTypes: true })) {
    if (!slug.isDirectory()) continue;
    const dir = path.join(root, slug.name);
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile() || !/\.jpg$/i.test(file.name)) continue;
      const id = file.name.replace(/\.jpg$/i, '');
      if (!ids.has(id)) out.push(`static/images/${slug.name}/${file.name}`);
    }
  }
  return out.sort();
}

export async function remoteInfo() {
  const url = await git(['remote', 'get-url', 'origin']);
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
  return {
    remote: url.code === 0 ? url.out.trim() : '',
    branch: branch.code === 0 ? branch.out.trim() : '',
  };
}

export async function diffPreview() {
  const [status, unstaged, staged] = await Promise.all([
    git(['status', '--short']),
    git(['diff']),
    git(['diff', '--cached']),
  ]);
  const orphanImages = findOrphanImages();
  const localFile = path.join(CONFIG_DIR, FOLLOWING_LOCAL);
  let following = '（本地清单不存在，发布版保持原样）';
  if (fs.existsSync(localFile)) {
    const trackedFile = path.join(CONFIG_DIR, FOLLOWING_TRACKED);
    const before = fs.existsSync(trackedFile) ? fs.readFileSync(trackedFile, 'utf8') : '';
    const after = stringifyManifest(exportManifest(readFollowingManifest(CONFIG_DIR)));
    following = before === after ? '（发布版无需更新）' : diffTexts(before, after);
  }
  const orphanSection =
    `── 孤儿配图（条目已删、图片仍在；提交推送时可选择一并删除）──\n` +
    (orphanImages.length ? orphanImages.join('\n') : '（无）') + '\n';
  return {
    text:
      section('工作区状态', status.out) +
      section('未暂存改动', unstaged.out) +
      section('已暂存改动', staged.out) +
      section('追热播发布版预览', following) +
      '\n' + orphanSection,
    orphanImages,
    info: await remoteInfo(),
  };
}

/** 按钮显式触发：先导出清单，只暂存 manager 会改的两处，再 fetch/rebase/push。 */
export async function publish({ confirm = false, message = '', deleteOrphanImages = false } = {}) {
  if (confirm !== true) throw new Error('必须由界面二次确认后才能提交推送');
  const info = await remoteInfo();
  if (info.branch !== 'main') throw new Error(`当前分支是 ${info.branch || '未知'}，只允许在 main 上发布`);
  if (!info.remote) throw new Error('没有配置 origin remote，无法推送');
  const steps = [];

  const localFile = path.join(CONFIG_DIR, FOLLOWING_LOCAL);
  const trackedFile = path.join(CONFIG_DIR, FOLLOWING_TRACKED);
  if (fs.existsSync(localFile)) {
    const next = stringifyManifest(exportManifest(readFollowingManifest(CONFIG_DIR)));
    const before = fs.existsSync(trackedFile) ? fs.readFileSync(trackedFile, 'utf8') : '';
    if (next !== before) {
      atomicWrite(trackedFile, next);
      steps.push('· 已导出追热播发布版清单');
    }
  }

  const add = await git(['add', '--', 'config/following.example.json', 'data/']);
  steps.push(add.out.trim() || '· 已暂存变更');
  if (add.code !== 0) return { code: add.code, out: steps.join('\n'), ok: false };

  // 删除孤儿配图：仅在界面显式勾选时执行，且提交前重新检测，只删当下确实无对应条目的 jpg。
  let removedOrphans = [];
  if (deleteOrphanImages === true) {
    removedOrphans = findOrphanImages();
    for (const rel of removedOrphans) {
      const full = path.join(ROOT, rel);
      if (fs.existsSync(full)) fs.unlinkSync(full);
    }
    if (removedOrphans.length) {
      const rm = await git(['add', '-A', '--', ...removedOrphans]);
      steps.push(`· 已删除 ${removedOrphans.length} 张孤儿配图并暂存`);
      if (rm.code !== 0) return { code: rm.code, out: steps.join('\n'), ok: false };
    }
  }

  const staged = await git(['diff', '--cached', '--name-only']);
  if (staged.code !== 0 || !staged.out.trim()) {
    return { code: 0, ok: true, out: '没有待提交的变更，仓库未改动。' };
  }

  const defaultMsg = removedOrphans.length
    ? `data: manager 更新资源字段并清理 ${removedOrphans.length} 张孤儿配图`
    : 'data: manager 更新追热播清单与资源字段';
  const msg = String(message || defaultMsg)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 100);
  const commit = await git(['commit', '-m', msg]);
  steps.push(commit.out.trim());
  if (commit.code !== 0) return { code: commit.code, out: steps.join('\n'), ok: false };

  const fetch = await git(['fetch', 'origin', 'main'], 180000);
  steps.push(fetch.out.trim());
  if (fetch.code !== 0) return { code: fetch.code, out: steps.join('\n'), ok: false };

  const counts = await git(['rev-list', '--left-right', '--count', 'HEAD...origin/main']);
  const behind = Number((counts.out.trim().split(/\s+/)[1] || '0'));
  if (behind > 0) {
    steps.push(`· 远程领先 ${behind} 个提交，先 rebase`);
    const rebase = await git(['pull', '--rebase', 'origin', 'main'], 180000);
    steps.push(rebase.out.trim());
    // rebase 冲突时留现场给站长处理，不自动 abort、不强推
    if (rebase.code !== 0) return { code: rebase.code, out: steps.join('\n'), ok: false };
  }

  const push = await git(['push', 'origin', 'main'], 180000);
  steps.push(push.out.trim());
  return { code: push.code, out: steps.join('\n'), ok: push.code === 0 };
}

export function buildSite() {
  return run('npm', ['run', 'build'], 300000);
}

/** 异步打开浏览器：spawnSync 会阻塞事件循环，这里只等启动结果不等浏览器退出。 */
function spawnBrowser(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore', detached: true });
    let settled = false;
    child.on('error', (e) => { if (!settled) { settled = true; resolve({ ok: false, error: e.message }); } });
    // 浏览器进程通常不退出，用 spawn 成功即视为可启动，短延迟后 resolve
    const timer = setTimeout(() => { if (!settled) { settled = true; resolve({ ok: true }); } }, 400);
    child.on('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: `退出码 ${code}` });
    });
  });
}

function reachable(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode < 500); });
    req.setTimeout(1000, () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

/**
 * 构建后打开本机预览；预览服务复用 scripts/serve.js，不碰 VPS。
 * macOS 用 Safari，Linux（Debian 13pve 等）优先 Firefox，失败再退到 xdg-open。
 * 无图形环境时只是不自动开，URL 仍返回给界面手动打开。
 */
export async function openPreview() {
  const url = 'http://127.0.0.1:4321/following/';
  if (!(await reachable(url))) {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.js')], {
      cwd: ROOT,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    await new Promise((r) => setTimeout(r, 900));
  }
  const candidates = process.platform === 'darwin'
    ? [['open', ['-a', 'Safari', url], 'Safari']]
    : [['firefox', [url], 'Firefox'], ['xdg-open', [url], '系统默认浏览器']];
  let lastError = '';
  for (const [cmd, args, label] of candidates) {
    const r = await spawnBrowser(cmd, args);
    if (r.ok) return { url, opened: true, launcher: label };
    lastError = r.error || '启动失败';
  }
  return { url, opened: false, launcher: '', error: lastError };
}

const DELETE_ID = /^[a-z]+-\d+$/;

function deleteArgs(id, mode, apply) {
  if (!DELETE_ID.test(String(id || ''))) throw new Error('资源 ID 格式不合法');
  const args = ['tools/remove-resource.mjs', '--ids', String(id)];
  if (mode === 'skip-drive') args.push('--skip-drive');
  else if (mode === 'no-push') args.push('--no-push');
  else if (mode !== 'normal') throw new Error('删除模式不合法');
  if (apply) args.push('--apply');
  return args;
}

export function deleteImpact(id) {
  const item = get(id);
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    file: `data/${item.file}`,
    image: `static/images/${categorySlug(item.category)}/${item.id}.jpg`,
    quark_url: item.quark_url,
    baidu_url: item.baidu_url,
    guangya_url: item.guangya_url,
  };
}

export function deleteDry({ id, mode = 'normal' } = {}) {
  return run(process.execPath, deleteArgs(id, mode, false), 600000);
}

export function deleteApply({ id, mode = 'normal', confirmId = '' } = {}) {
  if (String(confirmId ?? '') !== String(id ?? '')) throw new Error('确认 ID 不一致，未执行删除');
  return run(process.execPath, deleteArgs(id, mode, true), 600000);
}
