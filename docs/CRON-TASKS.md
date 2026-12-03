# 我的网盘 · 常驻任务手册（cron + WorkBuddy 自动化）

> 2026-12-04 修订。本文合并原两份夸克部署手册，并补入 Telegram / Bluesky 推送、fill-files、TMDB 每日热门与夸克资源同步；调度以本手册与实机 `crontab -l` 为准。
> 运行机：Debian 13（主机名 `debian13`），仓库 `/home/marco/Documents/Github/wodewangpan`，运行用户 `marco`。
> **2026-11-26 记录：系统 cron 仅保留 `wdp-push`、`wdp-move`、`wdp-prune` 三个标记块；分享补存、fill-files、TMDB 已迁 WorkBuddy 自动化，脚本仍在本仓库。同一任务禁止 cron 与自动化双开。**

## 1. 任务总表

| 任务 | 节奏 | 脚本 | 外部副作用 | 判重 / 状态 | 日志 |
|---|---|---|---|---|---|
| 我的网盘.资源推送 Telegram 频道 | 每小时 `:03` | `push/telegram/tg-post.mjs` | 发帖到 `@myquark` | `state/telegram-posts/posted.json` | `~/.cache/wdp-tg-post.log` |
| 我的网盘.资源推送到 Bluesky | 每小时 `:05` | `push/bluesky/bluesky-post.mjs` | 发帖到 Bluesky | `state/bluesky-posts/posted.json` | `~/.cache/wdp-bsky-post.log` |
| 我的网盘.TG / Bluesky 自动追平 | 每小时（Bluesky 之后、告警之前） | `tools/feishu-reports/wodewangpan-push-fix.mjs --apply` | 只给真缺发的一侧 `--pick` 补发；补发结果发飞书卡片 | `~/.cache/wdp-push-sync-fix/attempts.json`（2h 冷却 / 最多 3 次 / 每轮 1 条）；id 复用或 uncertain 一律跳过 | `~/.cache/wdp-push-fix.log` |
| 我的网盘.TG / Bluesky 同步检查 | 每小时（Bluesky 与自动追平之后） | `tools/feishu-reports/wodewangpan-push-sync.mjs` | 仍不同步才发飞书橙色告警卡片 | 两边 `posted.json` 各取最近 2 条按资源链接对账，历史遗留不参与；`--json` 供追平脚本复用判定 | `~/.cache/wdp-push-sync.log` |
| ~~我的网盘.夸克分享每日补充更新~~（已迁 WorkBuddy 自动化） | 每天 `16:10`（自动化 rrule，非 cron） | `tools/quark-cron/share-update.mjs` | 夸克 `saveas-update` 增量转存 | 夸克接口返回的更新清单 | 自动化会话输出（缓存仍在 `~/.cache/quark-sync/`） |
| 我的网盘.夸克预存资源搬运 | 每天 `01:40` | `tools/quark-cron/prestore-move.mjs` | 夸克 `move` 目录搬运 | 源/目标目录名实时归一化比对 | `~/.cache/quark-sync/move-cron.log` |
| 我的网盘.fill-files补文件清单 | 每 2 小时 `:30`（WorkBuddy 自动化，非 cron） | `tools/feishu-reports/wodewangpan-fillfiles-run.mjs` | 写 `data/*.yaml` + build + git push | 每轮补完全部待补队列，按 `added` 升序、占位/抓取失败顺延；`--per-category` 仅人工显式使用 | `~/.cache/wdp-fillfiles-cron.log` |
| 我的网盘.TMDB今日热门影视每日同步 | 每天 `03:50`（WorkBuddy 自动化，非 cron） | `tools/quark-cron/trending-daily.mjs` | 建夸克目录 + 出链 + 写 `data/*.yaml` + build + push + 可选光鸭镜像/VPS 重建 | `~/.cache/quark-sync/trending-seen.json` | `~/.cache/wdp-trending-cron.log` |
| 我的网盘.夸克资源同步 | 每 6 小时 `:10`（当前不在系统 crontab，以自动化/实机为准） | `tools/quark-cron/resource-sync.mjs` | 目录改名/出链 + 写 `data/*.yaml` + build + push + 光鸭补链/VPS 重建 | 夸克实时目录与站点 YAML 对账 | `~/.cache/wdp-resource-sync-cron.log` |
| 我的网盘.缓存清理 | 每天 `04:20` | `tools/quark-cron/prune-cache.mjs --apply` | 只删 `~/.cache/quark-sync/` 里的过期缓存，不写站点数据 | 分级保留：状态锚点永不删；交接件 7 天；传输缓冲 3 天；`llm-pending-*.json` 需条目已入库**且元数据已补全**才可删 | `~/.cache/quark-sync/prune-cache.log` |

