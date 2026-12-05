# 群机器人部署手册（QQ 官方 Webhook + Telegram）

> 状态日期：2026-12-05。本文只记口径与可执行步骤，不保存任何凭据。
> 凭据一律不进 git；AppSecret、TG_BOT_TOKEN、飞书 AppSecret 只放运行机本地。

## 0. 架构与分工

| 机器人 | 运行位置 | 接入方式 | 端口 | 服务 |
|---|---|---|---|---|
| QQ 官方机器人 | VPS（`site`） | Webhook 回调 | 仅 nginx 443 对外，Python 监听 `127.0.0.1:6710` | `wodewangpan-qq-bot.service` |
| Telegram 群机器人 | VPS（`site`，2026-12-05 已迁移） | Bot API 长轮询 `getUpdates` | 无监听端口，纯出站 | `wodewangpan-tg-bot.service` |

两者共用 `bot/app/core/`：`handlers.py` 负责指令与查询，`site_client.py` 只读线上站点，`feedback.py` 把 `/f` 推到飞书。平台入口各自独立：

- QQ：`bot/app/qq/bot_official.py` + `bot/app/qq/render.py`
- TG：`bot/app/telegram/bot.py` + `bot/app/telegram/render.py`

**红线：TG 同一时刻只能有一个进程。** `bot/logs/tg.lock` 只保护同一目录内的实例；两台机器同时跑会各抢一半 `getUpdates`，表现为消息随机丢失且不报错。迁移必须“停旧 → 确认进程消失 → 启新”。

---

## 1. QQ 官方 Webhook（已在 VPS 部署）

### 1.1 关键事实

- 回调域名：`https://bot.wodewangpan.top/qq/webhook`
- 健康检查：`https://bot.wodewangpan.top/health`
- nginx 配置：`/etc/nginx/conf.d/bot-wodewangpan.conf`
- 证书：`/etc/letsencrypt/live/bot.wodewangpan.top/`
- Python 服务：`/usr/bin/python3 app/qq/bot_official.py`
- 工作目录：`/opt/wodewangpan/bot`
- 凭据文件：`/etc/wodewangpan-qq-bot.env`，权限 `600`
- 依赖：`python3-cryptography`（Ed25519 验签）；VPS 实测 `38.0.4`

### 1.2 凭据文件格式

在 VPS 上创建：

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

### 1.3 nginx 配置

`/etc/nginx/conf.d/bot-wodewangpan.conf`：

```nginx
server {
    listen 80;
    server_name bot.wodewangpan.top;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name bot.wodewangpan.top;

    ssl_certificate     /etc/letsencrypt/live/bot.wodewangpan.top/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/bot.wodewangpan.top/privkey.pem;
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
    server_name bot.wodewangpan.top;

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
sudo certbot certonly --webroot -w /var/www/html -d bot.wodewangpan.top \
  --non-interactive --agree-tos --register-unsafely-without-email
```

证书签发后再替换为正式 HTTPS 配置。

### 1.4 systemd 服务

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

### 1.5 验签口径（不要改）

`op:13` 与业务事件都由 AppSecret 派生同一把 Ed25519 密钥：

- seed：AppSecret 重复拼接至 32 字节，取前 32 字节
- `op:13` 签名体：`event_ts + plain_token`，返回十六进制小写签名
- 业务验签：`X-Signature-Timestamp + 原始 body`
- 必须用原始 body 字节，不能先 JSON 重序列化
- 官方示例向量已验证通过

### 1.6 部署/重启/排查

更新代码并重启：

```bash
flock -w 120 /tmp/wdwp-autoupdate.lock git -C /opt/wodewangpan fetch origin
flock -w 120 /tmp/wdwp-autoupdate.lock git -C /opt/wodewangpan pull --rebase
sudo systemctl restart wodewangpan-qq-bot
sudo systemctl is-active wodewangpan-qq-bot
curl -sS https://bot.wodewangpan.top/health
```

日志：

```bash
sudo journalctl -u wodewangpan-qq-bot -n 80 --no-pager
sudo tail -80 /var/log/wodewangpan-qq-bot.log
sudo awk '/QQBot-Callback/ {print}' /var/log/nginx/access.log | tail -20
```

正常日志应能看到：

```text
收到事件 GROUP_MESSAGE_CREATE msg=...
内容：/s ...
准备回复 N 条
已回复 N 条
```

### 1.7 平台侧配置

- 回调地址：`https://bot.wodewangpan.top/qq/webhook`
- 事件订阅：`GROUP_AT_MESSAGE_CREATE`、`GROUP_MESSAGE_CREATE`
- IP 白名单：VPS 出口 IP（2026-12-05 实测 `206.119.178.63`）
- 服务范围：目标群需在服务范围内
- 手机 QQ：群主设置“机器人可获取的群聊消息范围 = 获取群内全部消息”，并打开“机器人主动在群聊内发言”

---

## 2. Telegram 机器人（2026-12-05 已迁移到 VPS）

### 2.1 部署事实

VPS（`site` = 206.119.178.63）：

- 仓库：`/opt/wodewangpan`（HEAD `e207a90`，与 `debian13pve` 一致）
- Python：3.11.2，可直连 `api.telegram.org`
- 没有 `marco` 用户，所以 TG systemd 按 root 跑，`HOME=/root`
- 服务：`wodewangpan-tg-bot.service`（`Restart=always`，开机自启），
  `[Service]` 必须含 `EnvironmentFile=/root/.config/wodewangpan-feishu.env`——`/f` 的飞书通道靠它拿到 `FEISHU_TARGET_UNION`
