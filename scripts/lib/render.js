import { categorySlug, tagSlug, tagKey } from './data.js';
// 卡片模板与浏览器端（theme/assets/app.js）共用同一份：改结构两边同步生效
import { esc, tileHtml } from '../../theme/assets/card.js';
// 页脚导航、面包屑规则、可见层与结构化数据的唯一来源
import { footNav, pageTypeOf, crumbTrail, crumbHtml, breadcrumbJsonLd, withBreadcrumb } from './nav.js';

// 「最新」角标的判定不在渲染层：build.js 用 newestIdsOf() 算好后通过 ctx.newestIds 传进来，
// 保证首页 / 分类页 / 搜索索引标的是同一批

/** 访问追踪（stats: local 时启用）：种一年期 vid cookie + /hit 信标，供后台 sitestats.py 统计 UV。
 *  只做追踪，不渲染任何可见数字（页脚 PV/UV 显示已移除；详情页浏览量、热门榜由 app.js 另行拉取 /stats.json） */
const TRACK_SCRIPT = `<script>
(function () {
  var exp = new Date(Date.now() + 31536000000).toUTCString();
  if (!/(^|; )vid=/.test(document.cookie)) {
    document.cookie = 'vid=v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) +
      '; expires=' + exp + '; path=/; SameSite=Lax';
  }
  // 回发确认信标：服务端据此把「首访即走」的访客也计入 UV（信标本身不计访问量）
  try {
    if (navigator.sendBeacon) navigator.sendBeacon('/hit');
    else fetch('/hit', { method: 'POST', keepalive: true }).catch(function () {});
  } catch (e) {}
})();
</script>`;

/** 平台图标：24×24 视口，fill currentColor（页脚只出图标，不出账号文字）。 */
const ICONS = {
  // 邮箱：Lucide 图标库的 mail（ISC 协议），24×24 描边信封
  email:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="2" y="4" width="20" height="16" rx="2"/>' +
    '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/>' +
    '</g>',
  // 用户组 / 群聊：Lucide users（ISC），反馈条「加入夸克群」用
  users:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>' +
    '<circle cx="9" cy="7" r="4"/>' +
    '<path d="M22 21v-2a4 4 0 0 0-3-3.87"/>' +
    '<path d="M16 3.13a4 4 0 0 1 0 7.75"/>' +
    '</g>',
  // 复制：Lucide copy（ISC），反馈条「复制夸克群口令」与分享区「复制资源信息」共用
  copy:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="8" y="8" width="14" height="14" rx="2"/>' +
    '<path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>' +
    '</g>',
  // 分享：Lucide share-2（ISC）三节点连线，分享区「分享」用
  share:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>' +
    '<path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>' +
    '</g>',
  // 图片：Lucide image（ISC），分享区「复制海报」用
  image:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/>' +
    '<path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>' +
    '</g>',
  // 链接：Lucide link（ISC），分享区「复制网址」用
  link:
    '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>' +
    '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' +
    '</g>',
  // QQ：官方品牌图标（企鹅剪影），取自 Simple Icons（CC0 协议），24×24 视口实心路径
  qq:
    '<path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"/>',
};
// cls 可换：图标不只页脚用（详情页反馈条也用），类名跟着所在区块走
const iconSvg = (key, cls = 'foot__icon') =>
  ICONS[key]
    ? `<svg class="${cls}" viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">${ICONS[key]}</svg>`
    : '';

// 页面 H1 同一行右侧的邀请链接（首页与各分类页共用）。外部站，统一 nofollow + noopener
const PAGE_INVITES = [];
/** 标题栏右侧整组链接：公告 + 邀请 + 「热榜 TOP 30」。整组包在 .page__aside 里，
 *  桌面端由它 margin-left:auto 顶到行尾；窄屏整组独占一行、左对齐（见 style.css 移动端）。
 *  公告跟在 H1 的「N 个资源」之后，不再占顶部通栏；文案与链接来自 site.yaml 的 notice。 */
const titleAsideLinks = (ctx = {}) => {
  const n = ctx.site && ctx.site.notice;
  const notice =
    n && n.enabled !== false && n.text && n.href
      ? `<a class="page__notice" href="${esc(n.href)}"><span class="page__notice-badge">公告</span>${esc(n.text)}${n.more ? ` · ${esc(n.more)}` : ''}</a>`
      : '';
  return (
    '<span class="page__aside">' +
    notice +
    PAGE_INVITES.map(
      (i) =>
        `<a class="page__invite" href="${esc(i.href)}" title="${esc(i.title)}" target="_blank" rel="noopener noreferrer nofollow">${esc(i.label)}</a>`
    ).join('') +
    '<a class="page__hot" href="/hot/">热榜 TOP 30 →</a>' +
    '</span>'
  );
};

// 页脚导航入口与面包屑规则已收敛到 scripts/lib/nav.js，别在本文件另写一份

// 衡天云联盟推广位：图片 + 赞助链接。rel=sponsored 是 Google 对联盟/赞助链接的硬性要求
function promoLinkOf(site) {
  const p = site.promo;
  if (!p) return '';
  return p.defaultHref === 'register' && p.registerHref ? p.registerHref : p.activityHref;
}
function promoBanner({ src, href, alt, text, cls = '', w = 0, h = 0 }) {
  const dims = w && h ? ` width="${w}" height="${h}"` : '';
  return `<div class="promo ${cls}">
  <a class="promo__link" href="${esc(href)}" target="_blank" rel="sponsored noopener noreferrer" title="${esc(text)}">
    <img class="promo__img" src="${esc(src)}" alt="${esc(alt)}"${dims} loading="lazy" decoding="async">
  </a>
</div>`;
}
function promoFooter(site) {
  const p = site.promo;
  if (!p || p.enabled === false) return '';
  const alt = `${p.brand || '推广'} · ${p.text || ''}`;
  return promoBanner({ src: '/promo/hengtianyun/640x60.webp', href: promoLinkOf(site), alt, text: p.text || '', cls: 'promo--footer', w: 640, h: 60 });
}
// 详情页二维码卡片下方的推广位：沿用 600x400 原设计图，宽度跟随媒体列（桌面 ≈218px，窄屏独占一行）
function promoQr(site) {
  const p = site.promo;
  if (!p || p.enabled === false) return '';
  const alt = `${p.brand || '推广'} · ${p.text || ''}`;
  return promoBanner({ src: '/promo/hengtianyun/600x400.webp', href: promoLinkOf(site), alt, text: p.text || '', cls: 'promo--qr', w: 600, h: 400 });
}

/** contact 的 key 允许中英多写法（email / 邮箱、qq / qq群），统一转小写后比对 */
const EMAIL_KEY = /^(email|邮箱)$/;
const QQ_KEY = /^(qq|qq群|qq group)$/;
const HTTP_RE = /^https?:/;
const PATH_RE = /^\//;

/** 在 site.contact 里按 key 取第一个非空值；accept 可再加一道值校验（如必须是链接） */
function contactValue(contact, keyRe, accept = () => true) {
  if (!contact || typeof contact !== 'object') return '';
  for (const [k, v] of Object.entries(contact)) {
    const val = String(v ?? '').trim();
    if (val && keyRe.test(String(k).trim().toLowerCase()) && accept(val)) return val;
  }
  return '';
}
/** 备用邮箱（key 写 email 或 邮箱 都认），没有则返回空串 */
const emailOf = (contact) => contactValue(contact, EMAIL_KEY);
/** QQ 群加入链接（key 写 qq / qq群 / qq group，且必须是个网址），没有则返回空串 */
const qqLinkOf = (contact) => contactValue(contact, QQ_KEY, (v) => HTTP_RE.test(v));

/** 页面上只出图标，账号名写进 aria-label / title；groupName 是 site.yaml 的 qqGroup */
const contactItems = (contact, groupName = '') => {
  const group = String(groupName || '').trim();
  return contact && typeof contact === 'object'
    ? Object.entries(contact)
        .filter(([, v]) => v && String(v).trim())
        .map(([rawKey, rawVal]) => {
          const key = String(rawKey).trim().toLowerCase();
          const val = String(rawVal).trim();
          if (EMAIL_KEY.test(key))
            return { label: '邮箱', icon: iconSvg('email'), href: `mailto:${val}`, text: val };
          if (QQ_KEY.test(key))
            return {
              label: group ? `QQ群「${group}」` : 'QQ群',
              icon: iconSvg('qq'),
              href: val,
              text: `加入${group || 'QQ群'}`,
            };
          return {
            label: rawKey,
            href: HTTP_RE.test(val) || PATH_RE.test(val) ? val : '',
            text: val,
          };
        })
    : [];
};
const contactHtml = (contact, groupName = '') => {
  const items = contactItems(contact, groupName);
  if (!items.length) return '';
  const links = items
    .map((i) => {
      const inner = i.icon || esc(i.label);
      const aria = ` aria-label="${esc(i.label)} ${esc(i.text)}"`;
      const title = ` title="${esc(i.label)}"`;
      if (!i.href) return `<span${title}>${inner}</span>`;
      const attrs = HTTP_RE.test(i.href) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${esc(i.href)}"${attrs}${title}${aria}>${inner}</a>`;
    })
    .join('');
  return `<p class="foot__contact">${links}</p>`;
};

/** 2026-11-15 起 URL 带分类：分类页 /<slug>/，详情页 /<slug>/<id>/。
 *  id → 分类 slug 由 build.js 在读完 data/*.yaml 后注入一次，itemHref(id) 的调用点不用改签名，
 *  且路径以数据里的 category 为准（不靠 id 前缀约定，换分类重编号也不会指错目录）。 */
let ITEM_PATHS = new Map();
export function setItemPaths(items) {
  ITEM_PATHS = new Map(items.map((it) => [it.id, categorySlug(it.category)]));
}
/** 详情页链接：id 一律 encodeURIComponent，中文 / 特殊字符 id 才不会破坏 URL */
export function itemHref(id) {
  const slug = ITEM_PATHS.get(id);
  if (!slug) throw new Error(`itemHref: 未注册的资源 id ${id}（build.js 需先调用 setItemPaths）`);
  return `/${encodeURIComponent(slug)}/${encodeURIComponent(id)}/`;
}
export function catHref(category) {
  return `/${encodeURIComponent(categorySlug(category))}/`;
}
/** 分类 RSS 地址：分类页路径后面直接接 feed.xml */
export function catFeedHref(category) {
  return `${catHref(category)}feed.xml`;
}
/** 标签聚合页链接：slug 由 tagSlug() 决定，与生成页面时用的是同一个函数 */
export function tagHref(tag) {
  return `/tag/${encodeURIComponent(tagSlug(tag))}/`;
}

function catNav(categories, counts, activeCat, total) {
  const items = [
    `<a class="cat${activeCat ? '' : ' is-on'}" href="/">全部<span class="cat__n">${total}</span></a>`,
    `<a class="cat cat--following" href="/following/" title="持续更新中～">追热播</a>`,
    ...categories.map(
      (c) =>
        `<a class="cat${c === activeCat ? ' is-on' : ''}" href="${catHref(c)}">${esc(c)}<span class="cat__n">${counts.get(c) || 0}</span></a>`
    ),
  ];
  return `<nav class="cats" aria-label="分类">${items.join('')}</nav>`;
}

/** 分类 → schema.org 类型。没列出的落到 CreativeWork：猜错类型比不标更糟 */
const SCHEMA_TYPE = {
  电影: 'Movie',
  电视剧: 'TVSeries',
  纪录片: 'TVSeries',
  动漫: 'Animation',
  游戏: 'VideoGame',
  软件: 'SoftwareApplication',
  电子书: 'Book',
  课程: 'Course',
};

/** 详情页 title 后缀：只有资源名的话接不住「片名 + 网盘下载」这类长尾词 */
const TITLE_SUFFIX = {
  电影: '电影网盘资源',
  电视剧: '电视剧网盘资源',
  纪录片: '纪录片网盘资源',
  动漫: '动漫网盘资源',
  游戏: '游戏网盘下载',
  软件: '软件网盘下载',
  电子书: '电子书网盘下载',
  课程: '课程网盘资源',
};

/** 结构化数据里最多列多少条：全量链接由正文的 <a> 给蜘蛛，这里只给个概览 */
const JSONLD_ITEMS = 30;

