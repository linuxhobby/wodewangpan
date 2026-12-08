#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QQ 群定时资源推送：在指定时间把站点的资源更新发到群里。

默认播报「前一天（北京时间）的更新」，也可切今日 / 最新上架。
与群查询共用 core.handlers 的查询与版式、qq/render.py 的裸链渲染，
只把发送从「被动回复（带 msg_id）」换成「主动消息（不带 msg_id）」：

    站点公开索引 -> handlers.digest_for_date() / handle() -> qq_render.to_plain
    -> 按字节拆条 -> POST /v2/groups/{group_openid}/messages（不带 msg_id）

凭据：QQ_APP_ID / QQ_APP_SECRET（与 webhook 服务同一个 env 文件）。
目标群：QQ_PUSH_GROUPS（逗号分隔的 group_openid），或 --group 显式指定。
群 openid 不是 QQ 群号，让机器人在目标群回一次指令，从 QQ 服务日志的
「群 openid=...」一行复制。主动消息需在手机 QQ 的机器人资料页开启
「允许主动发送」，否则接口返回 40034105。

用法：
    python3 app/qq/scheduled-push.py --dry --limit 1        # 只预览前一天的一条资源
    python3 app/qq/scheduled-push.py --dry                  # 只打印内容，不需凭据
    python3 app/qq/scheduled-push.py                        # 默认：发前一天的更新
    python3 app/qq/scheduled-push.py --kind today|latest    # 改发今日 / 最新上架
    python3 app/qq/scheduled-push.py --group <openid> --text '公告内容'  # 主动发一条公告
    python3 app/qq/scheduled-push.py --dry --group <openid> # 预览发给某群的内容