共同原则：

1. 凭据只在运行机本地、权限 `600`，**不进 git**，也不写进本文。
2. `posted.json` 留在仓库工作区但已从 git 取消跟踪；删掉会重复发帖。
3. 夸克中间产物只落 `~/.cache/quark-sync/`，由缓存清理任务**分级保留**（交接件 7 天、传输缓冲 3 天）；**状态锚点例外，永不删除**（见 §2.5）。
4. 所有 cron 用标记块管理，幂等替换，不碰块外条目。
5. 两条推送任务不碰网盘；两条夸克定点任务不写 `data/*.yaml`、不发帖；fill-files 写 `data/*.yaml` 并 build/push 但不 ssh；TMDB 与资源同步会写 `data/*.yaml`、build/push、VPS 即时重建，TMDB 还做光鸭镜像、资源同步做光鸭补链；缓存清理只删缓存、不碰站点数据。
6. 下载/合成的海报必须验真实图片类型（`tools/lib/image-check.mjs` 读文件头）：`.jpg` 必须是 JPEG，官方图标允许 PNG/JPEG/WebP/GIF；HTML 或体积够大的伪图一律不写 `image:`。
7. 两条推送**各自独立发帖**（都按 `latest` 选片），工具不自动追平；后发帖的 Bluesky（`:05`）之后跑同步检查，各取两边 `posted.json` 最近 2 条按资源链接（夸克 / 百度）对账，不同步发飞书橙色卡片给人工用 `--pick 条目id` 修正，同步时不发；全量历史不参与判定，避免 id 复用误报。判差与 CodeBuddy / WorkBuddy 自动化无关。

## 2. 环境与凭据

### 2.1 系统依赖

```bash
sudo apt-get install -y nodejs npm cron
cd /home/marco/Documents/Github/wodewangpan
npm install --no-audit --no-fund
sudo systemctl enable --now cron
```

要求 Node >= 18（现为 v20.19.2）；cron 需 `active`。

### 2.2 凭据清单

| 文件 | 内容（键名） | 用途 |
|---|---|---|
| `~/.config/wodewangpan-tg.env` | `TG_BOT_TOKEN` / `TG_CHAT` / `REPO` / `SITE_URL` | Telegram 发帖 |
| `~/.config/wodewangpan-bluesky.env` | `BLUESKY_IDENTIFIER` / `BLUESKY_APP_PASSWORD` / `REPO` / `SITE_URL` | Bluesky 发帖 |
| `~/.config/wodewangpan-feishu.env` | `FEISHU_APP_ID` / `FEISHU_APP_SECRET` / `FEISHU_TO` | 四条任务（两条夸克 + fill-files + TMDB）的飞书简报卡 |
| `~/.config/wodewangpan-tmdb.env` | `TMDB_TOKEN` / `QUARK_SHARE_FID` / `QUARK_REPO` / `QUARK_CLI` / `WDP_*` / `GUANGYA_*` | TMDB 同步与光鸭镜像，值含 `\|` 时必须单引号包裹 |
| `~/.config/wodewangpan-quark/config.json` | 夸克登录态 | vendor CLI 通过符号链接读取，**绝不进 git** |

全部权限 `600`。推送脚本会先找自身同目录的 `*.env`（临时覆盖），再找 `~/.config/`；**不再读 `~/.workbuddy/*.env`**。

### 2.3 夸克 skill