/** ItemList 节点：列表页与全量索引页共用 */
function itemListJsonLd(items, baseUrl) {
  return {
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.slice(0, JSONLD_ITEMS).map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${baseUrl}${itemHref(it.id)}`,
      name: it.title,
    })),
  };
}
/** WebSite 节点：Google「网站名称」功能读它（要求 name + url） */
function websiteJsonLd(baseUrl, site) {
  return {
    '@type': 'WebSite',
    '@id': `${baseUrl}/#website`,
    url: `${baseUrl}/`,
    name: site.title,
    description: site.description,
  };
}
/** CollectionPage 节点：列表页与全量索引页共用 */
function collectionPageJsonLd({ baseUrl, path, name, items }) {
  return {
    '@type': 'CollectionPage',
    '@id': `${baseUrl}${path}#page`,
    url: `${baseUrl}${path}`,
    name,
    isPartOf: { '@id': `${baseUrl}/#website` },
    mainEntity: itemListJsonLd(items, baseUrl),
  };
}

function jsonLdBlock(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** 各家 meta name 不统一（Bing 叫 msvalidate.01），手拼写错等于没验证且看不出问题，所以固定映射 */
const VERIFICATION_META = {
  google: 'google-site-verification',
  bing: 'msvalidate.01',
  baidu: 'baidu-site-verification',
  '360': '360-site-verification',
  sogou: 'sogou_site_verification',
  shenma: 'shenma-site-verification',
  bytedance: 'bytedance-verification-code',
  yandex: 'yandex-verification',
};

/** 未配置或值为空时返回空串，不往页面里塞空标签 */
function verificationMeta(site) {
  const conf = site.verification;
  if (!conf || typeof conf !== 'object') return '';
  const tags = Object.entries(conf)
    .map(([engine, token]) => {
      const content = String(token ?? '').trim();
      if (!content) return '';
      const key = String(engine).trim().toLowerCase();
      const name = VERIFICATION_META[key] || `${key}-site-verification`;
      return `<meta name="${esc(name)}" content="${esc(content)}">`;
    })
    .filter(Boolean);
  return tags.length ? `${tags.join('\n')}\n` : '';
}

function layout({
  site,
  title,
  description,
  activeCat,
  categories,
  counts,
  total,
  body,
  head = '',
  // 默认宽容器，已经是全站唯一档位；要窄才显式传 false（见 docs/README.md）
  wide = true,
  baseUrl = '',
  footerBaseUrl = '',
  canonicalPath = '/',
  ogImage = '',
  ogImageSize = null,
  shareImage = '',
  ogType = 'website',
  // 分享卡片专用标题/描述：不传时沿用 title / description。
  // 详情页用它去掉与 og:site_name 重复的站名后缀、与标题重复的片名前缀；
  // SEO 的 <title> 与 <meta name="description"> 不受影响
  ogTitle = '',
  ogDescription = '',
  jsonLd = null,
  keywords = '',
  noindex = false,
  assetVersion = '',
  searchIndexUrl = '/search-index.json',
  footNavCurrent = '',
  rssHref = '/feed.xml',
  iconVersion = '',
  crumbData = {},
}) {
  // 静态资源带版本号：nginx 对 css/js/图片设了 30 天缓存，改了必须换 URL 才会被重新拉取
  const v = assetVersion ? `?v=${assetVersion}` : '';
  // 图标按文件内容取版本：只换 logo 时也能立刻破掉浏览器缓存，不必等 css 版本号变化
  const iv = iconVersion ? `?v=${iconVersion}` : v;
  // 标题里已含站名（如首页 homeTitle）时不再重复拼接
  const fullTitle = title === site.title || title.includes(site.title) ? title : `${title} - ${site.title}`;
  const canonical = `${baseUrl}${canonicalPath}`;
  // og:image 缺图时回退站点级分享卡：详情/分类页资源没图也不能让社交分享裸奔
  const ogSrc = ogImage || shareImage;
  const ogImg = ogSrc && ogSrc.startsWith('/') ? `${baseUrl}${ogSrc}` : ogSrc;
  // 访问统计：页脚占位数字 + 取数脚本成对出现，判断一次就够
  const localStats = site.stats === 'local';
  // 面包屑：页面类型、层级、可见层与 BreadcrumbList 全部由 nav.js 一处决定，页面函数不再手写
  const trail = crumbTrail(pageTypeOf({ canonicalPath, footNavCurrent }), {
    siteTitle: site.title,
    category: activeCat,
    categoryHref: activeCat ? catHref(activeCat) : '',
    ...crumbData,
  });
  const crumbAside = trail && trail.aside ? titleAsideLinks({ site }) : '';
  const crumb = crumbHtml(trail, crumbAside);
  const finalJsonLd = withBreadcrumb(jsonLd, breadcrumbJsonLd(trail, baseUrl), trail ? trail.at : -1);
  const headInner =
    `<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<link rel="icon" href="/favicon.svg${iv}" type="image/svg+xml">\n` +
    `<link rel="alternate icon" href="/favicon.ico${iv}" sizes="any">\n` +
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png${iv}">\n` +
    (rssHref ? `<link rel="alternate" type="application/rss+xml" title="${esc(site.title)} RSS" href="/${rssHref.replace(/^\//, '')}">\n` : '') +
    `<title>${esc(fullTitle)}</title>\n` +
    `<meta name="description" content="${esc(description || site.description)}">\n` +
    (keywords ? `<meta name="keywords" content="${esc(keywords)}">\n` : '') +
    `<meta name="robots" content="${noindex ? 'noindex,follow' : 'index,follow'}">\n` +
    verificationMeta(site) +
    `<link rel="canonical" href="${esc(canonical)}">\n` +
    `<meta name="theme-color" content="#4B3FE3">\n` +
    `<meta property="og:type" content="${esc(ogType)}">\n` +
    `<meta property="og:site_name" content="${esc(site.title)}">\n` +
    `<meta property="og:title" content="${esc(ogTitle || fullTitle)}">\n` +
    `<meta property="og:description" content="${esc(ogDescription || description || site.description)}">\n` +
    `<meta property="og:url" content="${esc(canonical)}">\n` +
    `<meta property="og:locale" content="zh_CN">\n` +
    (ogImg ? `<meta property="og:image" content="${esc(ogImg)}">\n` : '') +
    (ogImg && ogImageSize ? `<meta property="og:image:width" content="${ogImageSize.w}">\n<meta property="og:image:height" content="${ogImageSize.h}">\n` : '') +
    `<meta name="twitter:card" content="summary_large_image">\n` +
    `<meta name="twitter:title" content="${esc(ogTitle || fullTitle)}">\n` +
    `<meta name="twitter:description" content="${esc(ogDescription || description || site.description)}">\n` +
    (ogImg ? `<meta name="twitter:image" content="${esc(ogImg)}">\n` : '') +
    `<link rel="stylesheet" href="/assets/tokens.css${v}">\n` +
    `<link rel="stylesheet" href="/assets/style.css${v}">\n` +
    `<meta name="search-index-url" content="${esc(searchIndexUrl)}">\n` +
    `<link rel="preconnect" href="https://pagead2.googlesyndication.com" crossorigin>\n` +
    `<link rel="preconnect" href="https://www.clarity.ms" crossorigin>\n` +
    `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-5363695594162175" crossorigin="anonymous"></script>\n` +
    `<script type="text/javascript">
    (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
    })(window, document, "clarity", "script", "z8v06ndwwd");
</script>\n` +
    head +
    (finalJsonLd ? jsonLdBlock(finalJsonLd) : '');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
${headInner}</head>
<body${wide ? ' class="page--wide"' : ''}>
<header class="top">
  <div class="wrap top__inner">
    <a class="top__brand" href="/"><img class="top__logo" src="/favicon.svg${iv}" width="24" height="24" alt="">${esc(site.title)}</a>
    <form class="top__search" role="search" onsubmit="return false">
      <input id="q" type="search" placeholder="搜索资源…" autocomplete="off" aria-label="搜索资源">
    </form>
  </div>
</header>
${catNav(categories, counts, activeCat, total)}
<main class="wrap">
${crumb}${body}
</main>
${promoFooter(site)}
<footer class="foot wrap">
  ${footNav(footNavCurrent, footerBaseUrl || baseUrl)}
  <p>共 ${total} 个资源 · ${esc(site.disclaimer)}</p>
  ${site.icp ? `<p class="foot__icp">${esc(site.icp)}</p>` : ''}
  ${contactHtml(site.contact, site.qqGroup)}
</footer>
${localStats ? TRACK_SCRIPT : ''}
<script type="module" src="/assets/app.js${v}"></script>
</body>
</html>
`;
}

/** 构建期渲染卡片：把资源条目与配图映射摊平成模板需要的字段 */
function cardHtml(item, images, isNew = false, eager = false) {
  const img = images.get(item.id) || {};
  return tileHtml({
    href: itemHref(item.id),
    src: img.card || img.thumb,
    title: item.title,
    category: item.category,
    tags: item.tags,
    isNew,
    eager,
    resId: encodeURIComponent(item.id),
  });
}

/** 首页每个分类展示的条数：PC 端宫格 5 列，取 5 正好排满一行 */
const HOME_PER_CAT = 5;

/** 顺序 fixed = site.yaml 的分类顺序（位置稳定）；recent = 按各分类最新入库倒序（新货自动上浮） */
function homeGroups(items, categories, byCat, perCat, order) {
  const pool = byCat || new Map();
  const groups = (categories || [])
    .map((cat) => {
      // byCat 由 build.js 传入；万一没传，就地按 items 分组，不至于渲染出一个空白首页
      const list = pool.get(cat) || (items || []).filter((it) => it.category === cat);
      return { cat, list, shown: list.slice(0, perCat) };
    })
    .filter((g) => g.shown.length);
  if (order !== 'recent') return groups;
  // items 已按入库时刻降序，每组的第 0 条就是该分类最新的一条
  const key = (g) => (g.list[0] && g.list[0].sortKey) || '';
  return groups.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}

/** 首页卡片只有「分类数 × 每类几条」，不执行 JS 的爬虫到首页就只剩几个入口；这份清单补一条路。
    每分类最多再列 10 条：全量链接近千条会把首页权重摊薄，蜘蛛走 /all/ 分页或分类页就够了 */
const HOME_NS_PER_CAT = 10;
function noscriptHome(groups) {
  const rest = groups
    .map((g) => ({ cat: g.cat, list: g.list.slice(g.shown.length, g.shown.length + HOME_NS_PER_CAT) }))
    .filter((g) => g.list.length);
  if (!rest.length) return '';
  const n = rest.reduce((sum, g) => sum + g.list.length, 0);
  return `<noscript>
<h2 class="ns__h">更多资源索引（${n} 个）</h2>
${rest
  .map(
    (g) => `<h3 class="ns__cat">${esc(g.cat)}<span class="muted"> · ${g.list.length} 个</span></h3>
<ul class="ns">${g.list.map((it) => `<li><a href="${itemHref(it.id)}">${esc(it.title)}</a></li>`).join('')}</ul>`
  )
  .join('\n')}
</noscript>`;
}

/** 搜索的兜底数据（断网或还没取到 search-index.json 时也能搜）；只内联前两屏，其余异步补齐 */
function listDataScript({ indexAll, activeCat, pageSize }) {
  const indexData = (indexAll || []).filter((it) => !activeCat || it.category === activeCat);
  return `<script type="application/json" id="list-data" data-total="${indexData.length}" data-category="${esc(activeCat)}">${JSON.stringify(indexData.slice(0, pageSize * 2)).replace(/</g, '\\u003c')}</script>`;
}

/** 分区而不排一条大列表：否则电影这类大分类占满首屏，小分类永远沉底看不见 */
function homePage(ctx) {
  const { site, items, categories, total, pageSize, images, baseUrl, indexAll, shareImage, byCat } = ctx;
  // 首页 SEO 文案取自 site.yaml 的 homeTitle / homeDesc / homeH1；{categories} = 分类列表。
  // {total} 已废弃并静默丢弃：资源数每天变，写进 title / description / OG 会让分享卡与
  // 搜索快照长期缓存过期数字（2026-11-15 定）。页面正文里的计数仍实时渲染。
  const homeTitle = site.homeTitle || site.title;
  const homeDesc = String(site.homeDesc || site.description)
    .replace(/\{total\}/g, '')
    .replace(/\{categories\}/g, (categories || []).join('、'));
  const homeH1 = site.homeH1 || '全部资源';

  const perCat =
    Number(site.homePerCategory) > 0 ? Math.floor(Number(site.homePerCategory)) : HOME_PER_CAT;
  const groups = homeGroups(items, categories, byCat, perCat, site.homeCatOrder);
  // 「最新」角标用构建端算好的那一批：今天入库的落在哪个分类就标在哪张卡上
  const newestIds = ctx.newestIds || new Set();
  const shown = groups.flatMap((g) => g.shown);
  const firstImg = (images.get(shown[0] && shown[0].id) || {}).card || '';

  const body = `<h1 class="page__title page__title--home">${esc(homeH1)}${titleAsideLinks(ctx)}</h1>
<div id="results" class="results" hidden></div>
<div id="home">
${groups
    .map(
      (g, gi) => `<section class="home-cat">
  <div class="home-cat__head">
    <h2 class="home-cat__title"><a href="${catHref(g.cat)}">${esc(g.cat)}</a></h2>
    <span class="home-cat__n">${g.list.length} 个</span>
    <a class="home-cat__more" href="${catHref(g.cat)}">查看全部 →</a>
  </div>
  <ul class="grid home-cat__grid">
${g.shown.map((it, i) => cardHtml(it, images, newestIds.has(it.id), gi === 0 && i < 5)).join('\n')}
  </ul>
</section>`
    )
    .join('\n')}
  <p class="home-all"><a class="btn btn--more" href="/all/">查看全部 ${total} 个资源 →</a></p>
</div>
${noscriptHome(groups)}
${listDataScript({ indexAll, activeCat: '', pageSize })}`;

  return {
    title: homeTitle,
    description: homeDesc,
    body,
    canonicalPath: '/',
    ogImage: shareImage || firstImg,
    ogImageSize: shareImage ? { w: 1200, h: 630 } : null,
    // 结构化数据只列首页真渲染出来的卡片：分组后首页展示的就是这几十条，
    // 标成全量条数反而与页面上看到的内容不符
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        websiteJsonLd(baseUrl, site),
        collectionPageJsonLd({ baseUrl, path: '/', name: homeTitle, items: shown }),
      ],
    },
    keywords: `光鸭云盘,${(categories || []).join(',')}`,
    rssHref: '/feed.xml',
  };
}

/** 分类页：单条按入库时间排下来的列表 + 「加载更多」（首页分区后不再走这里） */
function catPage(ctx) {
  const { site, items, activeCat, pageSize, images, baseUrl, indexAll } = ctx;
  const newestIds = ctx.newestIds || new Set();
  const firstImg = (images.get(items[0] && items[0].id) || {}).card || '';

  const restLinks = items.slice(pageSize);
  const noscriptIndex = restLinks.length
    ? `<noscript>
<h2 class="ns__h">${esc(activeCat)}资源索引（共 ${items.length} 个）</h2>
<ul class="ns">${restLinks
      .map((it) => `<li><a href="${itemHref(it.id)}">${esc(it.title)}</a></li>`)
      .join('')}</ul>
</noscript>`
    : '';
  const body = `<h1 class="page__title">${esc(activeCat)}${titleAsideLinks(ctx)}</h1>
<div id="results" class="results" hidden></div>
<ul id="list" class="grid">
${items.slice(0, pageSize).map((it, i) => cardHtml(it, images, newestIds.has(it.id), i < 5)).join('\n')}
</ul>
${
  items.length > pageSize
    ? `<button id="more" class="btn btn--more" type="button" data-page-size="${pageSize}">加载更多（剩余 ${items.length - pageSize}）</button>`
    : ''
}
${noscriptIndex}
${items.length === 0 ? '<p class="empty">该分类下暂无资源</p>' : ''}
${listDataScript({ indexAll, activeCat, pageSize })}`;

  return {
    title: activeCat,
    description: `${activeCat}资源合集，夸克/光鸭云盘链接，扫码即存`,
    body,
    canonicalPath: catHref(activeCat),
    ogImage: (images.get(items[0]?.id) || {}).og || firstImg,
    ogImageSize: (images.get(items[0]?.id) || {}).og?.includes('/og/') ? { w: 1200, h: 630 } : null,
    // 不要再加 SearchAction：Google 2024-11-21 已下线该富媒体结果，其 urlTemplate `/?q=` 也被 robots 屏蔽。
    // WebSite 本身要留：Google「网站名称」仍读它（要求 name + url）。
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        websiteJsonLd(baseUrl, site),
        collectionPageJsonLd({
          baseUrl,
          path: catHref(activeCat),
          name: `${activeCat} - ${site.title}`,
          items,
        }),
      ],
    },
    keywords: `${activeCat},${activeCat}资源`,
    rssHref: catFeedHref(activeCat),
  };
}

export function listPage(ctx) {
  return layout({ ...ctx, ...(ctx.activeCat ? catPage(ctx) : homePage(ctx)) });
}

/** 「打开转存」实际跳转地址。百度分享链接带官方 ?pwd= 参数：访客在百度账号里开了
    「分享链接自动填充提取码」（网盘设置项）就自动填充，没开通常也会预填输入框——
    提取码随 URL 走，不依赖剪贴板，微信内置浏览器这类魔改环境也更稳。
    展示用的 <code> 与「复制链接」仍给原始短链；URL 里已有 pwd 参数或无提取码时原样返回。
    锚点（#）必须保持在末尾，query 插在它前面 */
function openHref(link) {
  const url = String(link.url || '').trim();
  if (link.kind !== 'baidu' || !link.code || /[?&]pwd=/.test(url)) return url;
  const hashAt = url.indexOf('#');
  const base = hashAt === -1 ? url : url.slice(0, hashAt);
  const frag = hashAt === -1 ? '' : url.slice(hashAt);
  return `${base}${base.includes('?') ? '&' : '?'}pwd=${encodeURIComponent(link.code)}${frag}`;
}

function linkRow(link) {
  const code = link.code
    ? `<span class="linkrow__code">提取码 <b>${esc(link.code)}</b><button class="btn btn--mini" type="button" data-copy="${esc(link.code)}">复制</button></span>`
    : '';
  // 主 CTA：「打开转存」是唯一显眼按钮（btn--primary），复制降级为 mini 次级操作。
  // 有提取码时点主按钮会先自动复制提取码再跳新标签页（app.js 的 data-open-code 分支），
  // 省掉「点开链接 → 回头找提取码」的断点；百度链接另带 ?pwd= 自动填充（openHref），双保险；
  // data-ev 供转存点击埋点统计
  const openAttrs =
    ' data-ev="open"' +
    (link.code ? ` data-open-code="${esc(link.code)}"` : '');
  return `<div class="linkrow">
  <span class="linkrow__name">${esc(link.name)}</span>
  <code class="linkrow__url">${esc(link.url)}</code>
  ${code}
  <a class="btn btn--primary" href="${esc(openHref(link))}" target="_blank" rel="noopener noreferrer"${openAttrs}>打开转存</a>
  <button class="btn btn--mini" type="button" data-copy="${esc(link.url)}">复制链接</button>
</div>`;
}

/** 分享文案的一句话概要：简介已补到 300 字，整段塞进去会淹没链接，只取第一句 */
function summaryOf(item, max = 60) {
  const raw = String(item.description || '').trim();
  if (!raw) return '';
  const body = raw.split('｜')[0].trim();
  const first = body.match(/^[^。！？!?]+[。！？!?]?/);
  let s = ((first ? first[0] : body) || '').trim();
  if (s.length > max) {
    const cut = s.slice(0, max);
    // 硬切会切出半截词（「…全球月活」），优先退到 max 内最后一个句读处再断；
    // 退得太狠（不足 6 成）就宁可硬切，否则一句话会被砍成半句。
    const last = Math.max(cut.lastIndexOf('，'), cut.lastIndexOf('、'), cut.lastIndexOf('；'));
    s = last > max * 0.6 ? cut.slice(0, last) : cut.replace(/[，,、；;：:]$/, '');
    s += '…';
  }
  return s;
}

/** 长简介按句子语义分段：作者已用空行分段的保持原样，单行长文自动均衡拆段。 */
function paragraphizeDescription(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  const explicit = text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const paragraph of explicit) {
    const flat = paragraph.replace(/\s*\n\s*/g, ' ').trim();
    const chars = [...flat];
    if (chars.length < 180 || explicit.length > 1) {
      out.push(flat);
      continue;
    }
    const sentences = flat.match(/[^。！？!?]+[。！？!?]+|[^。！？!?]+$/g) || [flat];
    if (sentences.length < 2) {
      out.push(flat);
      continue;
    }
    const count = Math.min(4, Math.ceil(chars.length / 170));
    const target = chars.length / count;
    let current = '';
    const total = sentences.join('');
    for (const sentence of sentences) {
      current += sentence;
      if ([...current].length >= target && current !== total) {
        out.push(current.trim());
        current = '';
      }
    }
    if (current.trim()) out.push(current.trim());
  }
  return out;
}

function descriptionHtml(raw) {
  const paragraphs = paragraphizeDescription(raw);
  if (!paragraphs.length) return '<div class="detail__desc"><span class="muted">暂无介绍</span></div>';
  return `<div class="detail__desc">${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}</div>`;
}

/** 标签转 hashtag：只留中英文、数字、下划线，空格与标点并成 _，
    否则「一位好律师 Un bon avocat」这类原名粘到 TG 里点不动。
    只取前 3 个（用户定稿）：再多在群里就是一串噪音，分类/类型/题材刚好三个够用 */
function hashtagOf(tags) {
  return [...new Set((tags || []).map((t) => String(t).trim()).filter(Boolean))]
    .map((t) => t.replace(/[^0-9A-Za-z\u4e00-\u9fa5_]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_'))
    .filter(Boolean)
    .slice(0, 3)
    .map((t) => `#${t}`)
    .join(' ');
}

/** 分享文案里的网盘名（用户定稿口径）：夸克=夸克网盘、百度=百度云盘、光鸭=光鸭云盘。
    其余网盘沿用数据里的名字（阿里云盘 / 天翼云盘 / UC网盘 / 迅雷网盘 / 115网盘 / 移动云盘）。 */
const SHARE_NETDISK_LABEL = {
  quark: '夸克网盘',
  baidu: '百度云盘',
  guangya: '光鸭云盘',
};

/** 复制资源信息 / 分享出去的文案：字段固定为「名称 / 描述 / 网盘链接 / 原文链接 / 大小 / 标签」，
    粘到 TG 等地方即可直接发。大小没有就留空，链接按条目真实网盘逐条列出、
    行首写网盘名（夸克网盘 / 百度云盘 / 光鸭云盘…）而不是一律叫「链接」，
    末尾附本页地址当「原文链接」，
    不写死集数、清晰度等数据里没有的信息。 */
function shareTextOf(item, pageUrl) {
  const links = item.links.map(
    (l) => `${SHARE_NETDISK_LABEL[l.kind] || l.name || '网盘链接'}：${l.url}${l.code ? ` 提取码 ${l.code}` : ''}`
  );
  const lines = [
    `名称：${item.title}`,
    `描述：${summaryOf(item, 120)}`,
    ...links,
  ];
  if (pageUrl) lines.push(`原文链接：${pageUrl}`);
  lines.push(`大小：${item.files?.size || ''}`);
  lines.push(`标签：${hashtagOf(item.tags)}`);
  return lines.join('\n');
}

// 详情页反馈条上方的光鸭邀请链接（站长指定的推广位，rel=sponsored）
const GUANGYA_PROMO_URL =
  'https://www.guangyapan.com/a?id=2&noActionBar=true&noStatusBar=true&noNavigationBar=true&code=HKKV9V#/activity/invite/share';

/** 详情页反馈条：紧跟转存链接下面——用户刚发现链接打不开，此刻正需要出口。
    不放二维码（海报旁 qrbox 已是转存码，同屏再放会被扫错）、不用实底按钮（兜底动作不抢主操作），
    主路径纯 <a> 零 JS；口令复制按钮是渐进增强（复用 app.js 的 data-copy），
    noscript 时口令仍以文本露出可手选。夸克群入群与口令按钮排在 QQ 群前面 */
function feedbackBar({ site, item, baseUrl }) {
  if (site.detailFeedback === false) return '';
  const qq = qqLinkOf(site.contact);
  const email = emailOf(site.contact);
  const quark = quarkGroupOf(site);
  const showQuark = quark && quark.detail;
  if (!qq && !email && !showQuark) return '';

  const group = String(site.qqGroup || '').trim();
  const pageUrl = `${baseUrl}${itemHref(item.id)}`;
  // 邮件预填：带上 id 与页面地址，站长收到就能直接定位到是哪条资源
  const body = [
    `资源：${item.title}`,
    `ID：${item.id}`,
    `页面：${pageUrl}`,
    `反馈类型：（链接打不开 / 文件损坏 / 内容有误 / 想找的资源 / 其他）`,
    `说明：（请描述；选「想找的资源」请写清名称、年份或版本）`,
  ].join('\n');

  const hint =
    (item.links.length ? '资源许愿、链接打不开或资源有误？' : '暂无可用链接？') +
    (showQuark && quark.code
      ? ` 夸克群口令 <code>${esc(quark.code)}</code>（复制后打开夸克 App 可加群）。`
      : '');
  // 四个按钮统一带图标：同一份 ICONS + .feedback__icon，颜色与尺寸由 CSS 统一收口
  const btns = [
    showQuark
      ? `<a class="btn" href="${esc(quark.url)}" target="_blank" rel="noopener noreferrer" aria-label="加入${esc(
          quark.name
        )}夸克网盘群">${iconSvg('users', 'feedback__icon')}加入夸克群</a>`
      : '',
    showQuark && quark.code
      ? `<button class="btn" type="button" data-copy="${esc(quark.code)}">${iconSvg('copy', 'feedback__icon')}复制夸克群口令</button>`
      : '',
    qq
      ? `<a class="btn" href="${esc(qq)}" target="_blank" rel="noopener noreferrer" aria-label="加入${
          group ? `${esc(group)}QQ群` : 'QQ群'
        }">${iconSvg('qq', 'feedback__icon')}加入QQ群</a>`
      : '',
    email
      ? `<a class="btn" href="mailto:${email}?subject=${encodeURIComponent(
          `[资源反馈] ${item.title}`
        )}&amp;body=${encodeURIComponent(body)}">${iconSvg('email', 'feedback__icon')}邮件反馈</a>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return `<aside class="feedback" aria-label="问题反馈">
  <p class="feedback__hint">${hint}</p>
  <div class="feedback__row">${btns}</div>
</aside>`;
}

// 详情页之间原本零互链，蜘蛛爬进来出不去；这段静态输出给它们一条向深处走的路（理由见 docs/README.md）。
// 取 10 条 = 宫格一行 5 列排满两行，窄屏由 .grid--fit 藏掉末行零头
// 2026-11-16：前 RELATED_RESERVE 个主位仍按「标签交集 + 最新」保证相关，末 4 个保底位做同分类
// 老条目轮换——原逻辑在交集为 0 时退化成「全站最新优先」，近千个详情页都在推同一批新条目，
// 老页只剩相邻翻页两条入链（实测 1040 页里 503 页详情间入链 <5，docs「详情页孤岛」）。轮换用
// 条目 id 尾号做确定性偏移：同一条目永远取到同一批保底（构建幂等），全站合起来入链自然铺匀。
const RELATED_RESERVE = 4;

/** 详情页索引：一次遍历建好「按分类」「按系列」「按标签」的活链索引，供每条详情页复用。
 *  原来每条详情页都对所有条目做 3 次 filter + 2 次 sort，千条规模下是构建最大热点。 */
export function buildDetailIndex(all = []) {
  const alive = all.filter((it) => !it.dead);
  const byCat = new Map();
  const bySeries = new Map();
  const byTag = new Map();
  const byId = new Map(alive.map((it) => [it.id, it]));
  for (const it of alive) {
    if (!byCat.has(it.category)) byCat.set(it.category, []);
    byCat.get(it.category).push(it);
    if (it.series) {
      if (!bySeries.has(it.series)) bySeries.set(it.series, []);
      bySeries.get(it.series).push(it);
    }
    for (const t of it.tags || []) {
      if (!byTag.has(t)) byTag.set(t, []);
      byTag.get(t).push(it);
    }
  }
  const newer = (a, b) =>
    String(b.added || '').localeCompare(String(a.added || '')) || String(b.id).localeCompare(String(a.id));
  // 各分类池按 added 倒序预排一次，后续 slice 即可，不再每条详情页重排
  for (const pool of byCat.values()) pool.sort(newer);
  for (const pool of bySeries.values()) {
    pool.sort((a, b) => (a.season || 0) - (b.season || 0) || String(a.id).localeCompare(String(b.id)));
  }
  return { byCat, bySeries, byTag, byId };
}

function relatedOf(item, index, n = 10) {
  const tags = new Set(item.tags || []);
  // 标签交集：用倒排表按命中最多的标签收集候选并计分，替代每条目标全量 filter
  const scores = new Map();
  for (const t of tags) {
    for (const it of index.byTag.get(t) || []) {
      if (it.id !== item.id) scores.set(it.id, (scores.get(it.id) || 0) + 1);
    }
  }
  const newer = (a, b) =>
    String(b.added || '').localeCompare(String(a.added || '')) || String(b.id).localeCompare(String(a.id));
  const sameCat = (index.byCat.get(item.category) || []).filter((it) => it.id !== item.id);
  const picked = sameCat
    .slice()
    .sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0) || newer(a, b))
    .slice(0, n - RELATED_RESERVE);
  // 保底轮换位：候选 = 同分类活链、主位未占用的，按入库时间倒序排池；偏移量取 id 尾号，
  // 等距步长跨全池取 RELATED_RESERVE 条——推荐分散到不同入库批次，而不是连着同一批
  const seen = new Set([item.id, ...picked.map((it) => it.id)]);
  const pool = sameCat.filter((it) => !seen.has(it.id));
  if (pool.length) {
    const tail = parseInt(String(item.id).split('-')[1], 10) || 0;
    const offset = tail % pool.length;
    const step = Math.max(1, Math.floor(pool.length / RELATED_RESERVE));
    for (let j = 0; picked.length < n && j < pool.length; j++) {
      const it = pool[(offset + j * step) % pool.length];
      if (!seen.has(it.id)) {
        picked.push(it);
        seen.add(it.id);
      }
    }
  }
  // 同分类不够 10 条时才跨分类补：只补有标签交集的，硬凑无关条目没有推荐价值
  if (picked.length < n) {
    const cross = [...scores.keys()]
      .map((id) => (index.byId || new Map()).get(id))
      .filter((it) => it && !seen.has(it.id));
    cross.sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0) || newer(a, b));
    picked.push(...cross.slice(0, n - picked.length));
  }
  return picked;
}

/** 同系列：标题去掉季号后相同、且本身带季号的条目。多季剧自动成组，数据里不用再靠「剧名标签」维护 */
function seriesOf(item, index) {
  if (!item.series) return [];
  return (index.bySeries.get(item.series) || []).filter((it) => it.id !== item.id);
}

/** 「同系列」区块：按季号列全同一部剧的其它季，缺哪季一眼能看出来 */
function seriesBlockOf(item, series) {
  if (!series.length) return '';
  return `<section class="series">
<h2>同系列</h2>
<p class="muted">「${esc(item.series)}」在本站还有 ${series.length} 季，按季号排列：</p>
<div class="tags">${series
    .map((it) => `<a class="tag" href="${itemHref(it.id)}">${it.season ? `第 ${it.season} 季` : esc(it.title)}</a>`)
    .join('')}</div>
</section>`;
}

/** 相关推荐整段：够一行才交给 CSS 修掉末行零头，不足一行就不干预（本来就只有一行） */
function relatedBlock(related, images) {
  const fit = related.length >= 5 ? ' grid--fit' : '';
  return `<h2>相关推荐</h2>
<ul class="grid${fit}">${related.map((it) => cardHtml(it, images, false, false)).join('')}</ul>`;
}

/** 详情页「文件清单」：files.* 的真实规格数据。字段全可选、每页有啥渲染啥——
    不同页面模块长短天然不同，正好破「884 页同一模板同一字数」的判低质特征。
    规格表复用 .facts 样式；目录树用 <pre> 原样呈现 */
const FILE_FIELDS = [
  ['count', '文件总数'],
  ['episodes', '集 / 卷数'],
  ['size', '总大小'],
  ['format', '格式'],
  ['resolution', '分辨率'],
  ['audio', '音轨'],
  ['subtitle', '字幕'],
  ['packed', '打包方式'],
];
function filesBlockOf(item) {
  const f = item.files;
  if (!f) return '';
  const rows = FILE_FIELDS.filter(([k]) => f[k]).map(
    ([k, label]) => `      <tr><th scope="row">${label}</th><td>${esc(String(f[k]))}</td></tr>`
  );
  if (!rows.length && !f.tree) return '';
  return `<section class="files">
    <h2>文件清单</h2>
    <table class="facts">
      <tbody>
${rows.join('\n')}
      </tbody>
    </table>
${f.tree ? `    <pre class="files__tree">${esc(f.tree)}</pre>` : ''}
  </section>`;
}

/** 详情页同分类翻页：只显示标题；分类首条只有「下一个」、末条只有「上一个」，缺的一侧整块不渲染 */
function pagerBlockOf(pager) {
  if (!pager || (!pager.prev && !pager.next)) return '';
  const link = (it, dir) => {
    const dirSpan = `<span class="pager__dir">${dir === 'prev' ? '← 上一个' : '下一个 →'}</span>`;
    const titleSpan = `<span class="pager__title">${esc(it.title)}</span>`;
    // 方向词贴着卡片边缘：上一个在左、下一个在右，标题跟在方向词内侧，两者同一行
    const inner = dir === 'prev' ? `${dirSpan}${titleSpan}` : `${titleSpan}${dirSpan}`;
    return `<a class="pager__item pager__item--${dir}" href="${itemHref(it.id)}" rel="${dir}">${inner}</a>`;
  };
  return `<nav class="pager" aria-label="同分类翻页">
${pager.prev ? link(pager.prev, 'prev') : ''}
${pager.next ? link(pager.next, 'next') : ''}
</nav>`;
}

export function detailPage(ctx) {
  const { site, item, images, qrLinks, baseUrl, tagIndex, shareQr, pager } = ctx;
  // 分类/系列/标签索引由 build.js 一次建好；独立调用（如测试）时现场兜底
  const detailIndex = ctx.detailIndex || buildDetailIndex(ctx.items || []);
  const img = images.get(item.id) || {};
  const isDead = !!item.dead;
  const primary = qrLinks[0];

  const qrSwitch =
    qrLinks.length > 1
      ? `<div class="qrbox__switch">${qrLinks
          .map(
            (l, i) =>
              `<button class="qrbtn${i === 0 ? ' is-on' : ''}" type="button" data-qr="${esc(l.qr)}" data-cap="扫码转存 · ${esc(l.name)}">${esc(l.name)}</button>`
          )
          .join('')}</div>`
      : '';

  const qrBlock = primary
    ? `<div class="qrbox">
  <img id="qrImg" class="qrbox__img" src="${esc(primary.qr)}" width="120" height="120" alt="${esc(primary.name)}二维码">
  <div class="qrbox__cap" id="qrCap">扫码转存 · ${esc(primary.name)}</div>
  ${qrSwitch}
</div>`
    : '';

  // 资源信息块：分类 / 年份 / 入库 / 标签 / 转存来源集中成一眼能扫完的一块，
  // 数据全部来自 YAML 已有字段，不必为它额外维护数据
  const year = item.date ? String(item.date).slice(0, 4) : '';
  const panNames = [...new Set(item.links.map((l) => l.name))].join(' / ');
  const source = item.links.length
    ? `${panNames}（${item.links.length} 个链接${item.links.some((l) => l.code) ? ' · 部分需提取码' : ''}）`
    : '暂无可用链接';
  const facts = [
    ['分类', `<span class="facts__views"><a href="${catHref(item.category)}">${esc(item.category)}</a></span>`],
    ...(year ? [['上映 / 发行', esc(year)]] : []),
    ...(item.added ? [['入库日期', esc(item.added)]] : []),
    // 最近校验：与入库日相同就不重复展示；不同说明该页内容后来复核 / 补充过
    ...(item.updated && item.updated !== item.added ? [['最近校验', esc(item.updated)]] : []),
    ['标签', item.tags.length ? item.tags.map((t) => esc(t)).join(' · ') : '—'],
    ['转存方式', esc(source)],
    // 浏览量：构建期只放占位，前端拉 /stats.json 后填入（拿不到数据时留「–」）
    ['浏览量', `<span id="stat-views" data-res-id="${esc(encodeURIComponent(item.id))}">–</span>`],
  ];
  const factsHtml = `<table class="facts">
  <tbody>
${facts.map(([k, v]) => `    <tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('\n')}
  </tbody>
</table>`;

  // 分享面板：系统分享 + 复制网址 / 资源信息 / 海报三个复制动作。
  // 死链组件与国内零使用率的社交外链已删除，不再占详情页显眼位置。
  const shareUrl = `${baseUrl}${itemHref(item.id)}`;
  const shareText = shareTextOf(item, shareUrl);
  // 复制 / 分享时顺带出去的海报地址：必须是绝对路径——相对路径粘到站外就解析不出图了。
  // 占位图不复制：那张「暂无配图」粘出去只会让人以为是分享坏了。
  const sharePoster = /\/img\/placeholder/.test(img.detail || '') ? '' : `${baseUrl}${img.detail}`;
  const posterAttr = sharePoster ? ` data-poster="${esc(sharePoster)}"` : '';

  const related = relatedOf(item, detailIndex);
  const series = seriesOf(item, detailIndex);

  // 面包屑与同一行右侧的公告 / 热榜链接组由 layout 按 nav.js 规则统一注入，这里不再写
  // 搜索结果容器：顶部搜索框是共享布局，详情页也得有 #results，否则 app.js 拿到 null 直接抛错，搜索静默失效
  const body = `<div id="results" class="results" hidden></div>
<article class="detail${isDead ? ' detail--dead' : ''}">
  ${isDead ? '<div class="dead-banner">⚠ 该资源分享可能已失效（链接被取消）。可在页面底部留言许愿，或浏览右侧同类资源。</div>' : ''}
  <div class="detail__media">
    <img class="poster" src="${esc(img.detail)}" width="240" height="360" alt="${esc(item.title)}海报" decoding="async" fetchpriority="high">
    ${qrBlock}
    ${promoQr(site)}
  </div>
  <div class="detail__main">
    <h1 class="detail__title">${esc(item.title)}</h1>
    <div class="tags">
      <a class="tag tag--cat" href="${catHref(item.category)}">${esc(item.category)}</a>
      ${item.tags
        // 与分类同名的标签不重复展示：左边已经有分类胶囊了，再跟一个同名的就是纯重复
        // （/all/ 页的 row() 也是同样的过滤口径）
        .filter((t) => t && tagKey(t) !== tagKey(item.category))
        .map((t) => {
          // 只有建了聚合页的标签才给链接：链到一个只有 1 条资源的标签页
          // 既没内容，又把蜘蛛往垃圾页引
          const entry = tagIndex && tagIndex.get(tagKey(t));
          return entry
            ? `<a class="tag" href="${tagHref(entry.label)}">${esc(t)}</a>`
            : `<span class="tag">${esc(t)}</span>`;
        })
        .join('')}
      ${item.date ? `<span class="tag tag--plain">${esc(item.date)}</span>` : ''}
    </div>
    ${factsHtml}
    ${descriptionHtml(item.description)}
    ${filesBlockOf(item)}
    <div class="links">
      ${item.links.length ? item.links.map(linkRow).join('\n') : '<p class="muted">暂无可用链接</p>'}
    </div>
    <p class="detail__promo"><a class="detail__promo-link" href="${esc(GUANGYA_PROMO_URL)}" target="_blank" rel="noopener noreferrer sponsored"><span class="detail__promo-badge">免费领</span><span class="detail__promo-text">送你一份光鸭云盘会员，畅享500T空间，极速云添加，下载不限速</span></a></p>
    ${feedbackBar({ site, item, baseUrl })}
    <div class="detail__share">
      <button class="btn btn--mini" type="button" data-share
        data-url="${esc(shareUrl)}"
        data-title="${esc(item.title)}"
        data-text="${esc(shareText)}"${posterAttr}>${iconSvg('share', 'share__icon')}分享</button>
      <div class="share__panel">
        <button class="btn btn--mini" type="button" data-copy="${esc(shareText)}"${posterAttr}>${iconSvg('copy', 'share__icon')}复制资源信息</button>
        <button class="btn btn--mini" type="button" data-copy="${esc(shareUrl)}" title="复制当前资源页面的完整网址">${iconSvg('link', 'share__icon')}复制网址</button>${
          // 复制海报：给微博这类「只认剪贴板图片文件、会剥掉 HTML 里 <img>」的编辑器单独留的口子。
          // 只写图片、不带 data-copy，不与上面的资源包文本混在一起；需要文字时另点「复制资源信息」。
          sharePoster
            ? `\n        <button class="btn btn--mini" type="button" data-copy-poster="${esc(sharePoster)}" title="只复制海报图片（不含文字）：微博等只认图片的地方用；需要文字请另点「复制资源信息」">${iconSvg('image', 'share__icon')}复制海报</button>`
            : ''
        }
        <p class="share__hint">${shareQr ? `<img class="share__qr" src="${esc(shareQr)}" width="96" height="96" alt="本页分享二维码">` : ''}微信：扫一扫，把本页分享给好友</p>
      </div>
    </div>
  </div>
</article>${pagerBlockOf(pager)}${seriesBlockOf(item, series)}${related.length ? relatedBlock(related, images) : ''}`;

  const canonicalPath = itemHref(item.id);
  const schemaType = SCHEMA_TYPE[item.category] || 'CreativeWork';
  // 简介截取一次：meta 用前 160 字，结构化数据用前 200 字
  const descLong = item.description.slice(0, 200) || item.title;
  // year 在上面资源信息块里已算好（没有 date 就是空串，不硬凑年份）
  const titleSuffix = TITLE_SUFFIX[item.category] || `${item.category}网盘资源`;
  // 分享标题 = 页面标题去掉站名后缀：TG 卡片顶部已单独显示 og:site_name
  const pageTitle = `${item.title}${year ? `（${year}）` : ''}${titleSuffix}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': schemaType,
        '@id': `${baseUrl}${canonicalPath}#resource`,
        name: item.title,
        url: `${baseUrl}${canonicalPath}`,
        mainEntityOfPage: `${baseUrl}${canonicalPath}`,
        description: descLong,
        genre: item.tags.filter((t) => tagKey(t) !== tagKey(item.category)),
        keywords: (item.tags || []).join(' '),
        ...(img.detail ? { image: `${baseUrl}${img.detail}` } : {}),
        ...(item.date
          ? { datePublished: item.date, dateModified: item.updated || item.added || item.date }
          : {}),
        inLanguage: 'zh-CN',
      },
    ],
  };

  return layout({
    ...ctx,
    // 资源名 + 年份 + 需求词：既区别于同名作品，也接住「片名 网盘」的长尾搜索
    title: pageTitle,
    description: `${item.title}${year ? `（${year}）` : ''} · ${titleSuffix} · ${descLong.slice(0, 110)}`,
    // 分享描述只留简介正文：片名与需求词已在 og:title，卡片顶部还有站名
    ogTitle: pageTitle,
    ogDescription: descLong.slice(0, 110),
    activeCat: item.category,
    body,
    canonicalPath,
    crumbData: { title: item.title },
    noindex: isDead,
    ogType: 'article',
    ogImage: img.og && img.og.includes('/og/') ? img.og : img.detail,
    ogImageSize: img.og && img.og.includes('/og/') ? { w: 1200, h: 630 } : null,
    jsonLd,
    keywords: [item.title, titleSuffix, item.category, ...item.tags].slice(0, 10).join(','),
    rssHref: catFeedHref(item.category),
    footNavCurrent: canonicalPath,
  });
}

// 中间那张海报「消失」，对应本站最常见的 404 原因——资源被取消分享
const NF_ART = `<svg class="nf__art" viewBox="0 0 240 116" role="presentation" aria-hidden="true">
  <rect x="18" y="24" width="54" height="76" rx="8" fill="var(--fill-placeholder)"/>
  <rect x="93" y="24" width="54" height="76" rx="8" fill="none" stroke="var(--brand)" stroke-width="2" stroke-dasharray="6 6"/>
  <rect x="168" y="24" width="54" height="76" rx="8" fill="var(--fill-placeholder)"/>
  <circle cx="120" cy="62" r="19" fill="none" stroke="var(--brand)" stroke-width="3"/>
  <line x1="107" y1="49" x2="133" y2="75" stroke="var(--brand)" stroke-width="3" stroke-linecap="round"/>
</svg>`;

/** 404 页：除了 404 与操作按钮，再给「大家在找」标签入口和一行最新资源，让人不必退回搜索引擎 */
export function notFoundPage(ctx) {
  const { images, indexAll } = ctx;
  const picks = (indexAll || []).slice(0, 5);
  const grid = picks.length
    ? `<h2>最新入库</h2>
<ul class="grid">${picks.map((it) => cardHtml(it, images, !!it.isNew, true)).join('')}</ul>`
    : '';

  // 同一分类最多占 2 个位，否则热词清一色来自收录最多的那个分类（电影），覆盖不到小分类
  const tagStat = new Map();
  for (const it of indexAll || []) {
    for (const t of it.tags || []) {
      const s = tagStat.get(t);
      if (s) s.n++;
      else tagStat.set(t, { n: 1, cat: it.category });
    }
  }
  const perCat = new Map();
  const tagsRow = [...tagStat]
    .sort((a, b) => b[1].n - a[1].n)
    .filter(([, s]) => {
      const used = perCat.get(s.cat) || 0;
      if (used >= 2) return false;
      perCat.set(s.cat, used + 1);
      return true;
    })
    .slice(0, 8)
    .map(([t]) => `<a class="cat" href="/?q=${encodeURIComponent(t)}">${esc(t)}</a>`)
    .join('');

  return layout({
    ...ctx,
    title: '页面不存在',
    activeCat: '',
    canonicalPath: '/404.html',
    body: `<div class="card-page">
  <div class="nf">
    ${NF_ART}
    <h1 class="nf__code">404</h1>
    <p class="nf__title">这个资源没能打开</p>
    <p class="nf__desc">没有找到你想要的资源，看看下面的最新入库，或者用顶部搜索框按片名、拼音首字母搜。</p>
    <p class="nf__acts">
      <a class="btn btn--primary" href="/">返回首页</a>
      <a class="btn" href="/rss/">订阅更新</a>
    </p>
    ${tagsRow ? `<p class="nf__tags"><span class="nf__tagslabel">大家在找</span>${tagsRow}</p>` : ''}
  </div>
  ${grid}
</div>`,
    noindex: true,
  });
}

/* ── 全量索引页 /all/ ─────────── */

/** /all/ 每页多少条：单页扛近千条链接权重摊薄，拆成分页后每页 50 条 */
export const ALL_PAGE_SIZE = 50;

/** /all/ 每行标题后直接给出的网盘入口：只列夸克 / 百度 / 光鸭三类，用同行分隔符隔开。
    没有对应链接的条目不显示该项；提取码放进 title，其它网盘与复制入口仍走详情页。
    .pan-link 用另一种颜色，避免和紫色资源详情链接混在一起分不清主次 */
const ALL_PAN_LINKS = [
  { kind: 'quark', label: '夸克网盘' },
  { kind: 'baidu', label: '百度网盘' },
  { kind: 'guangya', label: '光鸭云盘' },
];

function allPanLinks(item) {
  return ALL_PAN_LINKS.map(({ kind, label }) => {
    const link = (item.links || []).find((l) => l.kind === kind && l.url);
    if (!link) return '';
    const code = link.code ? ` title="提取码 ${esc(link.code)}"` : '';
    return `<span class="muted"> · </span><a class="pan-link" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"${code}>${label}</a>`;
  }).join('');
}

/** 存在理由：列表页卡片是 JS 补齐的，不执行 JS 的蜘蛛到列表页就没有下一条路（见 docs/README.md）。
    分页版：/all/ 是第 1 页，/all/page/2..N/ 依次往后，每页按分类分区排列 */
export function allPage(ctx) {
  const { site, items, categories, total, baseUrl, tags, page = 1 } = ctx;
  const pages = Math.max(1, Math.ceil(items.length / ALL_PAGE_SIZE));
  const p = Math.min(Math.max(1, Number(page) || 1), pages);
  const slice = items.slice((p - 1) * ALL_PAGE_SIZE, p * ALL_PAGE_SIZE);
  const pageHref = (n) => (n <= 1 ? '/all/' : `/all/page/${n}/`);

  // 分类顺序沿用导航栏；site.yaml 里没列出的分类排在后面，保证这一页真的是「全量」
  const order = [...(categories || [])];
  const byCat = new Map(order.map((c) => [c, []]));
  for (const it of slice) {
    if (!byCat.has(it.category)) {
      order.push(it.category);
      byCat.set(it.category, []);
    }
    byCat.get(it.category).push(it);
  }
  const groups = order.map((c) => ({ cat: c, list: byCat.get(c) })).filter((g) => g.list.length);

  const row = (it) => {
    const tags = (it.tags || []).filter((t) => t && t !== it.category);
    return `<li><a href="${itemHref(it.id)}">${esc(it.title)}</a>${allPanLinks(it)}${
      it.date ? `<span class="muted"> · ${esc(it.date)}</span>` : ''
    }${tags.length ? `<span class="muted"> · ${tags.map(esc).join(' · ')}</span>` : ''}</li>`;
  };

  const title = p > 1 ? `全部资源索引（第 ${p} 页）` : '全部资源索引';
  // 复用详情页翻页的 .pager 样式：上一个在左、下一个在右
  const pager =
    pages > 1
      ? `<nav class="pager" aria-label="索引分页">
${p > 1 ? `<a class="pager__item pager__item--prev" href="${pageHref(p - 1)}" rel="prev"><span class="pager__dir">← 上一页</span><span class="pager__title">第 ${p - 1} / ${pages} 页</span></a>` : ''}
${p < pages ? `<a class="pager__item pager__item--next" href="${pageHref(p + 1)}" rel="next"><span class="pager__title">第 ${p + 1} / ${pages} 页</span><span class="pager__dir">下一页 →</span></a>` : ''}
</nav>`
      : '';

  const body = `<h1 class="page__title page__title--doc">${esc(title)}<span class="page__n">${total} 个资源</span></h1>
<div class="card-page">
  <p>这一页列出本站全部 <strong>${total}</strong> 个资源，按分类分页排列，点标题进入详情页，也可直接用标题后的夸克 / 百度 / 光鸭云盘入口转存。</p>
${groups
  .map(
    (g) => `<h2>${esc(g.cat)}<span class="muted"> · ${g.list.length} 个</span></h2>
<ul>
${g.list.map(row).join('\n')}
</ul>`
  )
  .join('\n')}
${pager}
${p === 1 ? tagCloudHtml(tags) : ''}
</div>`;

  const canonicalPath = pageHref(p);
  return layout({
    ...ctx,
    title,
    description:
      p > 1
        ? `${site.title}全部资源索引第 ${p} 页，网盘资源按分类排列`
        : `${site.title}全部资源的完整索引，按${(categories || []).join('、')}分类分页排列，直达所有资源详情页`,
    activeCat: '',
    body,
    canonicalPath,
    footNavCurrent: '/all/',
    keywords: `全部资源,资源索引,${(categories || []).join(',')},网盘资源,光鸭云盘`,
    // 与列表页共用 CollectionPage：结构化数据里只列本页条目，其余链接靠正文的 <a> 给蜘蛛
    jsonLd: {
      '@context': 'https://schema.org',
      ...collectionPageJsonLd({
        baseUrl,
        path: canonicalPath,
        name: `${title} - ${site.title}`,
        items: slice,
      }),
    },
  });
}

/* ── 标签聚合页 /tag/xxx/ ─────── */

/** 相关标签：与当前标签「同时挂在同一批资源上」的标签，按重合条数排序。
    只留已经建了聚合页的（没建页的链过去就是 404），比每页都一样的全站热门标签更有信息量 */
function relatedTagsOf(tag, tags, max = 12) {
  const pageable = new Map();
  for (const t of tags || []) {
    pageable.set(t.key, t);
    for (const alias of t.aliases || []) pageable.set(alias, t);
  }
  const shared = new Map();
  for (const it of tag.items) {
    for (const raw of it.tags || []) {
      const key = tagKey(raw);
      if (!key || key === tag.key || !pageable.has(key)) continue;
      shared.set(key, (shared.get(key) || 0) + 1);
    }
  }
  return [...shared.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([key, n]) => ({ tag: pageable.get(key), shared: n }));
}

/** 相关标签区块：每个标签页列的是「常和它一起出现」的标签，不再是全站同一份热门榜 */
function relatedTagsHtml(tag, tags) {
  const related = relatedTagsOf(tag, tags);
  const more = `<p class="tagcloud__more"><a href="/tags/">查看全部 ${(tags || []).length} 个标签 →</a></p>`;
  if (!related.length) return more;
  return `<h2>相关标签</h2>
<p class="muted">这些标签常和「${esc(tag.label)}」出现在同一批资源上，括号里是重合的资源数：</p>
<ul class="tagcloud">${related
    .map(
      ({ tag: t, shared }) =>
        `<li><a class="tag" href="${tagHref(t.label)}">${esc(t.label)}<span class="tag__n">${shared}</span></a></li>`
    )
    .join('')}</ul>
${more}`;
}

/** 详情页只有「片名 + 分类」两条路，而用户搜的是「题材/属性 + 网盘」的组合词（见 docs/README.md） */
/** 热门资源排行榜：构建期把 top N 直接渲染成静态 <li>（蜘蛛不执行 JS 也能看到真实榜单），
 *  浏览器端 app.js 拉 /stats.json 后按当前维度原位重渲，支持 pv/uv 切换。
 *  索引内联为 id -> {title, href, category}，避免再请求 search-index.json。 */
export function hotPage(ctx) {
  const { site, items, baseUrl, hotStats } = ctx;
  const hotIndex = {};
  for (const it of items) {
    hotIndex[it.id] = {
      title: it.title,
      href: itemHref(it.id),
      category: it.category,
    };
  }
  // stats.json 由服务器 sitestats 每 10 分钟生成，不归构建管；构建时读的是上一版产物的快照
  const HOT_N = 30;
  const ranked = Object.entries(hotStats || {})
    // 只展示当前站内还存在的资源：stats.json 的 res 含历史上访问过但已删除的 id
    .filter(([id, s]) => hotIndex[id] && (s.pv > 0 || s.uv > 0))
    .map(([id, s]) => ({ ...hotIndex[id], pv: s.pv || 0, uv: s.uv || 0 }))
    .sort((a, b) => b.pv - a.pv)
    .slice(0, HOT_N);
  // 没拿到统计快照（新站 / 本地首建）：退化为最新入库 30 条，蜘蛛看到的仍是真实链接列表
  const rows = ranked.length
    ? ranked
    : items.slice(0, HOT_N).map((it) => ({ ...hotIndex[it.id], pv: 0, uv: 0 }));
  // 行结构与 app.js 的 render() 保持同一套 class，JS 重渲后样式无缝衔接
  const row = (x, i) => {
    const rank = i + 1;
    const rc = rank <= 3 ? ` hot__rank--top${rank}` : '';
    return `<li class="hot__item"><span class="hot__rank${rc}">${rank}</span><span class="hot__main"><a class="hot__title" href="${esc(x.href)}">${esc(x.title)}</a>${x.category ? `<span class="hot__cat">${esc(x.category)}</span>` : ''}</span><span class="hot__pv">${x.pv > 0 ? `${x.pv} 次浏览` : '–'}</span><span class="hot__uv">${x.uv > 0 ? `${x.uv} 人` : '–'}</span></li>`;
  };
  // 把 < 转义为 \u003c，防止资源标题里出现 </script> 破坏内联 JSON
  const indexJson = JSON.stringify(hotIndex).replace(/</g, '\\u003c');
  const body = `<h1 class="page__title page__title--doc">热门资源榜<span class="page__n">按真实访问统计排序</span></h1>
<div class="hot">
  <div class="hot__bar">
    <span class="hot__label">排序：</span>
    <button type="button" class="btn btn--mini is-on" data-hot-sort="pv">按浏览量</button>
    <button type="button" class="btn btn--mini" data-hot-sort="uv">按人数</button>
  </div>
  <ul id="hot-list" class="hot__list">
${rows.map(row).join('\n')}
  </ul>
  <p class="hot__note">数据来自本站 nginx 访问日志的真实统计，每 10 分钟更新一次。浏览量 = 页面被打开次数；人数 = 去重后的独立访客数。打开页面后自动刷新为最新榜单。</p>
  <script type="application/json" id="hot-index">${indexJson}</script>
</div>`;
  return layout({
    ...ctx,
    title: '热门资源',
    description: `${site.title}里被打开次数最多的网盘资源排行榜，可按浏览量或独立访客数排序。`,
    activeCat: '',
    body,
    canonicalPath: '/hot/',
    footNavCurrent: '/hot/',
    keywords: '热门资源,排行榜,网盘资源',
    wide: true,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: rows.map((x, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${baseUrl}${x.href}`,
        name: x.title,
      })),
    },
  });
}

/* ── 追热播虚拟栏目 /following/ ─────────────────────────── */
/** 站长人工指定的剧集清单，只在构建期展开成卡片；不进 sitemap / RSS，也不改任何资源 URL。
 *  清单里 ID 已失效、资源被删或标记 dead 时直接跳过，不留死链入口。 */
export function followingPage(ctx) {
  const { site, items, images, baseUrl, following } = ctx;
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const chosen = ((following && following.active) || [])
    .map((entry) => byId.get(String(entry?.id || '')))
    .filter((it) => it && !it.dead);
  const body = `<h1 class="page__title page__title--doc">追热播<span class="page__n">${chosen.length} 部</span></h1>
<div class="card-page">
${chosen.length
  ? `<p class="muted">站长人工挑选的正在追的剧，按编排顺序展示；播完会移出，这里不留死链。</p>
<ul class="grid">
${chosen.map((it) => cardHtml(it, images || new Map())).join('\n')}
</ul>`
  : '<p class="muted">暂无追热播剧集。清单建立后，这里会按站长指定的顺序展示。</p>'}
</div>`;
  return layout({
    ...ctx,
    title: '追热播',
    description: `${site.title}正在追的热播剧集，由站长人工挑选并按顺序展示。`,
    activeCat: '',
    body,
    canonicalPath: '/following/',
    footNavCurrent: '/following/',
    keywords: '追热播,热播剧,追剧,网盘资源',
    jsonLd: chosen.length
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          itemListElement: chosen.map((it, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${baseUrl}${itemHref(it.id)}`,
            name: it.title,
          })),
        }
      : null,
  });
}

