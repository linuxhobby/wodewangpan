# 群机器人部署手册（QQ 官方 Webhook + Telegram）

> 状态日期：2026-12-05。本文只记口径与可执行步骤。
> **凭据、公网 IP、SSH 连接参数、群号、机器人账号标识一律不写入本文**；
> 需要按实际填写的项用 `<...>` 占位符表示，真值只在运行机本地维护。

## 0. 架构与分工

| 机器人 | 运行位置 | 接入方式 | 端口 | systemd 服务 |
|---|---|---|---|---|
| QQ 官方机器人 | VPS | Webhook 回调 | nginx 443 对外，Python 只监听 `127.0.0.1:6710` | `wodewangpan-qq-bot.service` |
| Telegram 群机器人 | VPS（2026-12-05 从本机迁入） | Bot API 长轮询 `getUpdates` | 无监听端口，纯出站 | `wodewangpan-tg-bot.service` |

两者共用 `bot/app/core/`：`handlers.py` 负责指令与查询，`site_client.py` 只读线上站点，`feedback.py` 把 `/f` 推到飞书。平台入口各自独立：

- QQ：`bot/app/qq/bot_official.py` + `bot/app/qq/render.py`
- TG：`bot/app/telegram/bot.py` + `bot/app/telegram/render.py`

**红线：TG 同一时刻只能有一个进程。** `bot/logs/tg.lock` 只保护同一目录内的实例；两台机器同时跑会各抢一半 `getUpdates`，表现为消息随机丢失且不报错。切换必须「停旧 → 确认进程消失 → 启新」。

---

## 1. VPS 通用前置

- 仓库目录：`/opt/wodewangpan`，QQ 与 TG 共用同一份代码，两边 `HEAD` 保持一致，避免指令表漂移。
- 运行环境：Python 3 + Node.js。QQ 额外需要 `python3-cryptography`（Ed25519 验签）；TG 本体是纯标准库，但 `/f` 的飞书通知脚本需要 `node`。
- 凭据原则：不进 git、不进聊天、不写进 `bot/config.json`；各服务用 systemd 的 `EnvironmentFile=` 指向运行机本地文件，权限 `600`；换机走 `scp`。
- 代码更新须加锁，避免与站点自动更新撞车：

```bash
flock -w 120 /tmp/wdwp-autoupdate.lock git -C /opt/wodewangpan fetch origin
flock -w 120 /tmp/wdwp-autoupdate.lock git -C /opt/wodewangpan pull --rebase
```

- 连接 VPS：各运行机 SSH 配置里用别名 `site`；地址、端口、密钥路径不写入本文。

---

## 2. QQ 官方 Webhook 部署

### 2.1 组件与端口

- 回调域名：`https://<BOT_DOMAIN>/qq/webhook`；健康检查：`https://<BOT_DOMAIN>/health`。
- nginx：`/etc/nginx/conf.d/bot-wodewangpan.conf`，只反代 `/qq/webhook` 与 `/health`，其他路径 404；不改站点主配置。
- 证书：`/etc/letsencrypt/live/<BOT_DOMAIN>/`（certbot webroot 签发）。
- Python：`/usr/bin/python3 app/qq/bot_official.py`，工作目录 `/opt/wodewangpan/bot`。

### 2.2 凭据文件

`/etc/wodewangpan-qq-bot.env`（权限 `600`）：

```text
QQ_APP_ID=<AppID>
QQ_APP_SECRET=<AppSecret>
QQ_BOT_LISTEN_HOST=127.0.0.1
QQ_BOT_LISTEN_PORT=6710
```

```bash
sudo chmod 600 /etc/wodewangpan-qq-bot.env
```

⚠️ AppSecret 只在 QQ 开放平台首次显示或重置后可见；泄露后立即重置，不要写进仓库或聊天。

### 2.3 nginx 配置

`/etc/nginx/conf.d/bot-wodewangpan.conf`：

```nginx
server {
    listen 80;
    server_name <BOT_DOMAIN>;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name <BOT_DOMAIN>;

    ssl_certificate     /etc/letsencrypt/live/<BOT_DOMAIN>/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/<BOT_DOMAIN>/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    location = /qq/webhook {
        proxy_pass http://127.0.0.1:6710;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 20s;
    }

    location = /health {
        proxy_pass http://127.0.0.1:6710;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }

    location / {
        return 404;
    }
}
```

首次申请证书时，先用只含 HTTP-01 校验路径的临时配置：

```nginx
server {
    listen 80;
    server_name <BOT_DOMAIN>;

    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }

    location / {
        return 404;
    }
}
```

