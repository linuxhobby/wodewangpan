import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { formatLocalDate, formatShanghaiDate } from './time-format.mjs';

const NETDISK_PRESETS = [
  { key: 'quark_url', code: 'quark_code', kind: 'quark', name: '夸克网盘' },
  { key: 'baidu_url', code: 'baidu_code', kind: 'baidu', name: '百度网盘' },
  { key: 'guangya_url', code: 'guangya_code', kind: 'guangya', name: '光鸭云盘' },
  { key: 'aliyun_url', code: 'aliyun_code', kind: 'aliyun', name: '阿里云盘' },
  { key: 'tianyi_url', code: 'tianyi_code', kind: 'tianyi', name: '天翼云盘' },
  { key: 'uc_url', code: 'uc_code', kind: 'uc', name: 'UC网盘' },
  { key: 'xunlei_url', code: 'xunlei_code', kind: 'xunlei', name: '迅雷网盘' },
  { key: '115_url', code: '115_code', kind: '115', name: '115网盘' },
  { key: 'mobile_url', code: 'mobile_code', kind: 'mobile', name: '移动云盘' },
];

// 构建期兜底护栏：只防单条超长撑爆页面，不参与日常口径。
// 实际写入上限由 skill 侧控制在 700 字（lib/desc.mjs 的 DESC_MAX、process-batch / app-batch / backfill-desc），
// 这里刻意保留 1200：现有条目最长 710 字，若降到 700 会在构建时把存量正文截成省略号，属于「动以前的数据」。
const MAX_DESC = 1200;

/** 正文下限：低于它详情页易被判薄内容。改这里 = 改全站标准（2026-11-12 起 150 字，此前长期漂在 300） */
export const MIN_DESC = 150;

/** 正文字数：【…】标签与结尾 ｜… 署名不计入。全站只此一个口径，改它会影响 list-short-desc / fill-desc / skill */
export function bodyLength(text) {
  return [
    ...String(text || '')
      .replace(/【[^】]*】/g, '')
      .replace(/｜[^｜]{1,40}\s*$/, '')
      .trim(),
  ].length;
}

/** 按字符数截断（不会切断代理对 / emoji），超长补省略号 */
export function clipDesc(text, max = MAX_DESC) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s === '' || max <= 0) return s;
  const chars = [...s];
  return chars.length <= max ? s : chars.slice(0, max).join('') + '…';
}

function hashId(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'r' + (h >>> 0).toString(36);
}

/** 纯中文返回空串，由调用方回退（hashId 或原样） */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 别名没配就用分类名原样；表由 loadSite() 注入，保证链接 / sitemap / RSS 同一套路径 */
let CATEGORY_SLUGS = new Map();
function setCategorySlugs(map) {
  CATEGORY_SLUGS = new Map(
    Object.entries(map || {}).map(([k, v]) => [String(k).trim(), String(v).trim()])
  );
}

/** 标签 → URL 段，三级取值：手写别名 → 拼音兜底 → 原样。别名表「只增不改」：事后补别名等于换 URL 丢排名 */
let TAG_SLUGS = new Map();
function setTagSlugs(map) {
  TAG_SLUGS = new Map(
    Object.entries(map || {}).map(([k, v]) => [String(k).trim(), String(v).trim()])
  );
}
/** 拼音兜底由构建入口注入；pinyin-pro 没装时退化到第 3 级原样 */
let SLUG_FALLBACK = null;
export function setSlugFallback(fn) {
  SLUG_FALLBACK = typeof fn === 'function' ? fn : null;
}
export function tagSlug(tag) {
  const key = String(tag || '').trim();
  // 兜底返回空串（纯符号标签，拼音也救不了）时也要落回原样，不能产生空路径
  return TAG_SLUGS.get(key) || (SLUG_FALLBACK && SLUG_FALLBACK(key)) || key;
}

/**
 * 同义标签归一表：旧写法 → 规范写法（config/tags.yaml 的 tagAliases）。
 * 在 collectTags 分桶前应用，让同义写法并入同一标签页；只影响分桶，不改数据、不改 URL。
 */
