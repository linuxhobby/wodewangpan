#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QQ 群文本渲染：把共享层的中立链接标记转成带网盘名的明文链接。

handlers.py 产出：
    • 资源标题 · [夸克网盘](https://pan.quark.cn/s/xxx) · [百度网盘](https://pan.baidu.com/s/xxx)

QQ 群目标版式：
    • 资源标题
    夸克：https://pan.quark.cn/s/xxx
    百度：https://pan.baidu.com/s/xxx

不做任何站点查询，只做文本变换与按字节拆条。
"""

import re

_MARKDOWN_LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)]+)\)")
_SEP = " · "


def to_plain(text):
    """把 [名称](URL) 展开为「名称：URL」；资源条目的标题与链接拆成两行。"""
    lines = []
    for raw in (text or "").splitlines():
        line = _MARKDOWN_LINK.sub(
            lambda m: "%s：%s" % (m.group(1).replace("网盘", "", 1), m.group(2)), raw
        )
        if line.startswith("• ") and _SEP in line:
            parts = [p.strip() for p in line.split(_SEP)]
            head, rest = parts[0], [p for p in parts[1:] if p]
            lines.append(head)
            lines.extend(rest)
        else:
            lines.append(line)
    return "\n".join(lines)


def split_by_bytes(text, limit=1800):
    """按 UTF-8 字节拆条，QQ 单条约 2000 字节，留余量。

    优先按行拆；单行超限才按字符硬切，尽量不把中文截成乱码。
    """
    out, buf = [], ""
    for line in (text or "").split("\n"):
        cand = line if not buf else buf + "\n" + line
        if len(cand.encode("utf-8")) > limit and buf:
            out.append(buf)
            buf = line
        else:
            buf = cand
    if buf:
        out.append(buf)

    final = []
    for chunk in out:
        while len(chunk.encode("utf-8")) > limit:
            cut = limit
            while cut > 0 and len(chunk[:cut].encode("utf-8")) > limit:
                cut -= 1
            if cut <= 0:
                break
            final.append(chunk[:cut])
            chunk = chunk[cut:]
        if chunk:
            final.append(chunk)
    return final or [""]