/** /all/ 页底部的标签出口：那一页没有「当前标签」，用全站资源数最多的前 20 个当导航 */
const TAG_CLOUD_MAX = 20;
function tagCloudHtml(tags) {
  const all = tags || [];
  const top = all.slice(0, TAG_CLOUD_MAX);
  if (!top.length) return '';
  const more =
    all.length > TAG_CLOUD_MAX
      ? `<p class="tagcloud__more"><a href="/tags/">查看全部 ${all.length} 个标签 →</a></p>`
      : '';
  return `<h2>热门标签</h2>
<ul class="tagcloud">${top
    .map(
      (t) =>
        `<li><a class="tag" href="${tagHref(t.label)}">${esc(t.label)}<span class="tag__n">${t.count}</span></a></li>`
    )
    .join('')}</ul>
${more}`;
}

export function tagPage(ctx) {
  const { site, tag, images, baseUrl, tags } = ctx;
  const { label, count, items } = tag;
  const canonicalPath = tagHref(label);
  // 定制文案（config/tags.yaml 的 tagMeta）：给与分类页重合的标签换一个视角
  const meta = (ctx.tagMeta || new Map()).get(label);
  const fill = (s) => String(s || '').replace(/\{count\}/g, count);
  const pageName = fill(meta?.title) || `${label}相关资源`;

  // 分类分布：一个标签天然横跨几个分类（「动作」下既有电影也有动漫），
  // 三百多张卡片平铺没法用，按分类分块、每块给一个分类页入口，页面才有结构
  const byCat = new Map();
  for (const it of items) {
    if (!byCat.has(it.category)) byCat.set(it.category, []);
    byCat.get(it.category).push(it);
  }
  const groups = [...byCat].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh'));
  const topCats = groups.slice(0, 3).map(([c]) => c);
  // 导语用这一页的真实分布拼出来（条数 / 分类数 / 每类几条），不是换个词的模板句
  const spread =
    groups.length > 1
      ? `分布在 ${groups.length} 个分类里：${groups.map(([c, list]) => `${c} ${list.length} 个`).join('、')}`
      : `全部属于「${groups[0][0]}」分类`;
  const lead = `带「${label}」标签的资源共 ${count} 个，${spread}。标签是跨分类聚合的——同一题材的电影、剧集、动漫会一起出现在这一页，比在单个分类里一页页翻更快。`;

  const grid = (list) => `<ul class="grid">
${list.map((it, i) => cardHtml(it, images, false, i < 5)).join('\n')}
</ul>`;
  const body = `<h1 class="page__title">${esc(fill(meta?.h1) || `「${label}」资源`)}<span class="page__n">${count} 个</span></h1>
<p class="tag-lead">${esc(lead)}</p>
${
  groups.length > 1
    ? groups
        .map(
          ([cat, list]) => `<h2 class="tag-group"><a href="${catHref(cat)}">${esc(cat)}</a><span class="muted"> · ${list.length} 个</span></h2>
${grid(list)}`
        )
        .join('\n')
    : grid(items)
}
${relatedTagsHtml(tag, tags)}`;

  return layout({
    ...ctx,
    title: pageName,
    description:
      fill(meta?.desc) ||
      `带「${label}」标签的网盘资源${topCats.length ? `，以${topCats.join('、')}为主` : ''}，打开即用，扫码即存`,
    activeCat: '',
    body,
    canonicalPath,
    ogType: 'website',
    ogImage: (images.get(items[0]?.id) || {}).og || (images.get(items[0]?.id) || {}).card || '',
    ogImageSize: (images.get(items[0]?.id) || {}).og?.includes('/og/') ? { w: 1200, h: 630 } : null,
    keywords: [label, `${label}资源`, ...topCats].join(','),
    // 卡片是全量渲染的，不依赖 JS，不需要 noscript 兜底
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        collectionPageJsonLd({
          baseUrl,
          path: canonicalPath,
          name: `${pageName} - ${site.title}`,
          items,
        }),
      ],
    },
  });
}

