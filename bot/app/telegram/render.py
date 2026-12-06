#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 handlers 产出的纯文本版式转成 Telegram 的 HTML。

为什么要单独一层：
  QQ 只能发纯文本，靠客户端自动识别裸链；Telegram 支持 HTML/Markdown 富文本，
  可以把「夸克网盘（提取码 xxxx）」这几个字做成可点击的超链接，正文里不再出现裸链。

约定：handlers 产出中立标记 [网盘名](URL)，这里只负责转成 Telegram HTML；
QQ 端把同一份标记渲染成裸链。两平台共享 handlers，不要各自改版式。
"""

import html
import re

# 行内写法的超链接：[机器人](https://t.me/xxx) —— 链接文字可以自定义，不像裸链那样只能显示网址
_MD_LINK = re.compile(r"\[(?P<label>[^\[\]\n]{1,60})\]\((?P<lurl>https?://[^\s()<>]+)\)")

# 一次扫完，行内链接优先，剩下的裸链接也接上
_INLINE_RE = re.compile(
    r"\[(?P<label>[^\[\]\n]{1,60})\]\((?P<lurl>https?://[^\s()<>]+)\)"
    r"|(?P<raw>https?://[^\s<>\u3000（）【】「」]+)"
)

def _a(url, label):
    return '<a href="%s">%s</a>' % (
        html.escape(url, quote=True),
        html.escape(label, quote=False),
    )


def _linkify(line):
    """把一行里的「[文字](网址)」和裸链接都转成 <a>，其余部分照常转义。"""
    out, pos = [], 0
    for m in _INLINE_RE.finditer(line):
        out.append(html.escape(line[pos:m.start()], quote=False))
        if m.group("lurl"):
            out.append(_a(m.group("lurl"), m.group("label")))
        else:
            out.append(_a(m.group("raw"), m.group("raw")))
        pos = m.end()
    out.append(html.escape(line[pos:], quote=False))
    return "".join(out)


def to_html(text):
    """纯文本 -> Telegram HTML：把 [文字](URL) 和裸链接转成 <a>，其余转义。"""
    return "\n".join(_linkify(line) for line in (text or "").split("\n"))


def to_plain(text):
    """兜底：HTML 被拒时发的原样文本。
    去掉制表符（改成一个空格，手机上更好读），行内链接还原成「文字（网址）」。"""
    t = _MD_LINK.sub(lambda m: "%s（%s）" % (m.group("label"), m.group("lurl")), text or "")
    return t.replace("\t", "  ")