"""

import argparse
import os
import sys
import time
from datetime import datetime, timedelta

try:
    from zoneinfo import ZoneInfo
    BEIJING = ZoneInfo("Asia/Shanghai")
except Exception:               # 老 Python 没有 zoneinfo 时退回系统时区（service 里已设 TZ）
    BEIJING = None

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # bot/app/
ROOT = os.path.dirname(APP_DIR)                                          # bot/
sys.path.insert(0, APP_DIR)

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from core import handlers                       # noqa: E402
from core.config import load_raw, section_view  # noqa: E402
from core.runtime import Logger                 # noqa: E402
from qq import api as qq_api                     # noqa: E402
from qq import render as qq_render              # noqa: E402

LOG_DIR = os.path.join(ROOT, "logs")
log = Logger(LOG_DIR, time.strftime("qq-scheduled-%Y-%m-%d.log"), tag="[QQ定时]")

DEFAULT_SITE = "https://www.wodewangpan.top"


def parse_args(argv):
    p = argparse.ArgumentParser(description="QQ 群定时资源推送（主动消息）")
    p.add_argument("--kind", choices=("yesterday", "today", "latest"), default="yesterday",
                   help="yesterday=前一天更新（默认），today=今日更新，latest=最新上架")
    p.add_argument("--group", action="append", default=[],
                   help="目标群 openid，可重复；不传则读 QQ_PUSH_GROUPS")
    p.add_argument("--text", help="直接发指定文本，不查站点（公告 / 发送自检）")
    p.add_argument("--dry", action="store_true", help="只打印不发送，不需要凭据")
    p.add_argument("--delay", type=float, default=0.5,
                   help="同一条消息多次发送之间的间隔秒数（默认 0.5）")
    p.add_argument("--limit", type=int, default=0,
                   help="昨日播报只取前 N 条资源（默认 0=全部；自检可传 1）")
    return p.parse_args(argv)


def target_groups(cli_groups):
    """优先命令行 --group，其次 QQ_PUSH_GROUPS（逗号 / 中文逗号分隔），去重保序。"""
    raw = list(cli_groups) or [x.strip() for x in
                               os.environ.get("QQ_PUSH_GROUPS", "").replace("，", ",").split(",")]
    return list(dict.fromkeys(x for x in raw if x))


def yesterday_str():
    """北京时间昨天的日期（YYYY-MM-DD）；zoneinfo 不可用时退回本机时区。"""
    now = datetime.now(BEIJING) if BEIJING else datetime.now()
    return (now.date() - timedelta(days=1)).strftime("%Y-%m-%d")


def _use_push_head(replies):
    """定时播报首行统一用「最新上线资源」；群查询 /s 仍显示「搜索结果」。"""
    out = []
    for text in replies or []:
        first, sep, rest = (text or "").partition("\n")
        if first == handlers.HEAD:
            text = handlers.PUSH_HEAD + sep + rest
        out.append(text)
    return out


def build_messages(args, cfg):
    """返回按 QQ 单条限额拆好的明文列表；与群查询走同一套渲染。"""
    tail = ["", "更多资源访问：" + str(cfg.get("site_url") or DEFAULT_SITE).rstrip("/"),
            handlers.TAIL_HELP]
    if args.text:
        replies = [args.text]
    elif args.kind == "yesterday":
        day = yesterday_str()
        log("播报日期：%s（北京时间）" % day)
        # 前一天没有新增就返回空列表，整轮跳过，绝不退化成「最近一次更新」。
        # 默认 n=0 取当天全部资源；只有显式 --limit 才截断（自检用）。
        replies = handlers.digest_for_added_date(cfg["site_url"], day, tail=tail, n=args.limit)
    else:
        cmd = "/t" if args.kind == "today" else "/l"
        replies = handlers.handle(cmd, cfg, key="scheduled-" + args.kind,
                                  tail=tail, platform="qq")
    if not args.text:
        replies = _use_push_head(replies)
    chunks = []
    for text in replies:
        chunks.extend(c for c in qq_render.split_by_bytes(qq_render.to_plain(text)) if c.strip())
    return chunks


def main(argv=None):
    args = parse_args(argv)
    cfg = section_view(load_raw(ROOT), "qq_official")
    cfg.setdefault("site_url", DEFAULT_SITE)
    override = os.environ.get("QQ_PUSH_SITE_URL", "").strip()
    if override:
        cfg["site_url"] = override.rstrip("/")

    groups = target_groups(args.group)
    chunks = build_messages(args, cfg)
    log("待推送内容 %d 条 | 目标群 %d 个 | 站点 %s" %
        (len(chunks), len(groups), cfg["site_url"]))

    if args.dry:
        for n, chunk in enumerate(chunks, 1):
            log("---- 预览 %d/%d ----\n%s" % (n, len(chunks), chunk))
        if not groups:
            log("dry-run 结束。正式推送需配置 QQ_PUSH_GROUPS 或 --group。")
        return 0

    app_id = os.environ.get("QQ_APP_ID", "").strip()
    app_secret = os.environ.get("QQ_APP_SECRET", "").strip()
    if not app_id or not app_secret:
        log("× 缺少 QQ_APP_ID / QQ_APP_SECRET，请把它们与 webhook 服务用同一个 env 文件加载")
        return 2
    if not groups:
        log("× 没有目标群：写 QQ_PUSH_GROUPS，或传 --group <openid>。"
            "群 openid 从 QQ 服务日志的「群 openid=...」取得，不是 QQ 群号")
        return 2
    if not chunks:
        log("没有可发送的内容（前一天无新增时属正常），本轮跳过")
        return 0

    qq_api.configure(app_id, app_secret)
    ok_count = 0
    total = len(groups) * len(chunks)
    n = 0
    for group in groups:
        for chunk in chunks:
            n += 1
            if qq_api.send_group_message(group, chunk, log):
                ok_count += 1
            if args.delay > 0 and n < total:
                time.sleep(args.delay)
    failed = total - ok_count
    log("推送完成：%d 条，成功 %d，失败 %d" % (total, ok_count, failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
