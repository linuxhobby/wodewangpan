/**
 * 时间格式化口径：展示时间用运行机本地时区，数据日期用上海时区。
 * 两者不可互相替代：改展示格式为上海时间会让卡片时间跳变；改数据日期为本地时间
 * 会让 sitemap lastmod 失信。
 */
const pad2 = (n) => String(n).padStart(2, '0');

/** 本地日期 YYYY-MM-DD（日志文件名 / 当日快照用） */
export function formatLocalDate(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 本地时间 YYYY-MM-DD HH:mm（飞书卡片展示用） */
export function formatLocalStamp(d = new Date()) {
  return `${formatLocalDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 本地分钟键 YYYY-MM-DDTHH:mm（调度器去重键，字典序即时间序） */
export function formatLocalMinuteKey(d = new Date()) {
  return `${formatLocalDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 本地文件戳 YYYYMMDD-HHmm（cron 日志文件名用） */
export function formatLocalFileStamp(d = new Date()) {
  const ymd = formatLocalDate(d).replace(/-/g, '');
  return `${ymd}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/** 上海日期 YYYY-MM-DD（数据口径，构建机多为 UTC 时必须写死时区） */
export function formatShanghaiDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** 上海日期紧凑戳 YYYYMMDD（飞书幂等 key 前缀，本地分钟粒度，避免 UTC 跨日漂移） */
export function compactStamp(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}`;
}
