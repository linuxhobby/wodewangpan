/**
 * id 前缀 → 分类 slug 的权威映射（推送、飞书简报、同步脚本共用）。
 *
 * 注意：这不是从 id 猜分类。历史上存在 ot-007 → app-141 这类换分类重编号，
 * 站点构建以 config/site.yaml 的 slugs 与 setItemPaths() 为准；本表只服务
 * "已知 id 前缀 → URL/配图目录 slug" 的只读拼接，新增分类时逐处同步。
 * vendor 的 site-paths.mjs 是跨仓副本，由 scripts/check-path-maps.mjs 校验一致性。
 */
export const PREFIX_SLUG = Object.freeze({
  mv: 'movie', tv: 'tv', dc: 'documentary', an: 'anime', game: 'game',
  app: 'software', bk: 'ebook', cs: 'course', ot: 'misc',
});

export const slugOf = (idOrPrefix) => {
  const prefix = String(idOrPrefix || '').split('-')[0];
  return PREFIX_SLUG[prefix] || '';
};