然后：

```bash
sudo mkdir -p /var/www/html/.well-known/acme-challenge
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/html -d <BOT_DOMAIN> \
  --non-interactive --agree-tos --register-unsafely-without-email
```

证书签发后再替换为正式 HTTPS 配置。

### 2.4 systemd 服务

`/etc/systemd/system/wodewangpan-qq-bot.service`：

```ini
[Unit]
Description=wodewangpan QQ official webhook bot
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/wodewangpan/bot
EnvironmentFile=/etc/wodewangpan-qq-bot.env
ExecStart=/usr/bin/python3 app/qq/bot_official.py
Restart=always
RestartSec=5
StandardOutput=append:/var/log/wodewangpan-qq-bot.log
StandardError=append:/var/log/wodewangpan-qq-bot.log

[Install]
WantedBy=multi-user.target
```

启用：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now wodewangpan-qq-bot
sudo systemctl status wodewangpan-qq-bot --no-pager
```

### 2.5 验签口径（不要改）

`op:13` 与业务事件都由 AppSecret 派生同一把 Ed25519 密钥：

- seed：AppSecret 重复拼接至 32 字节，取前 32 字节
- `op:13` 签名体：`event_ts + plain_token`，返回十六进制小写签名
- 业务验签：`X-Signature-Timestamp + 原始 body`
- 必须用原始 body 字节，不能先 JSON 重序列化
- 官方示例向量已验证通过

### 2.6 平台侧配置

- 回调地址：`https://<BOT_DOMAIN>/qq/webhook`
- 事件订阅：`GROUP_AT_MESSAGE_CREATE`、`GROUP_MESSAGE_CREATE`
- IP 白名单：填 VPS 公网出口 IP（按实际查询，不写入本文）
- 服务范围：目标群需在服务范围内
- 手机 QQ：群主设置「机器人可获取的群聊消息范围 = 获取群内全部消息」，并打开「机器人主动在群聊内发言」

### 2.7 重启 / 排查

```bash
sudo systemctl restart wodewangpan-qq-bot
sudo systemctl is-active wodewangpan-qq-bot
curl -sS https://<BOT_DOMAIN>/health
```

日志：

```bash
sudo journalctl -u wodewangpan-qq-bot -n 80 --no-pager
sudo tail -80 /var/log/wodewangpan-qq-bot.log
sudo awk '/QQBot-Callback/ {print}' /var/log/nginx/access.log | tail -20
```

正常日志应能看到「收到事件 `GROUP_MESSAGE_CREATE` / 内容 `/s ...` / 准备回复 N 条 / 已回复 N 条」。

### 2.8 定时推送资源信息（主动消息）

`bot/app/qq/scheduled-push.py` 默认播报**前一天（北京时间）入库的资源**（2026-12-07 定口径：每天 12:10 发昨天新增；按 `added` 入库日期筛选，不是作品上映/内容日期 `date`），也可切 `--kind today` / `--kind latest`。查询走 `site_client.by_date()` 的精确日期口径、版式复用群查询与 QQ 裸链渲染；用**主动消息**（请求体不带 `msg_id`）发到指定群，VPS 上的 systemd timer 定点触发，不依赖群里有人发指令。前一天没有新增就整轮跳过、不发「暂无新增」之类的空播报；有新增则播报**当天全部资源**，不设 10 条上限（资源多时按 QQ 单条限额拆成多条消息，日志里的「待推送内容 N 条」是群消息条数，不是资源条数）；播报首行固定为「🆕 最新上线资源」，与 `/s` 的「🔍 搜索结果」区分。

**前置条件（缺一不可）**

1. 手机 QQ 的机器人资料页打开「允许主动发送」；机器人在线、在目标群内、未被禁言。没开开关时接口返回 `40034105`，脚本会打印排查提示。
2. 目标群 `group_openid`：**不是 QQ 群号**，也没有公开查询接口。让机器人在该群回一次 `/h`，从 QQ 服务日志的「群 openid=...（定时推送用）」一行复制（日志位置见 §2.7）。
3. 定时脚本与 webhook 服务共用 `/etc/wodewangpan-qq-bot.env`，另外加一行 `QQ_PUSH_GROUPS=<openid1>,<openid2>`（多个用逗号分隔，权限仍 `600`）。可选 `QQ_PUSH_SITE_URL` 覆盖站点地址。

**自检（VPS 上先跑，不真发）**

```bash
cd /opt/wodewangpan/bot
sudo bash -c 'set -a; . /etc/wodewangpan-qq-bot.env; set +a; /usr/bin/python3 app/qq/scheduled-push.py --dry'
```

