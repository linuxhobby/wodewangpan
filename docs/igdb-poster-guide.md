# 多源游戏海报补全工具使用说明

给 `data/game.yaml` 里缺 image 的游戏搜封面并补齐。脚本：`tools/quark-cron/igdb-poster.mjs`。

## 一、对话里直接搜（MCP 安装）

配置已写入 `~/.workbuddy/mcp.json`：

```json
{
  "mcpServers": {
    "igdb": { "type": "http", "url": "https://gateway.pipeworx.io/igdb/mcp" }
  }
}
```

- pipeworx 免密网关，标准 MCP 握手；4 个工具：`igdb_search_games`、`igdb_game`、`igdb_companies`、`igdb_platforms`。
- **需重启 WorkBuddy 客户端**后工具才出现在对话里；重启后可问「用 IGDB 搜《王国之泪》封面」。
- IGDB 只认英文名，中文直搜 0 命中。

## 二、批量补图脚本（推荐）

沿用 `llm-prepare`/`llm-apply` 思路：脚本做机械活，匹配判断交给 LLM/人工（自动选第一个会选错，如《Switch》→脑力训练）。

### 来源与 fallback 顺序

| 源 | 凭据 | 启用方式 | 擅长 |
|---|---|---|---|
| IGDB | 免密 ✅ | 默认启用 | 新老主流游戏、官方 box cover |
| RAWG | 免费 key | 填 `RAWG_KEY` | 50 万游戏、平台全 |
| TheGamesDB | 免费 key | 填 `THEGAMESDB_KEY` | 模拟器/老游戏/ROM boxart |
| SteamGridDB | Steam key | 填 `STEAMGRID_KEY` | 同人/Mod 游戏的二创竖版图 |

按上表顺序 fallback：IGDB 候选够了就停，不够自动降级到下一个源。key 存 `~/.config/wodewangpan-gameposter.env`（模板已建、权限 600），**申请步骤见 [game-poster-api-keys.md](game-poster-api-keys.md)**。GameFAQs / 扫描站无 API，作手动兜底，见该文档。

### 第 0 步：自检来源

```bash
cd /home/marco/Documents/Github/wodewangpan
node tools/quark-cron/igdb-poster.mjs probe   # 看哪些源连通、哪些没配 key
```

### 第 1 步：生成候选

```bash
node tools/quark-cron/igdb-poster.mjs plan                          # 全部缺图，多源
node tools/quark-cron/igdb-poster.mjs plan --ids game-114,game-120  # 指定条目
node tools/quark-cron/igdb-poster.mjs plan --sources igdb,rawg      # 只跑指定源
```

产出 `~/.cache/quark-sync/poster-plan-<时间戳>.json`。每条含：标题、英文查询词、最多 10 个候选（含 `source`/`name`/`year`/`cover_url`，按名称命中度粗排）。

### 第 2 步：复核（LLM 或人工）

对每条确认的条目填 `picked`（从 candidates 选，**带 source**）：

```json
"picked": { "source": "igdb", "id": 114512, "name": "Silhouette Mirage", "cover_url": "https://images.igdb.com/..." }
```

不需要的设 `"skip": true`。**核对 name 与游戏标题一致再确认**，别只看 query 命中。

### 第 3 步：下载并回写

```bash
node tools/quark-cron/igdb-poster.mjs apply --input <plan文件> --dry-run  # 演练
node tools/quark-cron/igdb-poster.mjs apply --input <plan文件>            # 正式
```

- 只处理有 `picked.cover_url` 的条目；URL 域名须在白名单（images.igdb.com / media.rawg.io / images.thegamesdb.net / cdn.cloudflare.steamstatic.com），且经 sharp 验证为真实图片。
- 统一转 500×750 JPEG（质量 88），存 `static/images/game/<id>.jpg`。
- 只在缺 image 的条目插入 `image:` 字段，**不覆盖已有图**。
- 脚本不执行 git 操作。写入后自行：`npm run build` → `git add/commit/push` → VPS 重建。

## 三、统计（2026-12-14）

- 游戏总数 302；已有海报 201 + 实补 game-227 = 202；缺 image 字段 100。
- 100 条中约 66 条 tags 带可用英文名（IGDB 命中好）；约 33 条无英文名（国产/同人/模拟器等），IGDB 搜不到，需靠 TheGamesDB/SteamGridDB 或手动兜底。

## 四、文件清单

- 脚本：`tools/quark-cron/igdb-poster.mjs`
- 本说明：`docs/igdb-poster-guide.md`
- key 申请：`docs/game-poster-api-keys.md`
- 凭据模板：`~/.config/wodewangpan-gameposter.env`
- MCP 配置：`~/.workbuddy/mcp.json`