代码 vendor 在 `tools/vendor/quarkclouddrive/`（官方 zip 1.0.25），可用 `QK_SKILL_DIR` 覆盖；登录态在 `~/.config/wodewangpan-quark/config.json`，由 skill 目录下的 `workbuddy` 符号链接指向（该链接不入库）。
TMDB 同步依赖的 `quark-resource-sync` 同样 vendor 在 `tools/vendor/quark-resource-sync/`；其 `scripts/lib/config.mjs` 已改为读 `~/.cache/quark-sync`。
编排脚本会给 CLI 注入 `WORKBUDDY_CONFIG_DIR` 等环境变量，那只是 CLI 的 Agent 环境守卫要求，不是启动 LLM / 调度器。
光鸭用本机已认证的 `~/.workbuddy/skills/guangyapan-drive`，路径由 `~/.config/wodewangpan-tmdb.env` 的 `GUANGYA_*` 变量提供。

### 2.4 飞书直发

`tools/feishu-reports/feishu-api.mjs` 是发卡唯一实现，走飞书开放 API（tenant_access_token → im/v1/messages），**不依赖 lark-cli / WorkBuddy**。
接收人取 `~/.config/wodewangpan-feishu.env` 的 `FEISHU_TO`，内置默认 open_id 仅作兜底。

### 2.5 缓存与状态目录

- `~/.cache/quark-sync/`：同步流水线的工作目录，按职责分四类：
  - **状态锚点（永不删）**：`trending-seen.json`（已收录 TMDB id 台账）、`trending-last.json`（上轮成功时间锚，90 分钟幂等）、`fill-files-notready.json`（已确认空目录的 id，6h TTL）、`guangya-sync-last.json` 等。删掉会导致重复收录或重复跑。
  - **任务交接件**：`llm-pending-*.json`（待 LLM 补全的条目，**判断某条是否已处理的唯一凭据**）、`llm-apply-*.json`（写入报告）、`llm-drafts-*.json`（草稿）、`*-card-*.json`（飞书卡片 payload）、`scan-*.json` / `match.json` / `plan-*.json`（一轮扫描与匹配的中间产物）。
  - **传输缓冲**：`quark-tasks/`（夸克 CLI 的 `--task-dir` 落点，`api.jsonl` 接口日志 + `browse/*.jsonl` 目录列举结果）。`Authorization` 已被 CLI 脱敏为 `<redacted>`。
  - **临时残留**：`poster-tmp/`、`llm-poster-*.img` 等海报下载中间物。
