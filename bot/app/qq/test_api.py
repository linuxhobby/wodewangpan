#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QQ 群消息请求体自检（不需要网络 / 凭据）。

运行：python3 -m unittest discover -s bot/app/qq -p 'test_*.py' -v
重点验证主动消息不带 msg_id / msg_seq，被动回复仍带；两者共用同一实现。
"""

import json
import os
import sys
import unittest
from unittest.mock import patch

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, APP_DIR)

from core import handlers      # noqa: E402
from qq import api as qq_api  # noqa: E402


class _Resp:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self):
        return b'{"id":"msg-1"}'


class _Opener:
    def __init__(self):
        self.req = None

    def open(self, req, timeout=None):
        self.req = req
        return _Resp()


class SendGroupMessageTest(unittest.TestCase):
    def setUp(self):
        qq_api.configure("app-id", "app-secret")
        self.opener = _Opener()
        self.logs = []
        self.patches = [
            patch.object(qq_api, "get_access_token", return_value="token"),
            patch.object(qq_api, "OPENER", self.opener),
        ]
        for p in self.patches:
            p.start()
        self.addCleanup(self._stop_patches)

    def _stop_patches(self):
        for p in self.patches:
            p.stop()

    def _body(self):
        return json.loads(self.opener.req.data.decode("utf-8"))

    def test_proactive_has_no_msg_id(self):
        self.assertTrue(qq_api.send_group_message("group-1", "定时推送内容", self.logs.append))
        self.assertEqual(self._body(), {"msg_type": 0, "content": "定时推送内容"})
        self.assertEqual(self.logs, [])

    def test_passive_keeps_msg_id_and_seq(self):
        self.assertTrue(qq_api.send_group_message(
            "group-1", "回复内容", self.logs.append, msg_id="M-1", seq=2))
        body = self._body()
        self.assertEqual(body["msg_type"], 0)
        self.assertEqual(body["content"], "回复内容")
        self.assertEqual(body["msg_id"], "M-1")
        self.assertEqual(body["msg_seq"], 2)

    def test_api_error_is_logged(self):
        class ErrResp(_Resp):
            def read(self):
                return b'{"code":40034105}'

        self.opener.open = lambda req, timeout=None: ErrResp()
        self.assertFalse(qq_api.send_group_message("group-1", "内容", self.logs.append))
        self.assertTrue(any("40034105" in line and "允许主动发送" in line for line in self.logs))


class YesterdayDigestTest(unittest.TestCase):
    def test_empty_day_is_skipped(self):
        with patch.object(handlers.sc, "load_index",
                          return_value=[{"id": "a", "title": "A", "added": "2026-12-05"}]), \
                patch.object(handlers, "_fetch_many", return_value=[[]]):
            out = handlers.digest_for_added_date("https://www.wodewangpan.top", "2026-12-06")
        self.assertEqual(out, [])

    def test_day_with_items_uses_query_layout(self):
        item = {"id": "a", "title": "测试资源", "date": "2017-01-01",
                "added": "2026-12-06", "href": "/movie/a/"}
        with patch.object(handlers.sc, "load_index", return_value=[item]), \
                patch.object(handlers, "_fetch_many",
                             return_value=[[{"name": "夸克", "url": "https://pan.quark.cn/s/abc"}]]):
            out = handlers.digest_for_added_date(
                "https://www.wodewangpan.top", "2026-12-06", tail=["尾部"])
        self.assertEqual(len(out), 1)
        self.assertIn("🆕 最新上线资源", out[0])
        self.assertNotIn("🔍 搜索结果", out[0])
        self.assertIn("测试资源", out[0])
        self.assertIn("尾部", out[0])

    def test_uses_added_not_content_date(self):
        items = [
            {"id": "old-content", "title": "昨天入库的老片", "date": "2017-03-23",
             "added": "2026-12-07", "href": "/movie/old/"},
            {"id": "new-content", "title": "内容是昨天但早就入库", "date": "2026-12-07",
             "added": "2026-12-01", "href": "/movie/new/"},
        ]
        with patch.object(handlers.sc, "load_index", return_value=items), \
                patch.object(handlers, "_fetch_many", return_value=[[], []]):
            out = handlers.digest_for_added_date("https://www.wodewangpan.top", "2026-12-07")
        self.assertEqual(len(out), 1)
        self.assertIn("昨天入库的老片", out[0])
        self.assertNotIn("内容是昨天但早就入库", out[0])

    def test_search_head_is_unchanged(self):
        body = handlers._fmt_body([{"id": "a", "title": "测试资源"}], [[]])
        self.assertTrue(body.startswith("🔍 搜索结果\n"))

    def test_limit_keeps_only_first_item(self):
        items = [
            {"id": "a", "title": "资源甲", "added": "2026-12-06", "href": "/movie/a/"},
            {"id": "b", "title": "资源乙", "added": "2026-12-06", "href": "/movie/b/"},
        ]
        with patch.object(handlers.sc, "load_index", return_value=items), \
                patch.object(handlers, "_fetch_many", return_value=[[]]):
            out = handlers.digest_for_added_date("https://www.wodewangpan.top", "2026-12-06", n=1)
        self.assertEqual(len(out), 1)
        self.assertIn("资源甲", out[0])
        self.assertNotIn("资源乙", out[0])

    def test_default_has_no_ten_item_cap(self):
        items = [{"id": "n%02d" % i, "title": "资源%02d" % i,
                  "added": "2026-12-06", "href": "/movie/n%02d/" % i} for i in range(12)]
        with patch.object(handlers.sc, "load_index", return_value=items), \
                patch.object(handlers, "_fetch_many", return_value=[[] for _ in items]):
            out = handlers.digest_for_added_date("https://www.wodewangpan.top", "2026-12-06")
        self.assertEqual("".join(out).count("• "), 12)


class NoteLayoutTest(unittest.TestCase):
    def test_note_has_blank_line_above(self):
        out = handlers._assemble("🔍 搜索结果\n• 资源", note="命中 1 条，已全部显示", tail=["尾部"])
        self.assertEqual(out, ["🔍 搜索结果\n• 资源\n\n命中 1 条，已全部显示\n尾部"])

    def test_no_note_keeps_single_newline(self):
        out = handlers._assemble("🔍 搜索结果\n• 资源", tail=["尾部"])
        self.assertEqual(out, ["🔍 搜索结果\n• 资源\n尾部"])


if __name__ == "__main__":
    unittest.main()