`--dry` 不需要凭据，会打印实际要发的内容与目标群数。确认无误后可去掉 `--dry` 真发一次；只想验证链路可用 `--group <openid> --text '定时推送自检'` 发一条短文本，避免推一整批资源。只想先发一条真实资源验证内容，用 `--limit 1`（只作用于默认的昨日播报），定时任务不带这个参数。

**安装定时器（每天 12:10 北京时间）**

```bash
sudo cp /opt/wodewangpan/deploy/wodewangpan-qq-push.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wodewangpan-qq-push.timer
systemctl list-timers wodewangpan-qq-push.timer
```

timer 写死 `OnCalendar=*-*-* 12:10:00 Asia/Shanghai`，service 设 `TZ=Asia/Shanghai` 且脚本用 `zoneinfo` 取北京时间，所以「前一天」按北京时间算；`Persistent=true` 表示 VPS 关机错过的那次会在开机后补发一次。改时间：

```bash
sudo systemctl edit wodewangpan-qq-push.timer
# [Timer] 下先用一行空的 OnCalendar= 清掉旧值，再写新时间，例如：
# [Timer]
# OnCalendar=
# OnCalendar=*-*-* 20:30:00 Asia/Shanghai
sudo systemctl daemon-reload && sudo systemctl restart wodewangpan-qq-push.timer
```

要改推送内容（例如换成 `latest`），改 service 里的 `ExecStart` 参数：`sudo systemctl edit wodewangpan-qq-push.service`，写 `ExecStart=` 先清空再写完整命令行（当前是 `ExecStart=/usr/bin/python3 app/qq/scheduled-push.py --kind yesterday`）。

**口径与红线**

- 内容与群查询同源，超长按 `qq/render.py` 的既有限额拆条；多条之间默认间隔 0.5 秒（`--delay` 可调）。
- 主动消息频控：每群 20 条/分钟、1000 条/天。不要再另建一套定时器往同一个群发同样内容。
- 失败码：`40034105`=没开「允许主动发送」、`40034101`/`40054003`=机器人不在群内、`40054002`=被禁言、`40034100`=超频控。脚本以退出码 1 结束并把原因写进日志，不自动重试整轮，避免重复刷屏。
- 日志：`/var/log/wodewangpan-qq-push.log`（或 `journalctl -u wodewangpan-qq-push.service -n 80 --no-pager`）；`bot/logs/qq-scheduled-YYYY-MM-DD.log` 是脚本自身的本地运行日志，不进 git。

---

## 3. Telegram 群机器人部署

### 3.1 组件

- 无监听端口，`getUpdates` 长轮询纯出站；需能直连 `api.telegram.org`。
- 工作目录 `/opt/wodewangpan/bot`，日志 `/var/log/wodewangpan-tg-bot.log`。
- 服务：`wodewangpan-tg-bot.service`（`Restart=always`，开机自启）。

### 3.2 凭据与非敏感配置

运行机本地 env 文件（权限 `600`，这里只列键名，不写值）：

| 文件 | 键名 |
|---|---|
| `~/.config/wodewangpan-tg.env` | `TG_BOT_TOKEN`、`TG_CHAT`、`REPO`、`SITE_URL` |
| `~/.config/wodewangpan-feishu.env` | `FEISHU_APP_ID`、`FEISHU_APP_SECRET`、`FEISHU_TO`、`FEISHU_TARGET_UNION` |

`bot/config.json` 只放非敏感配置（模板见 `bot/config.example.json`），含 `common` 与 `telegram` 两段；`telegram.allowed_chats` 决定哪些群可响应（填实际群 ID，不写入本文）。

### 3.3 systemd 服务

`/etc/systemd/system/wodewangpan-tg-bot.service`：

```ini
[Unit]
Description=wodewangpan Telegram group bot
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/wodewangpan/bot
Environment=HOME=/root
EnvironmentFile=/root/.config/wodewangpan-feishu.env
ExecStart=/usr/bin/python3 app/telegram/bot.py
Restart=always
RestartSec=5
StandardOutput=append:/var/log/wodewangpan-tg-bot.log
StandardError=append:/var/log/wodewangpan-tg-bot.log

[Install]
WantedBy=multi-user.target
```

`EnvironmentFile=` 是 `/f` 飞书通道的必要条件，不要删；`HOME=/root` 按实际运行用户调整。

