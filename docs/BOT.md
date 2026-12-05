# 群机器人部署手册（QQ 官方 Webhook + Telegram）

> 状态日期：2026-12-05。本文只记口径与可执行步骤，不保存任何凭据。
> 凭据一律不进 git；AppSecret、TG_BOT_TOKEN、飞书 AppSecret 只放运行机本地。

## 0. 架构与分工

| 机器人 | 运行位置 | 接入方式 | 端口 | 服务 |
|---|---|---|---|---|
| QQ 官方机器人 | VPS（`site`） | Webhook 回调 | 仅 nginx 443 对外，Python 监听 `127.0.0.1:6710` | `wodewangpan-qq-bot.service` |
| Telegram 群机器人 | 当前在 `debian13pve`；可迁至 VPS | Bot API 长轮询 `getUpdates` | 无监听端口，纯出站 | 当前普通进程；迁移后用 `wodewangpan-tg-bot.service` |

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

## 2. Telegram 机器人迁移到 VPS

### 2.1 当前实测状态（2026-12-05）

`debian13pve`（192.168.2.7，用户 `marco`）：

- 仓库：`/home/marco/Documents/Github/wodewangpan`
- HEAD：`abf1a21`（旧代码，未包含新版指令表）
- TG 进程：`/usr/bin/python3 /home/marco/Documents/Github/wodewangpan/bot/app/telegram/bot.py`
- 无 systemd service
- Python：3.13.5
- 配置存在：
  - `/home/marco/Documents/Github/wodewangpan/bot/config.json`
  - `/home/marco/.config/wodewangpan-tg.env`
  - `/home/marco/.config/wodewangpan-feishu.env`

`debian13pve` 上已配置 `Host site`：

```sshconfig
Host site
    HostName 206.119.178.63
    User root
    Port 30745
    IdentityFile ~/.ssh/id_ed25519_206
```

已实测可从 `debian13pve` 通过 `site` 以 root 登录 VPS。

VPS：

- 仓库：`/opt/wodewangpan`
- 当前 HEAD：`0314ab9`（已含新版 QQ/TG 指令表）
- Python：3.11.2
- 可直连 `api.telegram.org`
- 没有 `marco` 用户，所以 TG systemd 按 root 跑，`HOME=/root`
- 当前缺少：
  - `/opt/wodewangpan/bot/config.json`
  - `/root/.config/wodewangpan-tg.env`
  - `/root/.config/wodewangpan-feishu.env`

### 2.2 迁移步骤（在 debian13pve 上执行）

首次连接 VPS 时会提示确认主机密钥，请核对指纹后再继续。

#### 第一步：更新 debian13pve 代码

```bash
git -C /home/marco/Documents/Github/wodewangpan pull --rebase
git -C /home/marco/Documents/Github/wodewangpan rev-parse HEAD
```

#### 第二步：停止旧 TG 进程

```bash
ps -ef | grep '[a]pp/telegram/bot.py'
pkill -f '/home/marco/Documents/Github/wodewangpan/bot/app/telegram/bot.py'
ps -ef | grep '[a]pp/telegram/bot.py' || echo stopped
```

必须确认 `stopped` 后再继续。

#### 第三步：复制配置与凭据到 VPS

```bash
ssh site 'sudo mkdir -p /root/.config && sudo chmod 700 /root/.config'

scp -3 /home/marco/Documents/Github/wodewangpan/bot/config.json \
        site:/opt/wodewangpan/bot/config.json

scp -3 /home/marco/.config/wodewangpan-tg.env \
        site:/root/.config/wodewangpan-tg.env

scp -3 /home/marco/.config/wodewangpan-feishu.env \
        site:/root/.config/wodewangpan-feishu.env

ssh site 'sudo chmod 600 /opt/wodewangpan/bot/config.json /root/.config/wodewangpan-tg.env /root/.config/wodewangpan-feishu.env'
```

env 文件字段（只读键名，不打印值）：

```text
TG_BOT_TOKEN, TG_CHAT, REPO, SITE_URL
FEISHU_APP_ID, FEISHU_APP_SECRET, FEISHU_TO
```

`bot/config.json` 含 `common` 与 `telegram` 两段，其中 `telegram.allowed_chats` 决定哪些群可响应。

#### 第四步：在 VPS 创建 systemd 服务

```bash
ssh site 'sudo tee /etc/systemd/system/wodewangpan-tg-bot.service >/dev/null <<"EOF"
[Unit]
Description=wodewangpan Telegram group bot
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/wodewangpan/bot
Environment=HOME=/root
ExecStart=/usr/bin/python3 app/telegram/bot.py
Restart=always
RestartSec=5
StandardOutput=append:/var/log/wodewangpan-tg-bot.log
StandardError=append:/var/log/wodewangpan-tg-bot.log

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now wodewangpan-tg-bot
sudo systemctl status wodewangpan-tg-bot --no-pager'
```

#### 第五步：验证

```bash
ssh site 'sudo tail -40 /var/log/wodewangpan-tg-bot.log'
```

TG 群里测试：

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

#### 第六步：迁移后收尾

迁移成功后需要更新文档：

- `AGENTS.md` §11.4：从“Windows 机 / 菜单.vbs”改为“VPS systemd”
- 明确 `debian13pve` 上旧 TG 进程不再启动
- 旧机可保留代码与配置作回滚备份，但不要启动

### 2.3 回滚

如果 VPS 上 TG 异常：

```bash
ssh site 'sudo systemctl stop wodewangpan-tg-bot'
```

然后在 `debian13pve` 上用原来的终端/tmux 方式重新启动旧进程：

```bash
cd /home/marco/Documents/Github/wodewangpan/bot
python3 app/telegram/bot.py
```

⚠️ 回滚时也要先确认 VPS 服务已停，再启动旧进程。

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