let TAG_ALIASES = new Map();
function setTagAliases(map) {
  TAG_ALIASES = new Map(
    Object.entries(map || {}).map(([k, v]) => [tagKey(k), String(v).trim()])
  );
}
export function canonicalTag(text) {
  const key = tagKey(text);
  return TAG_ALIASES.get(key) || String(text || '').trim();
}

/** 标签聚合页的最低资源数：低于这个数不出页（口径常量，仅本文件与 loadSite 消费，不外发） */
const MIN_TAG_ITEMS = 3;

/** 标签页与分类页的近重复阈值（Jaccard），超过就认为两页对搜索引擎是同一份内容 */
const DEFAULT_TAG_OVERLAP_MAX = 0.8;

/** 近重复检测的最小条数门槛：小集合 Jaccard 极不稳定（4 条 vs 6 条就有 67%），配 0 表示不设门槛 */
const DEFAULT_TAG_OVERLAP_MIN_SIZE = 10;

/** 标签归一键：大小写与空格不影响同一性，"Sci-Fi & Fantasy" 与 "sci-fi&fantasy" 算同一个 */
export function tagKey(text) {
  return String(text || '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/** 中日韩字符（含日文假名、韩文），用来剥掉英文原名后比对标题 */
const NON_CJK = /[^\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g;
const cjkOf = (text) => String(text || '').replace(NON_CJK, '');

/** 标题尾部的季号：「第七季」「第 3 季」「Season 2」——去掉它才能认出「同一部剧的各季」 */
const SEASON_SUFFIX_RE = /\s*(?:第\s*[〇零一二三四五六七八九十百\d]+\s*季|season\s*\d+)\s*$/i;

/** 片源名里的发布标记：出现在标签里说明是把种子名整条抄进了 tags */
const RELEASE_MARK_RE = /(?:web-?dl|webrip|bluray|bdrip|hdtv|remux|x26[45]|h26[45]|hevc|ddp\d?|atmos)/i;

const CN_DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 季号解析：「第七季」「第 12 季」「Season 3」→ 7 / 12 / 3；认不出来返回 0（排序时排最前） */
function parseSeasonNo(text) {
  const s = String(text || '');
  const en = s.match(/season\s*(\d+)/i);
  if (en) return Number(en[1]);
  const body = s.replace(/[^\u4e00-\u9fa5\d]/g, '').replace(/^第/, '').replace(/季$/, '');
  if (!body) return 0;
  if (/^\d+$/.test(body)) return Number(body);
  let total = 0;
  let current = 0;
  for (const ch of body) {
    if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else if (ch in CN_DIGIT) {
      current = CN_DIGIT[ch];
    } else {
      return 0;
    }
  }
  return total + current;
}

/** 标签其实是作品名（「权力的游戏 第二季 …」）——只属于单个资源，建聚合页就是空壳页。
    判定三档：与标题完全同名 / 剥掉英文原名后同名 / 剥掉季号后同名；外加「种子名当标签」。
    ⚠ 不要再加「标签是标题前缀就剔」这类比例规则：标题「Parallels Desktop 18 - macOS 虚拟机软件」
    会把正常标签「虚拟机」误判成作品名。 */
function isTitleNoise(tag, title) {
  const t = tagKey(tag);
  const ti = tagKey(title);
  if (!t || !ti) return false;
  if (t === ti) return true;
  const ct = cjkOf(tag);
  const ci = cjkOf(title);
  if (ct && ct === ci) return true;
  // 多季剧：标签是「剧名」、标题是「剧名 第 N 季」，两边剥掉季号后同名
  const tb = cjkOf(String(tag).replace(SEASON_SUFFIX_RE, ''));
  const titleBase = cjkOf(String(title).replace(SEASON_SUFFIX_RE, ''));
  if (tb.length >= 2 && tb === titleBase) return true;
  // 种子名当标签：「…S01.2160p.NF.WEB-DL…」这类只有编码信息，没有标签价值
  if (RELEASE_MARK_RE.test(String(tag))) return true;
  if (/\d{3,4}p/i.test(String(tag)) && String(tag).length > 8) return true;
  return false;
}

/**
 * 汇总「值得出聚合页」的标签：724 个去重标签里 662 个只出现 1 次，照单全收会造出 600+ 个单条页面，
 * 所以做四道过滤：与分类同名 / 标题原式残留 / 资源数不足 min / exclude 名单。
 * exclude 专收「纪录」这类被分类页覆盖的近义标签，只砍聚合页，标签照常显示、搜索照常可搜。
 */
export function collectTags(items, { categories = [], min = MIN_TAG_ITEMS, exclude = [] } = {}) {
  const catSet = new Set((categories || []).map((c) => tagKey(c)));
  // 排除表同时收原样与规范化后的 key，配置里写「纪录」或它的 tagKey 形式都能命中
  const skip = new Set(
    (exclude || []).flatMap((x) => {
      const s = String(x ?? '').trim();
      return s ? [s, tagKey(s)] : [];
    })
  );
  const buckets = new Map();
  for (const it of items) {
    for (const raw of it.tags || []) {
      const shown = String(raw || '').trim();
      // 同义归一：旧写法并入规范写法，避免同一题材拆成两个桶写出同一个 slug 目录
      const label = canonicalTag(shown);
      const key = tagKey(label);
      if (!key) continue;
      if (catSet.has(key)) continue;
      if (skip.has(key) || skip.has(label)) continue;
      if (isTitleNoise(label, it.title)) continue;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { key, items: [], variants: new Map(), aliases: new Set() }));
      b.items.push(it);
      // 同一标签可能有大小写 / 全半角写法差异，显示名取出现最多的那种
      b.variants.set(label, (b.variants.get(label) || 0) + 1);
      // 旧写法的 key 留给详情页查 tagIndex：条目的 tags 字段仍是原始写法（不改数据）
      const shownKey = tagKey(shown);
      if (shownKey && shownKey !== key) b.aliases.add(shownKey);
    }
  }
  const list = [];
  for (const b of buckets.values()) {
    if (b.items.length < min) continue;
    let label = b.key;
    let best = -1;
    for (const [v, n] of b.variants) {
      if (n > best) {
        best = n;
        label = v;
      }
    }
    list.push({ key: b.key, label, count: b.items.length, items: b.items, aliases: [...b.aliases] });
  }
  return list.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function categorySlug(name) {
  const key = String(name).trim();
  return CATEGORY_SLUGS.get(key) || key.replace(/[\\/]+/g, '-');
}

function formatDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return formatLocalDate(d);
}

/** 时区必须写死东八区：构建机多是 UTC，否则北京时间早上 8 点前入库的会被算到前一天 */
export function todayShanghai(now = new Date()) {
  return formatShanghaiDate(now);
}

/**
 * 「最新」角标给谁：只认构建当天入库，当天有几条标几条（老片今天入库也算新）。
 * 不取「全站前 N 条」或「最近 N 天」——那会让昨天甚至更早的还挂着「最新」。
 */
export function newestIdsOf(items, today = todayShanghai()) {
  const ids = new Set();
  for (const it of items || []) if (it.added === today) ids.add(it.id);
  return ids;
}

/** 排序键 'YYYY-MM-DDTHH:mm'（字典序即时间序）。
 *  约定：YAML 中 `added` 优先为 Date/时间字符串；推荐写法 `YYYY-MM-DD` 或 `YYYY-MM-DD HH:mm`（本地/站点按构建环境解释，项目惯例按北京时间语义维护）。
 *  仅日期按 00:00；无法解析则返回空串（调用方会回退为最旧/兜底排序，视具体逻辑而定）。 */
function formatDateTime(value) {
  if (!value) return '';
  const p = (n) => String(n).padStart(2, '0');
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}T${p(value.getHours())}:${p(value.getMinutes())}`;
  }
  const raw = String(value).trim();
  // 严格偏好项目常用格式，避免隐式 Date 解析带来的时区/格式歧义
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (m) {
    const hh = Math.min(23, Math.max(0, Number(m[4] || 0)));
    const mm = Math.min(59, Math.max(0, Number(m[5] || 0)));
    return `${m[1]}-${m[2]}-${m[3]}T${p(hh)}:${p(mm)}`;
  }
  // 兼容历史上被 JS Date 能解析的少量格式（最后兜底）
  const d = new Date(raw.replace(' ', 'T'));
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  return '';
}

function toTags(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(/[,，、\s]+/);
  return list.map((t) => String(t).trim()).filter(Boolean);
}

// 防御：配置文件万一被复制回 data/，不把它当资源扫描。两个遍历函数共用这一份，新增配置只改这里
const NON_RESOURCE_FILES = new Set(['site.yaml', 'tags.yaml']);
function isResourceFile(f) {
  return /\.ya?ml$/i.test(f) && !NON_RESOURCE_FILES.has(f);
}

/** 文件清单（files.*）：从网盘目录抄来的真实规格，是别站复制不了的内容。
    全字段可选，有什么收什么；一个字段都没有就返回 null（详情页整块不渲染）。
    tree 是多行目录结构文本，限制 40 行防止单页被超长目录撑爆 */
function parseFiles(raw) {
  const f = raw.files;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
  const out = {};
  for (const k of ['episodes', 'size', 'format', 'resolution', 'audio', 'subtitle']) {
    if (str(f[k])) out[k] = str(f[k]);
  }
  if (f.count !== undefined && f.count !== null && str(f.count)) {
    out.count = /^\d+$/.test(str(f.count)) ? `${str(f.count)} 个文件` : str(f.count);
  }
  if (typeof f.packed === 'boolean') {
    out.packed = f.packed ? '压缩包，需解压后使用' : '散装文件，免解压直接用';
  } else if (str(f.packed)) {
    out.packed = str(f.packed);
  }
  const tree = str(f.tree)
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .slice(0, 40)
    .join('\n')
    .trim();
  if (tree) out.tree = tree;
  return Object.keys(out).length ? out : null;
}

/** 分类 → data 文件名（不含扩展名）唯一映射：new-resource.js / fill-title.mjs 共用这一份，勿另抄。
 *  数据文件统一用英文/缩写命名（中文文件名在命令行、Git 与部分工具里容易变成转义串）；
 *  未列出的分类按同名文件落到 data/<分类>.yaml */
export const CATEGORY_FILES = {
  电影: 'movie',
  电视剧: 'tv',
  纪录片: 'documentary',
  动漫: 'anime',
  游戏: 'game',
  软件: 'software',
  电子书: 'ebook',
  课程: 'course',
  其他: 'misc',
};

/** 标题副标口径：工具/资料类写「原名 - 客观功能描述」，影视类保持纯片名——影视片名会被
 *  scripts/lib/tmdb.mjs 用于剧名检索与季号识别，加副标会打断追更提醒 */
export const SUBTITLE_CATS = new Set(['游戏', '软件', '电子书', '课程', '其他']);

/** 标题已自带副标的形态（分隔符/括号/圆点/破折号），不再叠加第二段副标：
 *  new-resource.js（入库问询）、skill make-entry.mjs（自动入库强校验）、fill-title.mjs（存量盘点）共用这一份 */
export const HAS_SUBTITLE_RE = /\s-\s|:\s|：|\(|（|•|—|\s·\s/;

/** 标题已经很长、本身自解释，可不加副标（指挥官口径：电影/电视剧/动漫不用副标；主标题
 *  已经很长的前提下也可以不用）。中文名≥10字 或 任意字符总长≥18（覆盖英文长标题）即视为长标题。
 *  new-resource.js / fill-title.mjs / skill make-entry.mjs 共用此口径。 */
export function isLongTitle(title) {
  const s = String(title || '');
  return (/[\u4e00-\u9fff]/.test(s) ? [...s].length >= 10 : false) || [...s].length >= 18;
}

export function loadResources(dataDir) {
  if (!fs.existsSync(dataDir)) return [];
  const files = fs.readdirSync(dataDir).filter(isResourceFile).sort();

  const all = [];
  for (const file of files) {
    const parsed = yaml.load(fs.readFileSync(path.join(dataDir, file), 'utf8'));
    if (!parsed) continue;
    const list = Array.isArray(parsed) ? parsed : parsed.resources || [];
    for (const raw of list) all.push({ ...raw, __file: file });
  }
  return all;
}

/** 刷新 data/*.yaml 头部注释里的条数（「# 电影资源（239 条）」），数字变了才写回 */
export function syncHeaderCounts(dataDir) {
  if (!fs.existsSync(dataDir)) return [];
  const changed = [];
  const files = fs.readdirSync(dataDir).filter(isResourceFile).sort();

  for (const file of files) {
    const full = path.join(dataDir, file);
    const text = fs.readFileSync(full, 'utf8');
    const headMatch = text.match(/^((?:#[^\n]*\n)+)/);
    if (!headMatch) continue; // 没有头部注释的文件不处理

    const parsed = yaml.load(text);
    const n = (Array.isArray(parsed) ? parsed : parsed?.resources || []).length;
    const head = headMatch[1];
    let next;
    if (/^#[^\n]*?（\d+ 条）/m.test(head)) {
      next = head.replace(/^(#[^\n]*?)（\d+ 条）/m, `$1（${n} 条）`);
    } else if (/^#[^\n]*资源/m.test(head)) {
      next = head.replace(/^(#[^\n]*资源)/m, `$1（${n} 条）`);
    } else {
      continue;
    }
    if (next === head) continue;

    fs.writeFileSync(full, next + text.slice(head.length));
    changed.push(`${file} → ${n} 条`);
  }
  return changed;
}

export function loadSite(configDir) {
  const file = path.join(configDir, 'site.yaml');
  const cfg = fs.existsSync(file) ? yaml.load(fs.readFileSync(file, 'utf8')) || {} : {};
  // 别名表要在生成任何链接之前装好，否则 categorySlug() 会退回用中文分类名
  setCategorySlugs(cfg.slugs);
  return {
    title: cfg.title || '网盘资源站',
    description: cfg.description || '',
    baseUrl: cfg.baseUrl || '',
    // 站长平台验证码：原样透传给 render 层，由它决定输出哪几个 <meta>
    verification:
      cfg.verification && typeof cfg.verification === 'object' && !Array.isArray(cfg.verification)
        ? cfg.verification
        : null,
    disclaimer: cfg.disclaimer || '',
    categories: Array.isArray(cfg.categories) ? cfg.categories.map(String) : [],
    icp: cfg.icp || '',
    // 夸克网盘群：链接 / 群口令 / 二维码，详情页与关于本站、联系我们页共用
    quarkGroup: cfg.quarkGroup && typeof cfg.quarkGroup === 'object' ? cfg.quarkGroup : null,
    contact: cfg.contact && typeof cfg.contact === 'object' ? cfg.contact : null,
    qqGroup: cfg.qqGroup || '',
    maintainer: cfg.maintainer || '',
    stats: cfg.stats || '',
    // 详情页反馈条开关：默认开，site.yaml 写 detailFeedback: false 则全站详情页不渲染
    detailFeedback: cfg.detailFeedback !== false,
    homeTitle: cfg.homeTitle || '',
    homeDesc: cfg.homeDesc || '',
    homeH1: cfg.homeH1 || '',
    pageSize: Number(cfg.pageSize) > 0 ? Number(cfg.pageSize) : 60,
    // 首页每个分类展示几条（PC 端宫格 5 列，5 条正好一行；窄屏由 CSS 按列数藏掉多出来的）
    homePerCategory: Number(cfg.homePerCategory) > 0 ? Math.floor(Number(cfg.homePerCategory)) : 5,
    // 首页分类区块顺序：fixed = site.yaml 的 categories 顺序；recent = 按各分类最新入库时间倒序
    homeCatOrder: cfg.homeCatOrder === 'recent' ? 'recent' : 'fixed',
    // 衡天云联盟推广：enabled 为 false 时渲染层不输出任何推广位
    promo: cfg.promo && typeof cfg.promo === 'object' ? cfg.promo : null,
    // 顶部公告条：enabled 为 false 时渲染层不输出，文案/链接由 site.yaml 维护
    notice: cfg.notice && typeof cfg.notice === 'object' ? cfg.notice : null,
  };
}

/** 标签定制文案（tagMeta）：只取 title / desc / h1 三个字段 */
function tagMetaOf(raw) {
  const out = new Map();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [label, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    out.set(String(label).trim(), {
      title: String(v.title ?? '').trim(),
      desc: String(v.desc ?? '').trim(),
      h1: String(v.h1 ?? '').trim(),
    });
  }
  return out;
}

const toList = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : []);

/**
 * config/tags.yaml。与 site.yaml 分开是因为两类配置维护节奏不同（站点配置建站定一次，
 * 标签配置跟着内容长）。必须在第一次 tagSlug() 之前调用：别名表由它装载。
 */
export function loadTagConfig(configDir) {
  const file = path.join(configDir, 'tags.yaml');
  const cfg = fs.existsSync(file) ? yaml.load(fs.readFileSync(file, 'utf8')) || {} : {};
  // 别名表要早于任何标签链接生成，否则 tagSlug() 会退回拼音兜底，URL 就变了
  setTagSlugs(cfg.tagSlugs);
  // 同义归一表：collectTags 分桶前把旧写法并入规范写法
  setTagAliases(cfg.tagAliases);
  return {
    // 标签聚合页的最低资源数，不配就用 MIN_TAG_ITEMS
    min: Number(cfg.tagMin) > 0 ? Number(cfg.tagMin) : MIN_TAG_ITEMS,
    // 不建页的标签（标签本身照常显示，只是不可点）
    exclude: toList(cfg.tagExclude),
    // 与分类页重合但照样要保留页面的标签：区别是 exclude 不建页，这里只是不再告警
    overlapAllow: toList(cfg.tagOverlapAllow),
    meta: tagMetaOf(cfg.tagMeta),
    // 近重复阈值（Jaccard），超了构建告警；配 1 等于关掉
    overlapMax: Number(cfg.tagOverlapMax) > 0 ? Number(cfg.tagOverlapMax) : DEFAULT_TAG_OVERLAP_MAX,
    // 近重复检测的最小条数门槛；要区分「没配」和「配了 0」
    overlapMinSize:
      cfg.tagOverlapMinSize === undefined || cfg.tagOverlapMinSize === null
        ? DEFAULT_TAG_OVERLAP_MIN_SIZE
        : Math.max(0, Number(cfg.tagOverlapMinSize) || 0),
  };
}

/** 把原始数据规整成标准结构，生成 id / 链接列表 / 时间等 */
export function normalizeResources(rawList) {
  const used = new Map();
  const items = [];

  rawList.forEach((raw, index) => {
    const title = String(raw.title || '').trim();
    if (!title) return;

    let id = String(raw.id || slugify(title) || hashId(title || String(index))).trim();
    if (used.has(id)) {
      const n = used.get(id) + 1;
      used.set(id, n);
      id = `${id}-${n}`;
    } else {
      used.set(id, 1);
    }

    const links = [];
    for (const preset of NETDISK_PRESETS) {
      const url = raw[preset.key];
      if (!url) continue;
      links.push({
        kind: preset.kind,
        name: raw[`${preset.kind}_name`] || preset.name,
        url: String(url).trim(),
        // 提取码：优先读约定字段（baidu_code），再回退到数据里实际用的 baidu_pwd
        code:
          raw[preset.code] ? String(raw[preset.code]).trim()
          : raw[`${preset.kind}_pwd`] ? String(raw[`${preset.kind}_pwd`]).trim() : '',
      });
    }
    if (Array.isArray(raw.links)) {
      for (const l of raw.links) {
        if (!l || !l.url) continue;
        links.push({
          kind: l.kind || 'other',
          name: l.name || '网盘链接',
          url: String(l.url).trim(),
          code: l.code ? String(l.code).trim() : '',
        });
      }
    }

    // 内容日期（影视=上映/发行）只认 YAML 的 date 字段。不得回退 updated / added：
    // 详情页「上映 / 发行」、JSON-LD datePublished 与 TG 年份都取此值，回退会把
    // 最近校验日或入库日伪装成发行日（AGG-002 的解析层根因，2026-12-20 修）。
    const date = formatDate(raw.date || '');
    const addedRaw = raw.added || raw.added_at || raw.created || '';
    const added = formatDate(addedRaw);
    // 最近校验日：给旧页补内容 / 复核链接时手写的当天日期，lastmod 用它体现真实更新（不回填、不伪造）
    const updated = formatDate(raw.verified || raw.updated || '');
    // 排序键带时间：只写日期的按当天 00:00，写了时分的可精确到入库时刻
    const sortKey = formatDateTime(addedRaw) || '9999-12-31T00:00';
    // 标签只留「属性词」：作品名 / 种子名当标签的（「一级方程式：疾速争胜 Formula 1: …」这类）
    // 在卡片和详情页都是一整行噪音，还够格建出一个与分类页重复的聚合页。
    // 但英文原名对站内搜索有用（「Zootopia」搜「疯狂动物城」），所以原始标签另存 keywords 供搜索索引使用。
    const allTags = toTags(raw.tags);
    const tags = allTags.filter((t) => !isTitleNoise(t, title));
    // 多季剧的「同系列」：标题去掉季号即系列名，season 存季号。数据里不写、也不靠标签维护
    const seriesBase = String(title).replace(SEASON_SUFFIX_RE, '').trim();
    const hasSeason = seriesBase !== title;
    const season = hasSeason ? parseSeasonNo(String(title).slice(seriesBase.length)) : 0;
    items.push({
      id,
      title,
      category: String(raw.category || '未分类').trim(),
      tags,
      keywords: allTags.join(' '),
      series: hasSeason && seriesBase.length >= 2 ? seriesBase : '',
      season,
      description: clipDesc(raw.description || raw.desc || ''),
      files: parseFiles(raw),
      image: raw.image ? String(raw.image) : '',
      date,
      added,
      updated,
      links,
      primary: links[0] || null,
      dead: !!raw.dead,
      // 未填 added 视为最新，排在最前
      sortKey,
      order: index,
    });
  });

  /** 取 id 末尾的编号，用于同日加入时按加入顺序（编号大者在后）排序 */
  function idNum(id) {
    const m = String(id).match(/(\d+)$/);
    return m ? Number(m[1]) : -1;
  }

  // 入库时刻倒序（同一天的按实际先后）→ 同刻按编号倒序 → 上映日期倒序 → 文件内原序
  items.sort((a, b) => {
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? 1 : -1;
    const na = idNum(a.id);
    const nb = idNum(b.id);
    if (na !== nb) return nb - na;
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.order - b.order;
  });

  const counts = new Map();
  for (const it of items) counts.set(it.category, (counts.get(it.category) || 0) + 1);
  return { items, counts };
}

/** 分类顺序：site.yaml 指定的优先，其余按资源数量倒序追加 */
export function orderCategories(site, counts) {
  const ordered = [];
  const seen = new Set();
  for (const c of site.categories) {
    if (counts.has(c) && !seen.has(c)) {
      ordered.push(c);
      seen.add(c);
    }
  }
  const rest = [...counts.entries()]
    .filter(([c]) => !seen.has(c))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
  for (const [c] of rest) ordered.push(c);
  return ordered;
}