/* ── 独立页面：关于本站 / RSS 订阅 ─────────── */

/** RSS 2.0 的日期必须是 RFC 822（如 Sat, 08 Oct 2026 07:00:00 GMT） */
function rfc822(value) {
  const d = value instanceof Date ? value : new Date(String(value || '').trim().replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : d.toUTCString();
}

/** RSS 里最多放多少条（够订阅器拉取，也不至于让文件过大） */
const RSS_MAX = 50;

/** description 里放海报 + 简介 + 网盘链接，订阅器里直接能看到转存入口 */
export function feedXml({ site, items, baseUrl, categories, feedPath = '/feed.xml', title, description }) {
  const self = `${baseUrl}${feedPath}`;
  const homeLink = `${baseUrl}/`;
  const itemsXml = items
    .slice(0, RSS_MAX)
    .map((it) => {
      const url = `${baseUrl}${itemHref(it.id)}`;
      const poster = it.poster ? `${baseUrl}${it.poster}` : '';
      const links = (it.links || [])
        .map(
          (l) =>
            `<p>${esc(l.name)}${l.code ? `（提取码 ${esc(l.code)}）` : ''}：<a href="${esc(l.url)}">${esc(l.url)}</a></p>`
        )
        .join('');
      const desc = [
        poster ? `<p><img src="${esc(poster)}" width="240" alt="${esc(it.title)}"></p>` : '',
        it.description ? `<p>${esc(it.description)}</p>` : '',
        links,
        // 不少阅读器只显示 description 正文、不显示 <link>，正文里没有入口就点不回站内
        `<p><a href="${esc(url)}">阅读原文</a></p>`,
      ]
        .filter(Boolean)
        .join('');
      return `  <item>
    <title>${esc(it.title)}</title>
    <link>${esc(url)}</link>
    <guid isPermaLink="true">${esc(url)}</guid>
    <pubDate>${rfc822(it.added || it.date)}</pubDate>
    <category>${esc(it.category)}</category>
    <description><![CDATA[${desc}]]></description>
  </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>${esc(title || site.title)}</title>
  <link>${esc(homeLink)}</link>
  <description>${esc(description || site.description)}</description>
  <language>zh-CN</language>
  <lastBuildDate>${rfc822(lastmodOfList(items))}</lastBuildDate>
  <atom:link href="${esc(self)}" rel="self" type="application/rss+xml"/>
${(categories || [])
  .map((c) => `  <category>${esc(c)}</category>`)
  .join('\n')}
${itemsXml}
</channel>
</rss>
`;
}

/** RSS 订阅地址一行：地址 + 复制按钮 + 直接打开 */
function feedRow(baseUrl, href, label, note = '') {
  const url = `${baseUrl}${href}`;
  return `<div class="feed-url">
  <span class="feed-url__label">${esc(label)}${note ? `<span class="muted"> · ${esc(note)}</span>` : ''}</span>
  <code class="feed-url__code">${esc(url)}</code>
  <a class="btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">打开</a>
  <button class="btn btn--primary" type="button" data-copy="${esc(url)}">复制地址</button>
</div>`;
}

/** 标签云只互链前 20 个，后排标签站内任何导航都到不了；这一页给全部标签一个入口（见 docs/README.md） */
export function tagsPage(ctx) {
  const { site, tags = [], baseUrl, total } = ctx;
  /** 标签下的分类分布（取前 3）：让「剧情」「Linux」这类标签一眼看出涵盖什么 */
  const catsOf = (t) => {
    const m = new Map();
    for (const it of t.items) m.set(it.category, (m.get(it.category) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 3);
  };

  const cards = tags
    .map((t) => {
      const cats = catsOf(t)
        .map(([c, n]) => `${esc(c)} ${n}`)
        .join(' · ');
      return `<li><a class="tagcard" href="${tagHref(t.label)}">
    <span class="tagcard__name">${esc(t.label)}</span>
    <span class="tagcard__n">${t.count} 个资源</span>
${cats ? `    <span class="tagcard__cats">${cats}</span>\n` : ''}  </a></li>`;
    })
    .join('\n');

  const body = `<h1 class="page__title page__title--doc">标签索引<span class="page__n">${tags.length} 个标签</span></h1>
<div class="card-page">
  <p>本站按题材、平台、工具类型给资源打标签，共 <strong>${tags.length}</strong> 个标签，覆盖 ${total} 个资源。
  标签比分类更细：想找「科幻」电影或者「Mac」软件，直接点下面的标签，比在分类里翻快得多。</p>
  <ul class="taglist">
${cards}
  </ul>
</div>`;

  return layout({
    ...ctx,
    title: '标签索引',
    description: `${site.title}标签索引（${tags
      .slice(0, 6)
      .map((t) => t.label)
      .join('、')}等），按题材与平台浏览网盘资源`,
    activeCat: '',
    body,
    canonicalPath: '/tags/',
    footNavCurrent: '/tags/',
    keywords: `标签索引,${tags.map((t) => t.label).join(',')}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          '@id': `${baseUrl}/tags/#page`,
          url: `${baseUrl}/tags/`,
          name: `标签索引 - ${site.title}`,
          isPartOf: { '@id': `${baseUrl}/#website` },
          // 这一页的主体是标签的集合，不是资源列表，所以 ItemList 里列的是标签本身
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: tags.length,
            itemListElement: tags.map((t, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              name: t.label,
              url: `${baseUrl}${tagHref(t.label)}`,
            })),
          },
        },
      ],
    },
  });
}

