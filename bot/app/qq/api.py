#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QQ 官方 OpenAPI：access_token 与群消息发送（被动回复 / 主动推送共用一份）。

同一个接口 /v2/groups/{group_openid}/messages：
  - 带 msg_id（+ msg_seq）= 被动回复，60 分钟内有效；
  - 不带 msg_id = 主动消息，需要机器人在手机 QQ 资料页开启「允许主动发送」。

凭据只从环境变量读，不进仓库；换机走运行机本地 env 文件。
"""

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

TOKEN_URL = "https://api.bot.qq.com/app/getAppAccessToken"
SEND_URL = "https://api.bot.qq.com/v2/groups/{group_openid}/messages"
OPENER = urllib.request.build_opener()

_APP_ID = ""
_APP_SECRET = ""
_TOKEN = {"value": "", "exp": 0.0}
_TOKEN_LOCK = threading.Lock()

# 主动消息常见失败码：写清楚排查方向，避免只看到一串数字
_ERROR_HINTS = {
    40034105: "无主动消息权限：在手机 QQ 的机器人资料页打开「允许主动发送」，并确认机器人已上线",
    40034100: "主动消息超频控：每群 20/qpm、每群每天 1000 条，稍后再试",
    40034101: "机器人不在该群",
    40054003: "机器人不是该群成员",
    40054002: "机器人被禁言",
    40054016: "机器人已下线",
    40054007: "消息长度超限",
    40054010: "消息含不允许发送的 URL",
    40054005: "消息被去重（同一 msg_id + msg_seq 不重复计数，主动消息一般不会出现）",
    40034128: "被动回复超过有效时间或次数（60 分钟 / 每条最多 5 次回复）",
}


def configure(app_id, app_secret):
    """设置凭据并清掉旧 token；平台入口启动时调用一次。"""
    global _APP_ID, _APP_SECRET
    _APP_ID = app_id or ""
    _APP_SECRET = app_secret or ""
    with _TOKEN_LOCK:
        _TOKEN["value"] = ""
        _TOKEN["exp"] = 0.0


def get_access_token():
    """获取并缓存 access_token；提前 60 秒刷新。"""
    now = time.time()
    with _TOKEN_LOCK:
        if _TOKEN["value"] and now < _TOKEN["exp"] - 60:
            return _TOKEN["value"]
        body = json.dumps({"appId": _APP_ID, "clientSecret": _APP_SECRET}).encode("utf-8")
        req = urllib.request.Request(
            TOKEN_URL,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with OPENER.open(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
        except Exception as exc:
            raise RuntimeError("获取 access_token 失败：%s" % exc.__class__.__name__)
        if data.get("code") not in (None, 0) or not data.get("access_token"):
            raise RuntimeError("获取 access_token 失败：code=%s" % data.get("code"))
        try:
            expires = int(data.get("expires_in") or 7200)
        except (TypeError, ValueError):
            expires = 7200
        _TOKEN["value"] = data["access_token"]
        _TOKEN["exp"] = now + max(60, expires)
        return _TOKEN["value"]


def send_group_message(group_openid, content, log, msg_id=None, seq=None):
    """发一条群消息。返回 True/False；log 是平台入口传入的日志函数。

    msg_id 不传时是主动消息；传了则按被动回复处理（msg_id + msg_seq 唯一）。
    """
    if not group_openid or not content:
        return False
    try:
        token = get_access_token()
    except RuntimeError as exc:
        log("× token 失败：%s" % exc)
        return False
    payload = {"msg_type": 0, "content": content}
    if msg_id:
        payload["msg_id"] = msg_id
        payload["msg_seq"] = seq or 1
    url = SEND_URL.format(group_openid=urllib.parse.quote(group_openid, safe=""))
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "Authorization": "QQBot " + token,
        },
        method="POST",
    )
    try:
        with OPENER.open(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        code = data.get("code")
        if code not in (None, 0):
            hint = _ERROR_HINTS.get(code, "")
            log("× 发消息失败 code=%s%s" % (code, ("：" + hint) if hint else ""))
            return False
        return True
    except urllib.error.HTTPError as exc:
        log("× 发消息 HTTP %s" % exc.code)
    except Exception as exc:
        log("× 发消息异常 %s" % exc.__class__.__name__)
    return False
