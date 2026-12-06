/** 兼容层：飞书直发口径已集中到 scripts/lib/feishu.mjs，此处仅转发，保持既有 import 路径可用。
 *  feishuConfig() 与 sendInteractiveCard() 的原有调用签名不变。 */
import { feishuConfig as baseConfig, sendCard } from '../../scripts/lib/feishu.mjs';

export function feishuConfig() {
  const cfg = baseConfig();
  return { appId: cfg.appId, appSecret: cfg.appSecret, to: cfg.to };
}

export async function sendInteractiveCard(card, { to = '', idempotencyKey = '' } = {}) {
  return sendCard(card, { to, idempotencyKey });
}