/** 夸克网盘群配置（site.yaml 的 quarkGroup）：enabled: false 一键关闭，缺群链接就整块不输出。
    与 QQ 群并存，页面顺序由调用方控制在 QQ 群之前。 */
function quarkGroupOf(site) {
  const g = site && typeof site === 'object' ? site.quarkGroup : null;
  if (!g || typeof g !== 'object' || g.enabled === false) return null;
  const url = String(g.url || '').trim();
  if (!url) return null;
  return {
    name: String(g.name || '夸克网盘群').trim(),
    groupId: String(g.groupId || '').trim(),
    url,
    code: String(g.code || '').trim(),
    qr: String(g.qr || '/quark-group.png').trim(),
    detail: g.detail !== false,
  };
}

/** 加入夸克网盘群区块：关于本站与联系我们两页共用，二维码 + 群链接 + 群口令。
    复用 .qq-layout / .qq-qr 与 app.js 的 data-copy 全局委托，不新增 CSS 与 JS。 */
function quarkGroupBlock(site) {
  const g = quarkGroupOf(site);
  if (!g) return '';
  const name = esc(g.name);
  const codeLine = g.code
    ? `<p>群口令：<code class="linkrow__url">${esc(g.code)}</code> <button class="btn btn--mini" type="button" data-copy="${esc(
        g.code
      )}">复制夸克群口令</button><br><span class="muted">复制整段口令后打开夸克 App，会自动提示加入群聊。</span></p>`
    : '';
  return `<h2 id="quark-group">加入「${name}」夸克网盘群</h2>
  <p>本站的夸克网盘群，资源更新、补链通知与问题反馈都在这里。${g.groupId ? `群 ID：<strong>${esc(g.groupId)}</strong>。` : ''}</p>
  <div class="qq-layout">
    <div class="qq-layout__main">
      <div class="qq-qr">
        <a href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">
        <img src="${esc(g.qr)}" alt="「${name}」夸克网盘群二维码" width="260" height="260" loading="lazy">
        </a>
        <p class="muted">保存二维码，用夸克 App 扫码加入</p>
      </div>
    </div>
    <div class="qq-layout__aside">
      <p>也可直接 <a href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">点击群链接加入</a>：<br><code class="linkrow__url">${esc(g.url)}</code></p>
      ${codeLine}
    </div>
  </div>`;
}