- **保留期分级**，由每天 `04:20` 的 `tools/quark-cron/prune-cache.mjs --apply` 执行（cron 块 `wdp-prune`，随 `deploy/install-quark-cron.sh` 幂等安装）。脚本默认 dry-run，加 `--apply` 才真删。
  | 类别 | 保留期 | 参数 |
  |---|---|---|
  | 状态锚点 | **永不删** | 白名单 |
  | 任务交接件 / 临时残留 | 7 天 | `--days N` |
  | 传输缓冲 `quark-tasks/` | 3 天 | `--tasks-days N` |
  | `api.jsonl` 体积上限 | 8 MB 超限即清空 | `--api-max-mb N` |
  - **为什么分级**：交接件是「安全凭据」，误删会丢资源；传输缓冲是纯接口日志、占缓存目录 93% 空间，性质完全不同，用同一个天数属粗放管理。实测 pending→apply 处理延迟中位 11 分钟、P90 6.5 小时、最大 12.6 小时，7 天有 14 倍余量。
  - **`api.jsonl` 必须按体积而非时间管理**：它是 CLI 用 `appendFileSync` 持续追加的单文件（每次开-写-关，无 fd 泄漏），mtime 永远最新，按时间判定对它完全无效、会无限增长。超限时**清空内容而非删除文件**（保留文件本身供 CLI 继续追加）。
  - 安全约束：
    - 状态锚点走白名单永不删除。
    - `llm-pending-*.json` 要**同时**满足「条目已入库」且「元数据已补全（描述 ≥100 字 + 有 image）」才可删——
      - ① `llm-prepare` 生成 pending 时已改过盘端目录名（加了编号前缀），pending 一旦被删而条目又没入库，那条资源就再也不会被 `scan-new` 发现，会永久丢失；
      - ② 条目入库了但 LLM 补全失败（描述残缺 / 缺海报）时，pending 就是「重试这张草稿」的唯一凭据，删掉后补全机会永久消失。
      - 阈值依据：实测全站 1110 条 description 最短 159 字、0 条占位、0 条缺 image，故 100 字下限有 59 字余量。
    - `rename-records/`（盘端改名审计日志）整目录跳过，永不删。
    - 删除失败不中断：工具层有「批量删除」守卫（统计单次 request 内累计删除次数，超阈值抛 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`），删不掉的文件跳过即可。
  - 测试用环境变量：`WDP_CACHE_DIR`（缓存目录）、`WDP_REPO`（站点根，用于隔离验证删除行为）。
- `~/.cache/wdp-fillfiles-*.log` 与 `~/.cache/wdp-fillfiles.lock`：fill-files 的运行日志与互斥锁，直接落在已存在的 `~/.cache/`，不新建目录。
- `state/telegram-posts/posted.json`、`state/bluesky-posts/posted.json`：判重唯一依据，已从 git 取消跟踪。

## 3. crontab 全文

> 2026-11-26 实机核对：当前 crontab 只有 `wdp-push`、`wdp-move`、`wdp-prune` 三个标记块
> （fill-files 与 TMDB 同步已交 WorkBuddy 自动化，分享补存 2026-11-22 也已迁自动化，
> 历史块 `wdp-quark` / `wdp-fill` / `wdp-trending` / `wdp-sync` 均已移除）。
> 下面只列实际存在的块，其余按「已迁自动化」理解。

```cron
# >>> wdp-push (managed, 勿手改)
PATH=/home/marco/.local/bin:/usr/local/bin:/usr/bin:/bin
3 * * * * cd /home/marco/Documents/Github/wodewangpan && /home/marco/.local/bin/node push/telegram/tg-post.mjs >> /home/marco/.cache/wdp-tg-post.log 2>&1
5 * * * * cd /home/marco/Documents/Github/wodewangpan && /home/marco/.local/bin/node push/bluesky/bluesky-post.mjs >> /home/marco/.cache/wdp-bsky-post.log 2>&1; /home/marco/.local/bin/node tools/feishu-reports/wodewangpan-push-fix.mjs --apply >> /home/marco/.cache/wdp-push-fix.log 2>&1; /home/marco/.local/bin/node tools/feishu-reports/wodewangpan-push-sync.mjs >> /home/marco/.cache/wdp-push-sync.log 2>&1
# <<< wdp-push
# >>> wdp-move BEGIN (managed, 勿手改)
40 1 * * * cd /home/marco/Documents/Github/wodewangpan && QK_CACHE_DIR=/home/marco/.cache/quark-sync /home/marco/.local/bin/node tools/quark-cron/prestore-move.mjs >> /home/marco/.cache/quark-sync/move-cron.log 2>&1
# <<< wdp-move END
# >>> wdp-prune BEGIN (managed, 勿手改)
20 4 * * * cd /home/marco/Documents/Github/wodewangpan && WDP_CACHE_DIR=/home/marco/.cache/quark-sync /home/marco/.local/bin/node tools/quark-cron/prune-cache.mjs --apply >> /home/marco/.cache/quark-sync/prune-cache.log 2>&1
# <<< wdp-prune END
```

- `wdp-push` 块由人工维护（`crontab -e`）。
- 夸克定点任务与缓存清理用仓库脚本幂等安装：

```bash
bash deploy/install-quark-cron.sh            # 安装/刷新，覆盖 wdp-move / wdp-prune 两个块（并清掉历史 wdp-quark）
bash deploy/install-quark-cron.sh uninstall  # 只卸这两条，保留 wdp-push
crontab -l
```

## 4. Telegram / Bluesky 推送

### 4.1 行为

- 每轮各发 1 条，按 `added` 最新优先选片。
- 链接展示：有什么网盘链接就发什么（夸克/百度/光鸭/阿里/天翼/UC/迅雷/115/移动，以及任意 `*_url` 分享字段），非分享字段除外；光鸭等链接**会发**。
- 判重只认夸克/百度链接（任一相同即同一份），其他链接**会发但不参与判重**；两条链接都空按 id 判重；标题相同但链接不同照发。
- 发送成功后写 `posted.json`；**失败不写状态**，下一轮会自动重试同一条。
- TG 偶发 `fetch failed / other side closed` 多为网络抖动，不是配置问题；`--check` 可验 token 与频道管理员权限。

### 4.2 自检

```bash
node push/telegram/tg-post.mjs --dry       # 只看文案（不需要 token）
node push/telegram/tg-post.mjs --check     # 验 token + @myquark 权限
node push/bluesky/bluesky-post.mjs --dry
```

### 4.3 运维

```bash
tail -f ~/.cache/wdp-tg-post.log ~/.cache/wdp-bsky-post.log ~/.cache/wdp-push-fix.log ~/.cache/wdp-push-sync.log
python3 -c "import json;print(len(json.load(open('state/telegram-posts/posted.json'))['posted']))"
```

判重文件不要拷贝、不要提交、不要删除；换机迁移要用现网最新那份，否则会重复发帖。

## 5. fill-files 补文件清单（每 2 小时 `:30`，WorkBuddy 自动化）

一条命令完成整轮：对齐远端 → `tools/fill-files.mjs --all`（每轮补完全部待补队列，占位/抓取失败顺延）→ 校验写入越界 → eslint → 两次 build → 提交推送 → 飞书卡片 → 日志。脚本即权威，不要手工补 `files:`、不要读 AGENTS.md 自行判断；`--per-category` 仅人工临时收量时使用。

```bash
node tools/feishu-reports/wodewangpan-fillfiles-run.mjs --dry-run   # 试跑：不写盘、不提交、不发卡
node tools/feishu-reports/wodewangpan-fillfiles-run.mjs             # 正式（WorkBuddy 自动化触发）
tail -f ~/.cache/wdp-fillfiles-cron.log
```

- 退出码 `0` 正常（含 0 写入 / 全失败）；`3` 停手未提交（工作区不干净 / rebase 冲突 / diff 越界 / eslint 或 build 失败 / push 失败）；`4` 环境错误。
- 单轮只跑一次，靠 `~/.cache/wdp-fillfiles.lock` 互斥；输出「上一轮仍在运行」时本轮跳过，不重跑。
- 不 ssh 发布；上线由 VPS `30 */2` cron 兜底。
- 仓库路径、日志/锁路径均按脚本自身位置与 `os.homedir()` 解析，可用 `WDP_REPO` 覆盖仓库路径。
- 需要完整 npm 依赖（eslint 在 devDependencies）。

## 6. TMDB 今日热门同步（每天 `03:50`，WorkBuddy 自动化）

一条命令完成整轮：凭据加载 → git 预检/对齐 → `trending-sync` → VPS 即时重建 → `placeholder-fill` → 本地冒烟 → 飞书卡 → 光鸭镜像 → 有新建则再重建一次 VPS。

```bash
node tools/quark-cron/trending-daily.mjs --dry-run   # 只检查配置/状态路径，不跑外部命令
node tools/quark-cron/trending-daily.mjs             # 正式（WorkBuddy 自动化触发）
tail -f ~/.cache/wdp-trending-cron.log
```

- 凭据：`~/.config/wodewangpan-tmdb.env`（含 `QUARK_SHARE_FID`，值里有 `|`，**必须单引号包裹**）；夸克登录态 `~/.config/wodewangpan-quark/config.json`。
- 状态：`~/.cache/quark-sync/trending-seen.json` 绝不能删，否则历史热门会重复入库；`trending-last.json` 由脚本每轮重写。
- 脚本 vendor 在 `tools/vendor/{quark-resource-sync,quarkclouddrive}/`，**不在 `~/.workbuddy` 下**；光鸭沿用本机已认证 skill，路径由 `GUANGYA_*` 变量提供。
- 严禁 `--baidu`：百度镜像与出链自 2026-11-08 起停用。`N=0` 时脚本直接退出，不发卡、不做光鸭镜像。
- 本任务**不写 `files:` 与 `updated`**、不自动标 `dead`；空目录由 fill-files 后续补清单。
- VPS 重建走 `ssh site 'flock -w 120 /tmp/wdwp-autoupdate.lock wdwp-autoupdate'`，不看 ssh stdout，看日志末行「发布完成：<hash>」。

## 7. 夸克资源同步（每 6 小时 `:10`）

一条命令完成：git 预检/对齐 → `scan-new` → `match-batch` → 分类批量入库 → 新条目补文件清单 → 构建/冒烟 → commit/push → VPS 重建 → 光鸭补链 → 飞书卡片。

```bash
node tools/quark-cron/resource-sync.mjs --dry-run   # 只扫描+TMDB 匹配，不改名、不出链、不写 data、不提交
node tools/quark-cron/resource-sync.mjs             # 正式（当前不在系统 crontab，按自动化/实机触发）
tail -f ~/.cache/wdp-resource-sync-cron.log
```

- 第一版自动入库范围：`mv` / `tv` / `dc`（`process-batch`）与 `app`（`app-batch`）；`an` / `game` / `bk` / `cs` / `ot` 只扫描并以 `unsupported_category` 上报，不自动入库。
- `duplicate_suspect`（`likely_duplicate_of`）、`unknown_category`（`unmapped`）一律跳过并写进卡片 `skipped`，不删不改；合集拆分本版只做关键词保守跳过，不自动拆。
- TMDB 低置信（年份不符或评分过低）降级为中性简介，不把错片名写进站点。
- 新入库条目当场调用 `tools/fill-files.mjs --ids <本轮ids> --serials 0 --todo 0 --airing 0` 补 `files:`；占位目录或抓取失败只记入简报，留给每 2 小时 fill-files 任务兜底。要临时关掉这个当场补步骤，设 `WDP_SYNC_FILL=0`。
- 编号按 `scan-new` 的 `holes_free` + `holes_reclaim` 最小可用优先，空洞用完才顺延；`holes_blocked` 绝不使用。
- 构建或冒烟失败 → 不提交不推送；push 被拒 → `fetch/rebase` 后重推一次；VPS 重建失败非致命。
- 光鸭补链每轮必跑；夸克侧无新增时**不发飞书卡**，避免空报刷屏。
- 光鸭出链结果**未确认**（`STATUS_TIMEOUT`，脚本超时前查不到终态）时不重提，事后可只读复核：
  `node tools/vendor/quark-resource-sync/scripts/guangya-sync.mjs --recheck`（读 `guangya-sync-last.json` 的
  `unconfirmed` 按 batch_id 查终态，成功者补写 `guangya_url`，**绝不重提出链**）。注意 `--recheck` 也会
  覆盖写 `guangya-sync-last.json`，跑之前如有需要先备份该报告。
- 2026-11-19：本轮遗留的 75 条未确认批次已人工按 batch_id 复核，全部 SUCCEEDED 并写回 `guangya_url`
  （movie 19 条、documentary 56 条）。

## 8. 夸克分享每日补充更新（16:10，已迁移至 WorkBuddy 自动化）

> 2026-11-22 迁移：cron 条目已删除，改由 WorkBuddy 自动化「我的网盘.夸克分享每日补充更新简报」每天 16:10 调用本脚本；禁止再把 16:10 cron 写回，避免双跑。

原 LLM prompt 里的判断已固化进 `tools/quark-cron/share-update.mjs`。流程：验登录 → 翻页拉更新清单并按 `share_url` 去重 → 逐条 `saveas-update` 增量转存 → `get-share-saved-dir` 核验是否补进历史目录 → 生成 payload → 飞书蓝卡。

### 8.1 分级验证

```bash
node tools/quark-cron/share-update.mjs --dry       # 只拉清单，不转存、不发卡
node tools/quark-cron/share-update.mjs --no-send   # 真转存 + 生成 payload，但不发卡
node tools/quark-cron/share-update.mjs             # 正式（WorkBuddy 自动化自动跑）
```

`--no-send` 后看 `~/.cache/quark-sync/share-update-card-*.json`：`dirs` 应是补进历史目录的条目，`skipped` 应是失败或疑似新建目录的条目。判据不对不要启用自动化。

### 8.2 红线

- **绝对不允许在 `夸克网盘/SHARE/` 及其任何分类子目录（如 `SHARE/03电视剧`、`SHARE/01电影`）下新建目录**——这是硬性红线，脚本与 WorkBuddy 自动化提示词均已明文约束。
- 唯一网盘写操作是 `saveas-update` 往该链接**上次转存的已有目录**补新增文件；不 `create-folder`、不 `move`、不首次 `saveas`、不指定新目录、不删不改目录、不碰「预存资源」。
- 疑似新建目录只进卡片 `skipped` 上报人工，脚本不自行清理。
- 0 条更新静默退出，不发卡；有新增成功或异常才发一张蓝卡。
- `saveas-update` 成功不重试；确定性失败码 `41043` / `41040` / `41006` / `41009` / `41031` 不重试；其余瞬时错误最多重试 1 次。
- 卡片 `msg` 原样展示，不改写、不概括、不加前后缀。

## 9. 夸克预存资源搬运（01:40）

把「预存资源」下 9 个分类目录的资源目录，每类随机挑 1 个，搬到「SHARE」下对应分类；先按目录名归一化查重，重复跳过。

9 对目录固定为：`001游戏→01游戏`、`002应用→02应用`、`003电视剧→03电视剧`、`004电影→04电影`、`005动漫→05动漫`、`006纪录片→06纪录片`、`007课程→07课程`、`008电子书→08电子书`、`0010其他→010其他`。

### 9.1 分级验证

```bash
node tools/quark-cron/prestore-move.mjs --dry      # 验登录/根目录/9 对分类/查重选片，不 move、不发卡
node tools/quark-cron/prestore-move.mjs --no-send  # 真 move，但不发卡
node tools/quark-cron/prestore-move.mjs            # 正式（cron 自动跑）
```

`--dry` 正常输出：`[登录] OK`、`[根目录] 预存资源=… SHARE=…`、`[分类] 解析完成：9/9 对齐全`；每次随机结果不同属正常。

### 9.2 红线

- 只处理上述 9 对目录，不新建任何目录、不动其它目录；除 `move` 外不做任何增删改，**绝不删除、覆盖、改名**。
- 源只取文件夹（category 0），不搬散文件；新候选为空则跳过，不补挑、不换分类。
- 每类最多搬 1 个，9 类合计最多 9 个；随机用 `crypto.randomInt`。
- 每次 `search` + `browse` 实时按名解析 fid，不硬编码；查重按归一化目录名（去编号前缀/括号/空格/大小写），保守视为重复。
- move 失败只记录、最多重试 1 次，继续下一类，不回滚；每类单独一次 `move <fid> --target-fid <该类TARGET_FID>`。
- 唯一额外动作是发一张蓝卡；推送失败最多重试 1 次，不因推送失败回滚搬运；每轮必发卡。
- CLI 的 `notice.text` 只进本地简报、原样展示，不写进飞书卡。

## 10. 故障速查

| 现象 | 原因 | 处理 |
|---|---|---|
| 夸克报「无法识别当前 Agent 环境」 | 裸跑 CLI 缺 env | 用编排脚本跑（已内置注入）；裸跑需带 `WORKBUDDY_CONFIG_DIR` |
| 预存搬运报「服务器内部异常{0}」 | 夸克 `search` 偶发抖动 | `findRoot()` 已内置最多重试 1 次；仍失败再手动重跑 |
| fill-files 报 `Command failed: .../quark-drive.cjs share-detail` | cron 缺 Agent 环境标识，CLI 返回 `-104` | `tools/lib/quark-cli.mjs` 已统一注入 `QUARK_CLI_ENV`；错误输出现在带真实 stderr |
| 夸克报未登录 / `-103` | 登录态缺失或 cookie 过期 | 重新授权或 scp `workbuddy/config.json`；脚本不会启动登录流程 |
| TG 报 `fetch failed / other side closed` | 网络抖动 | 失败不写状态，下轮自动重试；`--check` 验权限 |
| 飞书发送失败 | 凭据缺失 / app 配错 / 网络 | 检查 `~/.config/wodewangpan-feishu.env` 三个键与权限 600 |
| 重复发帖 | 判重文件被删或跨机复制 | 用现网最新 `posted.json` 恢复；不要两端同时跑 |
| 同一资源被转存/搬运两次 | LLM 版与 cron 版同时启用 | 必须二选一，见第 11 节 |

## 11. 回退与互斥

- 推送任务：不要同时启用 WorkBuddy 自动化与这套 cron，否则每小时双发。
- 夸克分享补存：`bash deploy/install-quark-cron.sh uninstall` 卸掉历史 16:10 cron（或只删 `wdp-quark` 块）后，WorkBuddy 自动化「我的网盘.夸克分享每日补充更新简报」才会单独运行；两边同时开会对同一链接/目录各操作一次，禁止双开。
- 预存搬运 cron 仍由 `wdp-move` 标记块管理，勿手改：每天 01:40。
- 卸载推送 cron：`crontab -e` 删除 `wdp-push` 标记块整段；不要误删 `wdp-move` 块。

## 12. 脚本权威源

| 用途 | 仓库路径 |
|---|---|
| TG 推送 | `push/telegram/tg-post.mjs` |
| Bluesky 推送 | `push/bluesky/bluesky-post.mjs` |
| 推送共享流水线 / 状态路径 | `push/common.mjs` |
| 分享补存编排 | `tools/quark-cron/share-update.mjs` |
| 预存搬运编排 | `tools/quark-cron/prestore-move.mjs` |
| fill-files 一轮编排 | `tools/feishu-reports/wodewangpan-fillfiles-run.mjs` |
| TMDB 每日同步编排 | `tools/quark-cron/trending-daily.mjs` |
| 夸克资源同步编排 | `tools/quark-cron/resource-sync.mjs` |
| vendor 脚本 | `tools/vendor/quark-resource-sync/`、`tools/vendor/quarkclouddrive/` |
| 飞书卡片直发（唯一实现） | `tools/feishu-reports/feishu-api.mjs` |
| 飞书卡片（补存 / 搬运 / 补齐 / TMDB） | `tools/feishu-reports/wodewangpan-{share-update,move,fillfiles,trending}-feishu.mjs` |
| 夸克 cron 幂等安装（现仅预存搬运；含历史分享块清理） | `deploy/install-quark-cron.sh` |
| LLM pending 准备 | `tools/quark-cron/llm-prepare.mjs` |
| LLM 草稿校验写回 | `tools/quark-cron/llm-apply.mjs` |

改脚本一律改仓库版并 `git pull` 到运行机，不要在 `~/` 留副本。

## 13. LLM 补全链路（WorkBuddy 自动化）

- 资源同步任务每轮先跑 `llm-prepare.mjs`，把 `an/game/bk/cs/ot` 的未编号目录编号、改名、出链，写 `~/.cache/quark-sync/llm-pending-*.json`。
- TMDB 热门任务每轮写 `~/.cache/quark-sync/llm-pending-trending-*.json`，供 LLM 复核新入库条目的标题/简介/海报。
- WorkBuddy 自动化「我的网盘.资源同步LLM补全」每天 `00:45/06:45/12:45/18:45` 处理非 trending pending。
- WorkBuddy 自动化「我的网盘.TMDB热门LLM复核」每天 `04:15` 处理 trending pending。
- 2026-11-22：WorkBuddy 自动化「我的网盘.夸克分享每日补充更新简报」每天 `16:10` 直接调用 `tools/quark-cron/share-update.mjs`，不依赖系统 cron，也不走 LLM 判断。
- LLM 只能生成草稿 JSON；`llm-apply.mjs` 负责校验、写 YAML、补文件清单、build、push、VPS。校验失败的草稿不写库。
