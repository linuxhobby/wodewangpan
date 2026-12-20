#!/usr/bin/env node
/** 日期语义回归校验（只读）。
 *  date 是内容日期（影视=上映/发行），added 是入库日，updated 是最近校验日。
 *  三者不得同值：date 与 added / updated 相等，说明上游拿入库日或校验日冒充了发行日，
 *  会让详情页「上映 / 发行」与 JSON-LD datePublished 变成伪造数据（AGG-002，2026-12-20 修）。
 *
 *  上游已同步收口：make-entry.mjs 把 date 改为可选，process-batch / app-batch / trending-sync
 *  不再用 added / 当天兜底，scripts/lib/data.js 也不再从 updated 回退。
 *
 *  若确有「上映当天入库」的真实巧合，在该条目块内写一行 `# date-verified` 注释豁免。
 *  用法：npm run check:dates
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// 历史上有只写年份的 date（渲染层本就取 slice(0,4)），属合法宽松写法；
// 但只有完整 YYYY-MM-DD 才可能与 added / updated 撞成「入库日冒充发行日」。
const YEAR = /^\d{4}$/;
const d10 = (s) => String(s || '').trim().slice(0, 10);
const field = (text, key) => {
  // [ \t] 而非 \s：\s 会跨行吃掉下一行（date: 空值时会误取到 added:）
  const m = text.match(new RegExp(`^  ${key}:[ \\t]*"?([^"\\n]*)"?`, 'm'));
  return m ? m[1].trim() : '';
};

const bad = [];
let scanned = 0;
for (const f of fs.readdirSync(dataDir).filter((x) => x.endsWith('.yaml')).sort()) {
  const text = fs.readFileSync(path.join(dataDir, f), 'utf8');
  for (const block of text.split(/^- id: /m).slice(1)) {
    const id = (block.match(/^(\S+)/) || [])[1] || '?';
    const date = field(block, 'date');
    const added = d10(field(block, 'added'));
    const updated = d10(field(block, 'updated'));
    scanned++;
    if (!date || YEAR.test(date)) continue; // 空值 / 只写年份：合法，不参与撞值判定
    if (!DAY.test(date)) { bad.push({ f, id, date, why: 'date 格式非 YYYY-MM-DD 或 YYYY' }); continue; }
    if (/^# date-verified/m.test(block)) continue;
    if (date === added) bad.push({ f, id, date, why: 'date 等于 added（入库日）' });
    else if (updated && date === updated) bad.push({ f, id, date, why: 'date 等于 updated（最近校验日）' });
  }
}

if (bad.length) {
  console.error(`日期语义校验失败：${bad.length} 条（共扫描 ${scanned} 条）`);
  for (const b of bad) console.error(`  ${b.f} ${b.id} ${b.date} — ${b.why}`);
  console.error('修复：删除伪造的 date 行，或补真实内容日期；确为真实巧合则在该块内加 # date-verified');
  process.exit(1);
}
console.log(`日期语义校验通过：${scanned} 条，无 date=added / date=updated 的伪造内容日期`);