/** 加入 QQ 群区块：关于本站与联系我们两页共用，改群名 / 群链接 / 邮箱只需动这一处。
 *  aside 可选：右侧补充说明（当前无调用方传入），不传则保持单栏。
 *  footer 控制两栏下方的两行联系方式，默认开启。 */
function qqGroupBlock({ qqName, qqLink, contactEmail, aside = '', footer = true }) {
  return `<h2 id="qq-group">加入${qqName ? `「${esc(qqName)}」` : ''}QQ群</h2>
  <p>有问题、想交流资源，或者发现链接失效？欢迎扫码加入${qqName ? `QQ群<strong>${esc(qqName)}</strong>` : '本站QQ群'}交流反馈。</p>
  <div class="qq-layout">
    <div class="qq-layout__main">
      <div class="qq-qr">
        ${qqLink ? `<a href="${esc(qqLink)}" target="_blank" rel="noopener noreferrer">` : ''}
        <img src="/qq-group.png" alt="${qqName ? `${esc(qqName)} ` : ''}QQ群二维码" width="260" height="260" loading="lazy">
        ${qqLink ? '</a>' : ''}
        <p class="muted">扫码加入${qqName ? `QQ群「${esc(qqName)}」` : 'QQ群'}</p>
      </div>
    </div>
    ${aside ? `<div class="qq-layout__aside">${aside}</div>` : ''}
  </div>
  ${footer && qqLink ? `<p>也可直接 <a href="${esc(qqLink)}" target="_blank" rel="noopener noreferrer">点击加入 QQ 群</a>。</p>` : ''}
  ${footer && contactEmail ? `<p>不方便加群也可以发邮件到 <a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a>，我们同样会处理。</p>` : ''}`;
}

