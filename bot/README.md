# bot/ — 群查询机器人 + 社媒推送

Telegram 群查询机器人与社媒推送代码，2026-11-12 曾从站点仓拆出为私有仓 mybot，
2026-11-17 并回本仓库（同批并入 `push/` 与 `tools/feishu-reports/`）。

- `bot/app/telegram/` — Telegram 群查询机器人（Python 标准库），失效反馈走飞书
- `bot/app/qq/` — QQ 官方 Webhook 群查询机器人（VPS 无状态服务）、定时主动推送脚本，业务层与 TG 共用
- `push/` — 资源站 → Telegram 频道 / Bluesky 的定时推送脚本（Node.js）

⚠️ 本仓库公开：凭据一律不进 git，只留各运行机本地，换机走 scp。

- `push/**/*.env`、`~/.config/wodewangpan-tg.env`（TG_BOT_TOKEN / SITE_URL）、
  `~/.config/wodewangpan-feishu.env`（FEISHU_APP_ID / FEISHU_APP_SECRET / FEISHU_TARGET_UNION）——凭据统一在 `~/.config/`，
  `bot/app/core/config.py` 的 `load_raw()` 从这里读取并注入飞书子进程所需 `FEISHU_TG_*`。
  `FEISHU_TARGET_UNION` 是 `on_` 开头的收件人 union_id（`7e262db` 后不再内置于脚本），换机时必须带上，
  否则 `/f` 只回「反馈暂时没发出去」；`FEISHU_TO` 是 `ou_` 开头 open_id，不能代替。
- QQ 官方机器人凭据走 VPS 的 `/etc/wodewangpan-qq-bot.env`（`QQ_APP_ID` / `QQ_APP_SECRET` 等，权限 `600`），
  代码只从环境变量读，不写进 `bot/config.json`。
- `bot/config.json` 只放非敏感配置（`common` / `telegram` / `qq_official` 段），**不放任何 token 或 app 凭据**。

架构约定与坑点见 [`../AGENTS.md`](../AGENTS.md) §11，TG 端用法见本文与 §11.4。
