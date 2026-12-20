#!/usr/bin/env node
/** 日期语义回归校验（只读）。
 *  date 是内容日期（影视=上映/发行），added 是入库日，updated 是最近校验日。
 *  三者不得同值：date 与 added / updated 相等，说明上游拿入库日或校验日冒充了发行日，
 *  会让详情页「上映 / 发行」与 JSON-LD datePublished 变成伪造数据（AGG-002，2026-12-20 修）。
 *
 *  上游已同步收口：make-entry.mjs 把 date 改为可选，process-batch / app-batch / trending-sync
 *  不再用 added / 当天兜底，scripts/lib/data.js 也不再从 updated 回退。
 *
 *  护栏已挂进 scripts/build.js 入口：任何构建路径（npm run build / node scripts/build.js /
 *  VPS 自动更新 / GitHub Actions）读数据前都会先跑，命中即中止构建，入库后的构建校验自动拦截。
 *
 *  若确有「上映当天入库」的真实巧合，在该条目块内**顶格**写一行 `# date-verified` 注释豁免
 *  （正则 /^# date-verified/m 只认顶格，缩进注释不生效）。
 *  用法：npm run check:dates
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

/** 扫描 <root>/data/*.yaml，返回 { scanned, bad }；不打印、不设退出码，供构建入口复用。 */
export function checkDateSemantics(root) {
  const dataDir = path.join(root, 'data');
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
  return { scanned, bad };
}

/** 统一的失败输出，CLI 与构建入口共用同一份文案。 */
export function printDateSemanticsFailure({ scanned, bad }) {
  console.error(`日期语义校验失败：${bad.length} 条（共扫描 ${scanned} 条）`);
  for (const b of bad) console.error(`  ${b.f} ${b.id} ${b.date} — ${b.why}`);
  console.error('修复：删除伪造的 date 行，或补真实内容日期；确为真实巧合则在该块内加 # date-verified');
}

// CLI 入口：只有直接执行本文件时才报警并设退出码
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = checkDateSemantics(root);
  if (result.bad.length) {
    printDateSemanticsFailure(result);
    process.exit(1);
  }
  console.log(`日期语义校验通过：${result.scanned} 条，无 date=added / date=updated 的伪造内容日期`);
}