/** QQ 群内查询方法：关于本站与联系我们共用，改指令文案只需动这一处。 */
function qqGroupAside() {
  return `<p><strong>群内查询方法</strong></p>
    <p>群里直接发指令即可，不用 @ 机器人：</p>
    <ul>
      <li><code>/s 关键词</code> 搜资源，回网盘链接</li>
      <li><code>/m</code> 下一批结果</li>
      <li><code>/h</code> 查看完整指令表</li>
      <li><code>/f 内容</code> 反馈失效资源</li>
    </ul>`;
}

export function aboutPage(ctx) {
  const { site, categories, counts, total, items, baseUrl } = ctx;
  const updated = lastmodOfList(items);
  const newest = items.slice(0, 5);
  /** QQ 群名（site.yaml 的 qqGroup），留空则回退为通用「QQ群」 */
  const qqName = String(site.qqGroup || '').trim();
  /** QQ 群链接（site.yaml 的 contact.qq / contact.qq群） */
  const qqLink = qqLinkOf(site.contact);
  /** 备用邮箱（site.yaml 的 contact.邮箱），加不了群时的兜底通道 */
  const contactEmail = emailOf(site.contact);
  /** 维护者署名（site.yaml 的 maintainer），留空则不输出这一行 */
  const maintainer = String(site.maintainer || '').trim();
  const catRows = (categories || [])
    .map(
      (c) =>
        `<tr><th scope="row">${esc(c)}</th><td>${counts.get(c) || 0} 个</td><td><a href="${catHref(c)}">查看</a> · <a href="${catFeedHref(c)}">RSS</a></td></tr>`
    )
    .join('\n');

  const body = `<h1 class="page__title page__title--doc">关于本站</h1>
<div class="card-page">
  ${quarkGroupBlock(site)}
  ${qqGroupBlock({ qqName, qqLink, contactEmail, aside: qqGroupAside() })}

  <h2>站点概况</h2>
  <p><strong>${esc(site.title)}</strong> 是一个纯静态的网盘资源索引站：把散落在各处的夸克 / 百度 / 光鸭 / 阿里云盘资源整理成条目，
  统一给出海报、简介、标签和转存链接，打开网页即可直接使用，无需注册登录。</p>
  <ul>
    <li>已收录资源：<strong>${total}</strong> 个</li>
    <li>资源分类：<strong>${(categories || []).length}</strong> 类（${(categories || []).join('、')}）</li>
    <li>最近更新：${updated ? `<strong>${esc(updated)}</strong>` : '暂无记录'}</li>
    <li>整站纯静态：页面预先生成，加载快、无广告、不追踪个人信息</li>
  </ul>

  <h2>怎么用</h2>
  <ol>
    <li>首页或分类页浏览海报，也可以直接用顶部搜索框按片名、标签搜索（支持拼音首字母）。</li>
    <li>点进资源页，用手机<strong>扫码</strong>或点「复制链接」粘贴到浏览器，即可转存到自己的网盘。</li>
    <li>部分资源有提取码，页面上标明并附带一键复制按钮。</li>
  </ol>

  <h2>分类一览</h2>
  <table>
    <thead><tr><th scope="col">分类</th><th scope="col">数量</th><th scope="col">入口</th></tr></thead>
    <tbody>
${catRows}
    </tbody>
  </table>

  <h2>内容来源与版权</h2>
  <p>${esc(site.disclaimer)}。发现链接失效、资源信息有误或需要下架，请到 <a href="/contact/">联系我们</a> 反馈，我们核实后第一时间处理。</p>

  <h2>订阅与推荐</h2>
  <p>新资源入库后可以 RSS 订阅，不必每天来刷页面：<a href="/rss/">查看 RSS 订阅方式与地址</a>。
  觉得有用也可以把首页加入浏览器书签，便于随时回来找资源。</p>

  <h2>最新入库</h2>
  <ul>
${newest
  .map(
    (it) =>
      `<li><a href="${itemHref(it.id)}">${esc(it.title)}</a><span class="muted"> · ${esc(it.category)}${it.added ? ` · ${esc(it.added)}` : ''}</span></li>`
  )
  .join('\n')}
  </ul>

  <p class="muted">${esc(site.title)} · <a href="${esc(baseUrl)}/">${esc(baseUrl)}</a></p>
  ${maintainer ? `<p class="muted">${esc(maintainer)}</p>` : ''}
</div>`;

  return layout({
    ...ctx,
    title: '关于本站',
    description: `关于${site.title}：站点概况、分类浏览与转存方法、夸克网盘群与 QQ 群入群方式及最新入库`,
    activeCat: '',
    body,
    canonicalPath: '/about/',
    footNavCurrent: '/about/',
    keywords: `关于${site.title},${site.title},网盘资源索引`,
  });
}

