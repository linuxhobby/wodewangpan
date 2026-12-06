/** 时间格式回归校验：本地展示格式与上海数据日期必须各守口径。 */
import assert from 'node:assert/strict';
import {
  formatLocalDate,
  formatLocalStamp,
  formatLocalMinuteKey,
  formatLocalFileStamp,
  formatShanghaiDate,
} from './lib/time-format.mjs';

const local = new Date(2026, 0, 2, 3, 4, 5);
assert.equal(formatLocalDate(local), '2026-01-02');
assert.equal(formatLocalStamp(local), '2026-01-02 03:04');
assert.equal(formatLocalMinuteKey(local), '2026-01-02T03:04');
assert.equal(formatLocalFileStamp(local), '20260102-0304');

// 2026-01-01T16:30Z = 北京时间次日 00:30，数据日期必须落在 1 月 2 日
assert.equal(formatShanghaiDate(new Date('2026-01-01T16:30:00Z')), '2026-01-02');
console.log('时间格式校验通过：本地展示 4 种 + 上海数据日期 1 种');
