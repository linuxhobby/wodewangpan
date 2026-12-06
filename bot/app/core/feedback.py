#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""失效反馈与飞书通知（TG / QQ 共用）。

TG 与 QQ 的 /f、/失效、/无、/无效 都汇到这里：把用户原话写进一张飞书卡片
推给管理员。用 bot/scripts/notify-feishu.mjs（markdown 首行作卡片标题）；
推送失败只返回 False，绝不把异常抛回群聊。
凭据走共用飞书应用（profile=tg，来自运行机本地 ~/.config/wodewangpan-feishu.env）。
"""

import logging
import os
import time
import subprocess
import tempfile

_HERE = os.path.dirname(os.path.abspath(__file__))          # bot/app/core
BOT_ROOT = os.path.dirname(os.path.dirname(_HERE))           # bot/
FEISHU_SCRIPT = os.path.join(BOT_ROOT, "scripts", "notify-feishu.mjs")

# 失效反馈统一发到同一个飞书应用（TG / QQ 共用）：
# config.py 从 ~/.config/wodewangpan-feishu.env 注入 FEISHU_TG_APP_ID / FEISHU_TG_APP_SECRET /
# FEISHU_TG_TARGET_UNION；bot/config.json 与 ~/.workbuddy/*.json 只作历史兼容回退。
FEEDBACK_PROFILE = "tg"
LOG = logging.getLogger("feedback")


def _profile_for(source, profile=None):
    """按来源选飞书通道；显式传 profile 时以显式值为准。"""
    if profile is not None:
        return profile
    src = str(source or "").lower()
    return FEEDBACK_PROFILE if src.startswith("telegram") or src == "qq" else ""


def push_feishu(md_text, level="info", profile=""):
    """写临时 md 文件 -> node notify-feishu.mjs --level <level> <file>。返回是否成功。

    profile 经环境变量 FEISHU_PROFILE 传给脚本（不走命令行，避免出现在进程列表）。
    """
    try:
        fd, path = tempfile.mkstemp(suffix=".md")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(md_text)
        try:
            # 显式清掉继承来的 FEISHU_PROFILE，免得父进程环境变量把默认通道带偏
            env = os.environ.copy()
            if profile:
                env["FEISHU_PROFILE"] = profile
            else:
                env.pop("FEISHU_PROFILE", None)
            # 脚本最坏耗时：2 次 API 尝试 + 2s 间隔，或 lark-cli 30s 超时，给足 70s 预算
            r = subprocess.run(["node", FEISHU_SCRIPT, "--level", level, path],
                               capture_output=True, timeout=70, env=env)
            if r.returncode == 0:
                return True
            # 退出码 3 = 推送最终失败；其他非零 = 脚本崩溃，都要如实回报
            LOG.warning("飞书推送失败：exit=%s stderr=%s",
                        r.returncode, (r.stderr or b"").decode("utf-8", "replace")[-300:])
            return False
        finally:
            try:
                os.remove(path)
            except OSError:
                pass
    except Exception as exc:
        LOG.warning("飞书推送异常：%s: %s", exc.__class__.__name__, exc)
        return False


# 飞书卡片里展示的来源名；source 原值仍用于通道选择，不要改传入值
SOURCE_LABELS = {"telegram": "Tg", "qq": "QQ"}


def send_feedback(text, source="", key="", title="资源失效反馈 ⚠️", profile=None):
    """把 /f 的原话推给管理员，返回是否送达。

    source/key 只用于管理员定位会话，不回显到群里。
    title 是卡片标题（md 首行）；一键按钮反馈会换成「搜索无结果反馈」。
    """
    shown_source = SOURCE_LABELS.get(str(source).lower(), source)
    md = (
        f"{title}\n\n"
        f"来源：{shown_source or '未知平台'}\n"
        f"会话：{key or '未知会话'}\n"
        f"时间：{time.strftime('%Y-%m-%d %H:%M:%S')}\n\n"
        f"反馈内容：\n{text}\n"
    )
    return push_feishu(md, level="warn", profile=_profile_for(source, profile))


def send_no_result_feedback(keyword, source="", key="", profile=None):
    """搜索无结果时的一键反馈：带上「资源无效 / 资源错误」与刚才搜的关键词。"""
    text = f"搜索关键词：{keyword}\n用户反馈：资源无效 / 资源错误（搜索无结果）"
    return send_feedback(text, source=source, key=key,
                         title="搜索无结果反馈 ⚠️", profile=profile)
