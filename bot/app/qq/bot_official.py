#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QQ 官方机器人 Webhook 入口（无协议端、无长连接）。

链路：
  QQ 群消息 -> 平台 HTTPS 回调 /qq/webhook -> 验签 -> handlers.handle()
            -> 官方 OpenAPI 被动回复群消息

凭据只从环境变量读，不进仓库：
  QQ_APP_ID / QQ_APP_SECRET / QQ_BOT_LISTEN_HOST / QQ_BOT_LISTEN_PORT

Python 依赖：cryptography 的 Ed25519 实现（VPS 用 apt 安装 python3-cryptography）。
不手写加密实现，不打印 AppSecret。
"""

import json
import os
import re
import sys
import time
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # bot/app/
ROOT = os.path.dirname(APP_DIR)                                          # bot/
sys.path.insert(0, APP_DIR)

try:
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
except ImportError as exc:
    raise SystemExit(
        "缺少 Ed25519 依赖：请在 VPS 执行 sudo apt install -y python3-cryptography（%s）" % exc
    )

from core import handlers                       # noqa: E402
from core.config import load_raw, section_view  # noqa: E402
from core.runtime import Logger, RateControl    # noqa: E402
from qq import render as qq_render              # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

LOG_DIR = os.path.join(ROOT, "logs")
log = Logger(LOG_DIR, time.strftime("qq-official-%Y-%m-%d.log"), tag="[QQ]")

APP_ID = os.environ.get("QQ_APP_ID", "").strip()
APP_SECRET = os.environ.get("QQ_APP_SECRET", "").strip()
LISTEN_HOST = os.environ.get("QQ_BOT_LISTEN_HOST", "127.0.0.1").strip() or "127.0.0.1"
try:
    LISTEN_PORT = int(os.environ.get("QQ_BOT_LISTEN_PORT", "6710"))
except ValueError:
    LISTEN_PORT = 6710

TOKEN_URL = "https://api.bot.qq.com/app/getAppAccessToken"
SEND_URL = "https://api.bot.qq.com/v2/groups/{group_openid}/messages"
OPENER = urllib.request.build_opener()
RATE = RateControl()

_MENTION_PREFIX = re.compile(r"^\s*(?:<@[^>]+>|@\S+)\s*")
_PRIVATE_KEY = None
_PUBLIC_KEY = None
_TOKEN = {"value": "", "exp": 0.0}
_TOKEN_LOCK = threading.Lock()
_CFG = {}
QQ_CFG = {}


def derive_keys(secret):
    """按官方算法从 AppSecret 派生 32 字节 seed，再生成 Ed25519 密钥对。"""
    if not secret:
        raise ValueError("AppSecret 为空")
    seed = secret.encode("utf-8")
    while len(seed) < 32:
        seed += seed
    seed = seed[:32]
    private = Ed25519PrivateKey.from_private_bytes(seed)
    return private, private.public_key()


def verify_signature(raw_body, headers):
    """业务回调验签：X-Signature-Timestamp + 原始 body。"""
    sig_hex = (headers.get("X-Signature-Ed25519") or "").strip()
    ts = (headers.get("X-Signature-Timestamp") or "").strip()
    if not sig_hex or not ts:
        return False
    try:
        sig = bytes.fromhex(sig_hex)
    except ValueError:
        return False
    if len(sig) != 64:
        return False
    try:
        _PUBLIC_KEY.verify(sig, ts.encode("utf-8") + raw_body)
        return True
    except (InvalidSignature, ValueError):
        return False


def validation_response(payload):
    """op:13：对 event_ts + plain_token 签名并返回。"""
    d = payload.get("d") or {}
    plain = str(d.get("plain_token") or "")
    ts = str(d.get("event_ts") or "")
    if not plain or not ts:
        return None
    sig = _PRIVATE_KEY.sign((ts + plain).encode("utf-8")).hex()
    return {"plain_token": plain, "signature": sig}


def get_access_token():
    """获取并缓存 access_token；提前 60 秒刷新。"""
    now = time.time()
    with _TOKEN_LOCK:
        if _TOKEN["value"] and now < _TOKEN["exp"] - 60:
            return _TOKEN["value"]
        body = json.dumps({"appId": APP_ID, "clientSecret": APP_SECRET}).encode("utf-8")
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


def send_group_message(group_openid, content, msg_id, seq):
    """被动回复群消息；msg_id + msg_seq 唯一，避免重复发送。"""
    if not group_openid or not msg_id or not content:
        return
    token = get_access_token()
    payload = {
        "msg_type": 0,
        "content": content,
        "msg_id": msg_id,
        "msg_seq": seq,
    }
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
        if data.get("code") not in (None, 0):
            log("× 回消息失败 code=%s" % data.get("code"))
    except urllib.error.HTTPError as exc:
        log("× 回消息 HTTP %s" % exc.code)
    except Exception as exc:
        log("× 回消息异常 %s" % exc.__class__.__name__)


def qq_tail():
    site_url = str(QQ_CFG.get("site_url") or "https://www.wodewangpan.top").rstrip("/")
    return ["", "更多资源访问：" + site_url, handlers.TAIL_HELP]


def allowed_command(text):
    """只处理白名单指令；普通聊天不回，未知斜杠指令静默。"""
    t = (text or "").strip()
    if not t:
        return False
    cmd, _ = handlers.parse(t)
    if cmd == "unknown":
        return False
    return True


def handle_event(payload):
    d = payload.get("d") or {}
    event = payload.get("t") or ""
    msg_id = str(d.get("id") or "")
    seq = int(d.get("msg_seq") or 1)
    group_openid = str(d.get("group_openid") or "")
    author = d.get("author") or {}
    member_openid = str(author.get("member_openid") or "")
    log("收到事件 %s msg=%s" % (event or "(无事件名)", msg_id[:24]))

    if RATE.dup("%s:%s" % (msg_id, seq), window=600):
        log("忽略：重复事件 %s" % msg_id[:24])
        return
    key = "%s:%s" % (group_openid, member_openid)
    if RATE.too_fast(key, QQ_CFG.get("cooldown_seconds", 3)):
        log("忽略：用户冷却中")
        return
    if RATE.over_rate(QQ_CFG.get("global_rate_per_minute", 20)):
        log("忽略：全局限流")
        return

    content = _MENTION_PREFIX.sub("", str(d.get("content") or "")).strip()
    log("内容：%s" % content[:60])
    # 全量消息模式会把普通聊天也推过来：只认斜杠指令；裸关键词走 @ 事件。
    if event == "GROUP_MESSAGE_CREATE" and not content.startswith(("/", "／")):
        log("忽略：全量消息非斜杠指令")
        return
    if not allowed_command(content):
        log("忽略：非白名单指令")
        return

    page = int(QQ_CFG.get("page_size", 3) or 3)
    try:
        replies = handlers.handle(
            content,
            QQ_CFG,
            key=key,
            page=page,
            tail=qq_tail(),
            platform="qq",
        )
    except Exception as exc:
        log("× handlers 异常 %s" % exc.__class__.__name__)
        return

    log("准备回复 %d 条" % len(replies))
    n = 0
    for text in replies:
        plain = qq_render.to_plain(text)
        for chunk in qq_render.split_by_bytes(plain):
            n += 1
            send_group_message(group_openid, chunk, msg_id, n)
    log("已回复 %d 条" % n)


class WebhookHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send(self, status, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"status": "ok"})
        else:
            self._send(404, {"status": "not found"})

    def do_POST(self):
        if self.path != "/qq/webhook":
            self._send(404, {"status": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length > 0 else b""
        if not verify_signature(raw, self.headers):
            log("× 验签失败，来源 %s" % self.address_string())
            self._send(401, {"status": "invalid signature"})
            return
        try:
            payload = json.loads(raw.decode("utf-8", "replace"))
        except ValueError:
            self._send(400, {"status": "invalid json"})
            return

        op = payload.get("op")
        if op == 13:
            resp = validation_response(payload)
            if resp is None:
                self._send(400, {"status": "invalid validation"})
            else:
                self._send(200, resp)
            return
        if op == 0:
            try:
                handle_event(payload)
            except Exception as exc:
                log("× 事件处理异常 %s" % exc.__class__.__name__)
            self._send(200, {"status": "ok"})
            return
        self._send(200, {"status": "ignored"})

    def log_message(self, fmt, *args):
        log("%s - %s" % (self.address_string(), fmt % args))


def main():
    global _PRIVATE_KEY, _PUBLIC_KEY, _CFG, QQ_CFG
    if not APP_ID or not APP_SECRET:
        raise SystemExit("缺少 QQ_APP_ID / QQ_APP_SECRET 环境变量")
    _PRIVATE_KEY, _PUBLIC_KEY = derive_keys(APP_SECRET)
    _CFG = load_raw(ROOT)
    QQ_CFG = section_view(_CFG, "qq_official")
    QQ_CFG.setdefault("site_url", "https://www.wodewangpan.top")
    server = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), WebhookHandler)
    log("QQ 官方 Webhook 启动：%s:%s" % (LISTEN_HOST, LISTEN_PORT))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
