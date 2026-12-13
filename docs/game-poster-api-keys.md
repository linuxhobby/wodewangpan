# 游戏海报来源 · API key 申请指南

脚本 `tools/quark-cron/igdb-poster.mjs` 支持 4 个来源。IGDB 免密已启用；其余填 key 后自动生效，留空自动跳过。

## 凭据存放位置

统一放 `~/.config/wodewangpan-gameposter.env`（已建好模板，权限 600）：

```bash
RAWG_KEY=
THEGAMESDB_KEY=
STEAMGRID_KEY=
```

填好后运行自检确认：

```bash
node tools/quark-cron/igdb-poster.mjs probe
```

看到每个源显示 `✓ 连通` 即成功。填了 key 后 `plan` 会自动把它加入 fallback 链。

---

## 1. RAWG（推荐第一个申请，最容易）

1. 打开 https://rawg.io/apidocs ，点右上角 **Get API Key**（会跳到 https://rawg.io/login/?forward=developer ）。
2. 注册/登录账号（邮箱即可）。
3. 进 developer 页面，复制 API key（形如 `a1b2c3d4e5f6...`）。
4. 填入 `RAWG_KEY=`。

- 额度：免费 20,000 次/月（非商用），足够补 100 条。
- 返回封面字段 `background_image`（横图为主，脚本会裁成 500×750）。
- 优点：50 万游戏、平台全；缺点：偏欧美主流，国产/同人少。

## 2. TheGamesDB（对口你的模拟器/老游戏资源）

1. 打开 https://thegamesdb.net/ ，注册账号（免费）。
2. 登录后进 **API** 页面或用户设置，申请 API key。
3. 填入 `THEGAMESDB_KEY=`。

- 端点 `v1.1/Games/ByGameName?apikey=...&name=...&include=boxart`。
- 优点：boxart 前后封面/clearlogo 分类齐全，模拟器前端常用，**老游戏/ROM 命中好**。
- 备注：本站从本机网络有时连不通（超时）；脚本已做容错，probe 若显示失败属网络问题，非 key 错误。

## 3. SteamGridDB（二创 hero/竖版图，可选）

1. 打开 https://www.steamgriddb.com/login ，用 **Steam 账号登录**（必须，无 Steam 号需先注册）。
2. 登录后打开 https://www.steamgriddb.com/preferences ，找到 **API Key** 区域，生成/复制 key。
3. 填入 `STEAMGRID_KEY=`。

- 认证：`Authorization: Bearer <key>`。
- 返回的是社区上传的 grids/hero/logo，竖版 600×900 可作封面替代，**非官方盒绘**，复核时注意区分。
- 优点：《宝可梦肉鸽》这类同人/Mod 游戏这里往往有图，正好补 IGDB 的盲区。

---

## 无需 key 的手动兜底来源

这些站没有稳定公开 API，脚本不自动抓，但复核阶段可手动找图后把 URL 填进 `picked.cover_url`（域名需加入脚本白名单）：

| 站点 | 用法 | 特点 |
|---|---|---|
| GameFAQs | https://gamefaqs.gamespot.com 搜游戏 → `/images` 页 → 各区域 box shot | 扫描图、区域版本全；旧 `img.gamefaqs.net/box/...` 直链模板已失效，需从页面取新 URL |
| The Cover Project | https://www.thecoverproject.net | 300dpi 重制封面，GB/GBA/DS/PS1 等，适合打印 |
| Nintandbox | https://nintandbox.net | 任天堂系主机高分辨率盒扫描 |
| Steam Game Covers | https://www.steamgamecovers.com | Steam 游戏可打印盘/盒封面 |

手动填 URL 前，需把对应域名加进脚本 `COVER_HOSTS` 白名单，否则 apply 会拒绝（安全设计）。

---

## 免密替代方案（不想申请任何 key）

pipeworx 网关除 IGDB 外还提供 `ask_pipeworx` 等通用工具，但对游戏海报覆盖不如专用 API。若坚持零 key，可：

- 用 IGDB 免密源跑一遍 plan；
- 搜不到的条目（多为国产/同人/模拟器），按上表手动从 GameFAQs / 扫描站取图；
- 或触发我（Agent）用联网搜索能力逐条找封面 URL。
