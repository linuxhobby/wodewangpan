/**
 * 文件清单里一律排除的非内容文件正则，fill-files 与 manager 连载看板共用唯一实现。
 * 占位 md 铺满所有目录，聚合前必须先剔除；系统垃圾文件同理。
 * 逐条精确锚定（^…$），唯一前缀规则是 AppleDouble 的 ^\._；不要退化成无锚子串匹配。
 * 跨仓 skill 的 PLACEHOLDER_PREFIXES 仍需按 AGENTS.md 手工同步。
 */
export const PLACEHOLDER_FILE_RE =
  /^(资源在24小时内更新|资源缺失反馈请加QQ群|关于我的网盘索引站|我的网盘网址|资源正在陆续更新上传中)|\.fg(?:\.ed|\.op)?$|^\.DS_Store$|^\._|^__MACOSX$|^Thumbs\.db$|^Desktop\.ini$/i;