export function privacyPage(ctx) {
  const { site, baseUrl } = ctx;
  /** 备用邮箱（site.yaml 的 contact.邮箱），用于「联系我们」兜底 */
  const contactEmail = emailOf(site.contact);
  const body = `<h1 class="page__title page__title--doc">隐私政策</h1>
<div class="card-page">
  <p class="muted">最后更新：2026 年 11 月 5 日</p>

  <p><strong>${esc(site.title)}</strong>（以下简称「本站」，域名 ${esc(baseUrl)}）深知个人隐私的重要性。本政策说明本站如何收集、使用、保护与披露信息，以及你对自己数据的权利。访问本站即表示你同意本政策的约定。</p>

  <h2>一、我们收集的信息</h2>
  <p>本站是一个纯静态的资源索引站，<strong>不要求注册、登录，也不主动收集姓名、电话、邮箱等个人身份信息</strong>。在正常运行过程中，服务器或CDN可能自动记录访问日志，包含访问时间、请求的页面、浏览器类型、操作系统以及IP地址等，仅用于保障服务稳定、排查故障与统计访问量，不作身份识别用途。</p>

  <h2>二、Cookie 与同类技术</h2>
  <p>本站会出于功能与广告投放的需要使用 Cookie 及类似的本地存储技术。Cookie 是存放在你设备上的小型文本文件，可帮助站点记住你的偏好设置。你随时可以通过浏览器的设置查看、删除或屏蔽 Cookie（详见下文「如何管理 Cookie」）。</p>

  <h2>三、Google AdSense 广告</h2>
  <p>为了维持站点运营，本站接入了 <strong>Google AdSense</strong> 展示广告。作为第三方广告服务商，Google 及其合作伙伴会利用 Cookie（包括 <strong>DoubleClick DART Cookie</strong>）根据你的浏览历史、兴趣或在本站及互联网上的访问行为，向你投放个性化广告。</p>
  <ul>
    <li>Google 使用 DART Cookie 的方式与退出方法，详见 Google 的广告隐私政策：<a href="https://policies.google.com/technologies/ads" target="_blank" rel="noopener noreferrer">https://policies.google.com/technologies/ads</a>。</li>
    <li>你可以访问 <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer">Google 广告设置</a> 关闭基于兴趣的个性化广告。</li>
    <li>除 Google 外，其他第三方广告网络也可能使用 Cookie 来投放与衡量广告，其使用方式受其各自隐私政策约束。</li>
  </ul>

  <h2>四、如何管理 Cookie</h2>
  <p>你可以通过以下方式管理广告与 Cookie：</p>
  <ul>
    <li>在浏览器中禁用或删除 Cookie（各浏览器的操作路径不同，通常位于「设置 → 隐私与安全」）。</li>
    <li>通过 <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer">aboutads.info/choices</a> 或 <a href="https://www.youronlinechoices.com/" target="_blank" rel="noopener noreferrer">youronlinechoices.com</a> 选择退出第三方广告 Cookie。</li>
    <li>请注意：禁用 Cookie 可能导致部分广告不再精准，但不影响你浏览本站内容。</li>
  </ul>

  <h2>五、信息的使用与保护</h2>
  <p>我们仅在为本站提供服务（包括访问统计与广告展示）所必需的范围内使用上述信息，并采取合理的物理、技术与管理制度措施保护信息安全，防止未经授权的访问、泄露或篡改。本站不出售、出租或交易你的个人信息。</p>

  <h2>六、第三方链接</h2>
  <p>本站仅对网盘资源进行索引与整理，所有文件均存储在夸克、百度、阿里等第三方网盘上。点击转存或下载链接后将离开本站并进入相应第三方平台，其隐私实践由对应平台负责，本站无法控制也不承担相关责任。建议你在使用前阅读第三方的隐私政策。</p>

  <h2>七、儿童隐私</h2>
  <p>本站内容面向一般公众，不针对 13 岁以下儿童。我们不会有意收集儿童的个人信息；若发现误收集，请通过下方方式联系，我们将尽快删除。</p>

  <h2>八、本政策的变更</h2>
  <p>我们可能不时更新本隐私政策。任何变更都会在本页面发布并更新「最后更新」日期。建议你定期查看。若变更涉及重大调整，我们会以更显著的方式提示。</p>

  <h2>九、联系我们</h2>
  <p>如对本隐私政策或本站的数据处理有任何疑问，欢迎通过以下方式联系：
  ${contactEmail ? `<a href="mailto:${esc(contactEmail)}">${esc(contactEmail)}</a>` : `请通过本站<a href="/contact/">联系我们</a>页的 QQ 群或邮箱渠道`}。</p>

  <p class="muted">${esc(site.title)} · <a href="${esc(baseUrl)}/">${esc(baseUrl)}</a></p>
</div>`;

  return layout({
    ...ctx,
    title: '隐私政策',
    description: `${site.title}隐私政策：说明本站如何收集、使用与保护你的信息，以及 Google AdSense 广告与 Cookie 的使用方式及退出途径`,
    activeCat: '',
    body,
    canonicalPath: '/privacy/',
    footNavCurrent: '/privacy/',
    keywords: '隐私政策,隐私权,Google AdSense,Cookie,个性化广告',
  });
}

export function contactPage(ctx) {
  const { site } = ctx;
  /** QQ 群名（site.yaml 的 qqGroup），留空则回退为通用「QQ群」 */
  const qqName = String(site.qqGroup || '').trim();
  /** QQ 群链接（site.yaml 的 contact.qq / contact.qq群） */
  const qqLink = qqLinkOf(site.contact);
  /** 备用邮箱（site.yaml 的 contact.邮箱），加不了群时的兜底通道 */
  const contactEmail = emailOf(site.contact);
  /** 维护者署名（site.yaml 的 maintainer），留空则不输出这一行 */
  const maintainer = String(site.maintainer || '').trim();
  const body = `<h1 class="page__title page__title--doc">联系我们</h1>
<div class="card-page">
  <h2>哪些事可以找我们</h2>
  <ul>
    <li>链接失效、转存失败或提取码不对 —— 核实后补源或更正。</li>
    <li>资源信息有误（片名、简介、分类配错）—— 核实后更正。</li>
    <li>你是版权方要求下架，或发现内容不当 —— 核实后第一时间下架。</li>
  </ul>
  <p>资源条目由人工整理与索引，版权归原作者或相应权利人所有。本站只提供索引，不托管文件；
  站点说明见 <a href="/about/">关于本站</a>，数据处理见 <a href="/privacy/">隐私政策</a>。</p>

  ${quarkGroupBlock(site)}
  ${qqGroupBlock({
    qqName,
    qqLink,
    contactEmail,
    aside: qqGroupAside(),
  })}

  ${maintainer ? `<p class="muted">本站点由 ${esc(maintainer)} 维护</p>` : ''}
</div>`;

  return layout({
    ...ctx,
    title: '联系我们',
    description: `${site.title}反馈通道：链接失效、内容纠错与版权下架的处理方式，附夸克网盘群、QQ 群与邮箱`,
    activeCat: '',
    body,
    canonicalPath: '/contact/',
    footNavCurrent: '/contact/',
    keywords: `联系我们,${site.title},链接失效反馈,版权下架,夸克网盘群`,
  });
}

export function rssPage(ctx) {
  const { site, categories, counts, total, items, baseUrl } = ctx;
  const updated = lastmodOfList(items);
  const catFeeds = (categories || [])
    .map((c) =>
      feedRow(baseUrl, catFeedHref(c), `${c} RSS`, `${counts.get(c) || 0} 个资源`)
    )
    .join('\n');

  const body = `<h1 class="page__title page__title--doc">RSS 订阅</h1>
<div class="card-page">
  <p>本站所有新资源都会实时写入 RSS 源，用任意 RSS 阅读器订阅后，更新会自动推送到你面前，不必再来站点手动刷首页。</p>

  <h2>全站订阅（推荐）</h2>
  ${feedRow(baseUrl, '/feed.xml', '全站最新资源', `当前共 ${total} 个资源，最近 ${updated || '暂无更新'}`)}

  <h2>按分类订阅</h2>
  <p>只关心某一类，可以单独订阅该分类的源：</p>
${catFeeds}

  <h2>怎么订阅</h2>
  <ol>
    <li>复制上面的订阅地址。</li>
    <li>打开你的 RSS 阅读器（如 Feedly、Inoreader、Reeder、NetNewsWire、RSSHub Radder、堪称 · Follow 等）。</li>
    <li>选择「添加订阅源 / Add Feed」，粘贴地址即可。</li>
    <li>也可以直接点右侧「打开」按钮，浏览器会自动识别为源地址。</li>
  </ol>

  <h2>说明</h2>
  <ul>
    <li>源内含最新 ${Math.min(RSS_MAX, items.length)} 条资源，条目里带海报、简介与转存链接。</li>
    <li>每条资源的 <code>pubDate</code> 取入库日期，阅读器可按时间排序。</li>
    <li>本站是纯静态站，源随每次构建更新，通常每天都会刷新。</li>
  </ul>

  <p>更多关于本站的介绍见 <a href="/about/">关于本站</a>。</p>
</div>`;

  return layout({
    ...ctx,
    title: 'RSS 订阅',
    description: `${site.title} 的 RSS 订阅地址与使用方法，订阅后新资源实时推送`,
    activeCat: '',
    body,
    canonicalPath: '/rss/',
    footNavCurrent: '/rss/',
    keywords: `${site.title},RSS订阅,RSS feed,网盘资源`,
  });
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 页面真实更新日期：优先最近校验日 updated（给旧页补内容时手写的当天日期，是最真实的变更信号），
    回退入库日 added，再回退内容日期 date；都没有则返回空（此时不写 lastmod） */
function lastmodOf(item) {
  if (DAY_RE.test(item.updated || '')) return item.updated;
  if (DAY_RE.test(item.added || '')) return item.added;
  if (DAY_RE.test(item.date || '')) return item.date;
  return '';
}

/** 一组资源里最新的更新日期，用作首页 / 分类页的 lastmod */
export function lastmodOfList(list) {
  return list.map(lastmodOf).filter(Boolean).sort().pop() || '';
}

export function sitemapXml(baseUrl, resources, categories, extras = [], images = null) {
  // 首页 / 关于本站 / RSS 订阅 / 各分类页
  const line = (loc, lastmod, priority, extra = '') =>
    `  <url><loc>${esc(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}<priority>${priority}</priority>${extra}</url>`;
  /** 占位海报一张被几十个 URL 引用，写进图片索引只会稀释真海报，按文件名里的 placeholder 排除（见 docs/README.md） */
  const imageExtra = (r) => {
    const detail = images ? (images.get(r.id) || {}).detail : '';
    if (!detail || detail.includes('placeholder')) return '';
    return `<image:image><image:loc>${esc(`${baseUrl}${detail}`)}</image:loc><image:title>${esc(r.title)}</image:title></image:image>`;
  };
  // lastmod 必须是页面真实变化日期：每次构建把全站刷成同一天，搜索引擎会判定为不可信并降低抓取频率
  const siteLastmod = lastmodOfList(resources);
  const urls = [
    line(`${baseUrl}/`, siteLastmod, '1.0'),
    ...extras.map((e) => line(`${baseUrl}${e.path}`, e.lastmod || siteLastmod, e.priority || '0.5')),
    ...categories.map((c) =>
      line(
        `${baseUrl}${catHref(c)}`,
        lastmodOfList(resources.filter((r) => r.category === c)),
        '0.8'
      )
    ),
    ...resources.map((r) => line(`${baseUrl}${itemHref(r.id)}`, lastmodOf(r), '0.6', imageExtra(r))),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${images ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>
${urls.join('\n')}
</urlset>
`;
}
