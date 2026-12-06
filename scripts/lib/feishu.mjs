/**
 * 飞书通知的统一实现（卡片元素 + 凭据解析 + 发卡 + 重试）。
 *
 * 集中到这里的原因：bot 侧（notify-feishu.mjs）与 tools 侧（feishu-api.mjs）
 * 原本各自实现了 token 获取、卡片构造、凭据读取，口径不一致。本模块作为唯一权威，
 * 两侧只保留自己的凭据来源差异与业务卡片内容。
 *
 * 凭据：运行环境 ~/.config/wodewangpan-feishu.env（FEISHU_APP_ID / FEISHU_APP_SECRET / FEISHU_TO）；
 * 机器人 profile=tg 用 FEISHU_TG_* 变体（见 bot/app/core/config.py）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ENV_FILE = path.join(os.homedir(), '.config', 'wodewangpan-feishu.env');
const TOKEN_URL = 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal';
const SEND_URL = 'https://open.feishu.cn/open-apis/im/v1/messages';
const API = 'https://open.feishu.cn';

// ---------- 卡片元素（原 card-kit.mjs） ----------
export const LEVELS = Object.freeze({ info: 'blue', warn: 'orange', ok: 'green', alert: 'red' });
export const md = (content) => ({ tag: 'div', text: { tag: 'lark_md', content } });
export const hr = () => ({ tag: 'hr' });
export const note = (content) => ({
  tag: 'div',
  text: { tag: 'lark_md', content: `<font color='grey'>${content}</font>` },
});
export const cardHeader = (title, level = 'info') => ({
  template: LEVELS[level] || LEVELS.info,
  title: { tag: 'plain_text', content: title },
});
/** 统一的 interactive 卡片工厂，消除各脚本逐字重复的组装代码。 */
export function buildCard(title, elements, level = 'info') {
  return { config: { wide_screen_mode: true }, header: cardHeader(title, level), elements };
}

// ---------- env 解析（唯一实现） ----------
export function readEnvFile(file = ENV_FILE) {
  try {
    return Object.fromEntries(
      fs.readFileSync(file, 'utf8').split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => {
          const i = l.indexOf('=');
          return i < 0 ? [] : [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
        })
        .filter((x) => x.length === 2)
    );
  } catch { return {}; }
}

/** 读取飞书凭据；profile 非空时读 FEISHU_<PROFILE>_* 变体。 */
export function feishuConfig(profile = '') {
  const file = readEnvFile();
  const tag = profile ? String(profile).toUpperCase().replace(/[^A-Z0-9_]/g, '_') : '';
  const pick = (bare, prefixed) => String((prefixed && (process.env[prefixed] || file[prefixed])) || process.env[bare] || file[bare] || '').trim();
  if (tag) {
    return {
      appId: pick('FEISHU_APP_ID', `FEISHU_${tag}_APP_ID`),
      appSecret: pick('FEISHU_APP_SECRET', `FEISHU_${tag}_APP_SECRET`),
      to: pick('FEISHU_TO', `FEISHU_${tag}_TARGET_UNION`),
      receiveIdType: 'union_id',
    };
  }
  return {
    appId: pick('FEISHU_APP_ID'),
    appSecret: pick('FEISHU_APP_SECRET'),
    to: pick('FEISHU_TO'),
    receiveIdType: 'open_id',
  };
}

// ---------- 发卡（token 缓存 + 重试 + 统一超时） ----------
let tokenCache = { token: '', expires: 0 };

async function postJson(url, body, token = '', timeoutMs = 20000) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(url, {
    method: 'POST', headers, body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`飞书接口返回非 JSON（HTTP ${r.status}）：${text.slice(0, 200)}`); }
  return json;
}

async function getToken(cfg) {
  const now = Date.now();
  if (tokenCache.token && tokenCache.expires > now + 60_000) return tokenCache.token;
  const res = await postJson(TOKEN_URL, { app_id: cfg.appId, app_secret: cfg.appSecret });
  if (res.code !== 0 || !res.tenant_access_token) {
    throw new Error(`获取 tenant_access_token 失败：${res.code} ${res.msg || ''}`.trim());
  }
  tokenCache = { token: res.tenant_access_token, expires: now + Number(res.expire || 7200) * 1000 };
  return tokenCache.token;
}

/**
 * 发一张 interactive 卡片，返回 message_id。
 * @param card 卡片对象（用 buildCard 构造）
 * @param opts.to 接收人 id；opts.profile 凭据变体；opts.idempotencyKey 幂等 key；opts.retries 重试次数
 */
export async function sendCard(card, { to = '', profile = '', idempotencyKey = '', retries = 1 } = {}) {
  const cfg = feishuConfig(profile);
  if (!cfg.appId || !cfg.appSecret) throw new Error('缺少飞书 APP_ID / APP_SECRET');
  if (!to && !cfg.to) throw new Error('缺少飞书接收人（FEISHU_TO 或 TARGET_UNION）');
  const token = await getToken(cfg);
  const url = new URL(SEND_URL);
  url.searchParams.set('receive_id_type', cfg.receiveIdType);
  if (idempotencyKey) url.searchParams.set('uuid', idempotencyKey);
  const payload = { receive_id: to || cfg.to, msg_type: 'interactive', content: JSON.stringify(card) };

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await postJson(url.toString(), payload, token);
      if (res.code !== 0) throw new Error(`飞书发消息失败：${res.code} ${res.msg || ''}`.trim());
      return res.data?.message_id || '';
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw lastErr;
}

export { API as FEISHU_API };