启用：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now wodewangpan-tg-bot
sudo systemctl status wodewangpan-tg-bot --no-pager
```

### 3.4 `/f` 飞书通道：`FEISHU_TARGET_UNION`

`/f` 走 `profile=tg` 专用飞书应用：`notify-feishu.mjs` 除 `FEISHU_TG_APP_ID/SECRET` 外还要求
`FEISHU_TARGET_UNION`（`on_` 开头的 union_id）。`7e262db` 清理公开仓敏感信息时删掉了脚本内置的
union_id，改由运行机本地 env 提供；**换机部署时必须把 `FEISHU_TARGET_UNION` 写进
`~/.config/wodewangpan-feishu.env` 并让 TG 进程继承**（systemd 用 `EnvironmentFile=`），
否则 `/f` 只回「反馈暂时没发出去」。`FEISHU_TO` 是 `ou_` 开头的 open_id，不能当 union_id 用。
`config.py` 会把 env 里的 `FEISHU_TARGET_UNION` 注入为 `FEISHU_TG_TARGET_UNION` 供子进程继承，
两条路都能让脚本拿到收件人。

### 3.5 切换 / 回滚（单进程红线）

切换或回滚必须「停旧 → 确认 → 启新」：

```bash
# 停当前实例并确认
sudo systemctl stop wodewangpan-tg-bot
sudo systemctl is-active wodewangpan-tg-bot || echo stopped
ps -ef | grep '[a]pp/telegram/bot.py' || echo stopped

# 在备用机确认无 TG 进程后再启动
cd <备用机仓库路径>/bot
python3 app/telegram/bot.py
```

⚠️ 两台机器同时跑会各抢一半 `getUpdates`，消息随机丢失且不报错。备用机只作回滚，平时不要启动；
用 systemd 管理的实例靠 `Restart=always` 自愈，不要另起裸进程顶替。

### 3.6 重启 / 排查

```bash
sudo systemctl restart wodewangpan-tg-bot
sudo systemctl is-active wodewangpan-tg-bot
sudo journalctl -u wodewangpan-tg-bot -n 80 --no-pager
sudo tail -80 /var/log/wodewangpan-tg-bot.log
```

正常日志应能看到「Telegram 机器人启动 / 站点 / 群白名单 / 代理：未设置（直连）」，
且 `ps -ef | grep '[a]pp/telegram/bot.py'` 只有一个进程。若出现 `getUpdates 409`，
说明还有另一个实例在抢同一个 token，按 §3.5 排查。

群内验证：

```text
/h
/s 宝可梦
/m
```

通过标准：`/h` 返回分组指令表、`/s` 返回一批资源（标题与链接分行）、`/m` 翻下一批、`/f` 触发飞书通知。

---

## 4. 当前指令表（QQ / TG 已统一）

```text
我的网盘索引站 · 指令表

【找资源】
/s 关键词       搜资源，回网盘链接；也可 /搜索 /so /search
@机器人 关键词  直接搜

【继续看】
/m /more        下一批结果
/l /latest      最新上架
/t /today       今日更新
/c /cats        各分类条数
/r /random      随机一条

【其他】
/h /help /帮助  查看本说明
/f 内容         反馈失效资源（/feedback /失效 /无 /无效 /错误 同）

群里直接发指令即可，不用 @ 我。
```

TG 额外保留：

```text
/id             查看当前会话信息
/welcome        重发入群欢迎语
搜不到时点消息下方的「反馈资源问题」按钮，一键反馈。
```

QQ 搜索结果带网盘名，但不写「网盘」二字：

```text
夸克：https://pan.quark.cn/s/...
百度（提取码 xxxx）：https://pan.baidu.com/s/...
光鸭：https://...
```

QQ 搜索无结果时额外提示「搜不到？发 /f 关键词 反馈给管理员」（关键词已拼好，照发即可）；TG 无结果时挂「反馈资源问题」行内按钮，一点即达。两条路径都走 `feedback.py` 推飞书，不在群里公开回复。

---

## 5. 安全红线

1. 凭据、公网 IP、SSH 连接参数、群号、机器人账号标识不进 git、不进聊天、不写进 `bot/config.json`。
2. QQ AppSecret 泄露后立即在 QQ 开放平台重置。
3. TG 只允许一个进程；切换必须「停旧 → 确认 → 启新」。
4. QQ 回调只暴露 `/qq/webhook` 与 `/health`，其他路径 404。
5. `/f` 反馈继续走飞书，不改成群里公开回复。
6. 修改 `scripts/lib/render.js`、`theme/`、`deploy/` 下 nginx 配置需明确人工指令；本文 nginx 配置是 bot 专用新文件，不改站点主配置。