- 工作目录：`/opt/wodewangpan/bot`，日志 `/var/log/wodewangpan-tg-bot.log`
- 配置与凭据（权限 600，不进 git）：
  - `/opt/wodewangpan/bot/config.json`
  - `/root/.config/wodewangpan-tg.env`
  - `/root/.config/wodewangpan-feishu.env`

`debian13pve`（192.168.2.7）保留代码与配置作回滚备份，旧 TG 进程已停、不再启动。
其上配置 `Host site`（`HostName 206.119.178.63`、`User root`、`Port 30745`、
`IdentityFile ~/.ssh/id_ed25519_206`），可从 `debian13pve` 以 root 登录 VPS。

env 文件字段（只读键名，不打印值）：

```text
TG_BOT_TOKEN, TG_CHAT, REPO, SITE_URL
FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_TO, FEISHU_TARGET_UNION
```

`bot/config.json` 含 `common` 与 `telegram` 两段，其中 `telegram.allowed_chats` 决定哪些群可响应。

⚠️ `/f` 走 `profile=tg` 专用飞书应用：`notify-feishu.mjs` 除 `FEISHU_TG_APP_ID/SECRET` 外还要求
`FEISHU_TARGET_UNION`（`on_` 开头的 union_id）。`7e262db` 清理公开仓敏感信息时删掉了脚本内置的
union_id，改由运行机本地 env 提供；**换机部署时必须把 `FEISHU_TARGET_UNION` 写进
`~/.config/wodewangpan-feishu.env` 并让 TG 进程继承**（systemd 用 `EnvironmentFile=`），
否则 `/f` 只回「反馈暂时没发出去」。`FEISHU_TO` 是 `ou_` 开头的 open_id，不能当 union_id 用。
`config.py` 会把 env 里的 `FEISHU_TARGET_UNION` 注入为 `FEISHU_TG_TARGET_UNION` 供子进程继承，
两条路都能让脚本拿到收件人。

### 2.2 迁移时执行的步骤（存档）

1. `debian13pve` 与 VPS 两边都 `git pull --rebase` 到同一 HEAD（`e207a90`），避免指令表漂移。
2. 停旧进程并确认消失：

   ```bash
   pkill -f '/home/marco/Documents/Github/wodewangpan/bot/app/telegram/bot.py'
   ps -ef | grep '[a]pp/telegram/bot.py' || echo stopped
   ```

   必须看到 `stopped` 后再启新。
3. `scp -3` 把 `bot/config.json`、两个 env 文件复制到 VPS，权限设为 600。
4. 在 VPS 创建 `wodewangpan-tg-bot.service` 并 `systemctl enable --now`。
5. 验证：`systemctl is-active` = `active`、`ps` 只有一个 TG 进程、日志显示机器人启动与群白名单正确。

### 2.3 重启 / 排查

```bash
ssh site 'sudo systemctl restart wodewangpan-tg-bot'
ssh site 'sudo systemctl status wodewangpan-tg-bot --no-pager'
ssh site 'sudo journalctl -u wodewangpan-tg-bot -n 80 --no-pager'
ssh site 'sudo tail -80 /var/log/wodewangpan-tg-bot.log'
```

正常启动日志应能看到：

```text
Telegram 机器人启动：@wodewangpanadmin_bot（id 9009936087）
站点：https://www.wodewangpan.top
群白名单：[-1004340885747]
代理：未设置（直连）
```

群内验证指令：

```text
/h
/s 宝可梦
/m
```

通过标准：

- `/h` 返回新版分组指令表
- `/s` 返回 3 条资源，标题与链接分行
- `/m` 在结果超过 3 条时返回下一批
- `/f` 触发飞书通知

### 2.4 回滚

如果 VPS 上 TG 异常，先停 VPS 服务：

```bash
ssh site 'sudo systemctl stop wodewangpan-tg-bot'
ssh site 'sudo systemctl is-active wodewangpan-tg-bot' || echo stopped
```

必须在 `debian13pve` 上确认没有 TG 进程，再启动备用进程：

```bash
ps -ef | grep '[a]pp/telegram/bot.py' || echo stopped
cd /home/marco/Documents/Github/wodewangpan/bot
python3 app/telegram/bot.py
```

⚠️ 回滚同样要「停旧 → 确认 → 启新」，否则两台机器各抢一半 `getUpdates`，消息随机丢失且不报错。

---

## 3. 当前指令表（QQ / TG 已统一）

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

QQ 搜索结果带网盘名，但不写“网盘”二字：

```text
夸克：https://pan.quark.cn/s/...
百度（提取码 xxxx）：https://pan.baidu.com/s/...
光鸭：https://...
```

---

## 4. 安全红线

1. 凭据不进 git、不进聊天、不写进 `bot/config.json`。
2. QQ AppSecret 泄露后立即在 QQ 开放平台重置。
3. TG 只允许一个进程；迁移必须“停旧 → 确认 → 启新”。
4. QQ 回调只暴露 `/qq/webhook` 与 `/health`，其他路径 404。
5. `/f` 反馈继续走飞书，不改成群里公开回复。
6. 修改 `scripts/lib/render.js`、`theme/`、`deploy/` 下 nginx 配置需明确人工指令；本手册中的 nginx 配置是 QQ bot 专用新文件，不改站点主配置。
