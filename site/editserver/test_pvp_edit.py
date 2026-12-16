"""Unit tests for the on-page edit server."""
from __future__ import annotations

from http.client import HTTPConnection
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

SERVER_DIR = Path(__file__).resolve().parent
REPO_ROOT = SERVER_DIR.parent.parent
sys.path.insert(0, str(SERVER_DIR))

import pvp_edit


class SanitizerTests(unittest.TestCase):
    def test_drops_script_and_event_handlers(self) -> None:
        raw = '<img src=x onerror="alert(1)"><span onclick="evil()" class="fade">Hello</span><script>alert(1)</script>'
        self.assertEqual(pvp_edit.sanitize_html(raw, "static"), '<span class="fade">Hello</span>')

    def test_drops_javascript_href_keeps_safe_hrefs(self) -> None:
        raw = (
            '<a href="javascript:alert(1)" onclick="bad()">bad</a> '
            '<a href="https://example.com" target="_blank">good</a> '
            '<a href="mailto:a@example.com">mail</a> '
            '<a href="#method">anchor</a>'
        )
        self.assertEqual(
            pvp_edit.sanitize_html(raw, "static"),
            '<a>bad</a> <a href="https://example.com">good</a> '
            '<a href="mailto:a@example.com">mail</a> <a href="#method">anchor</a>',
        )

    def test_unwraps_unknown_tags_and_drops_forbidden_content_tags(self) -> None:
        raw = "<div><p>Keep <b>bold</b></p><svg><text>drop</text></svg><iframe>x</iframe><style>body{}</style></div>"
        self.assertEqual(pvp_edit.sanitize_html(raw, "static"), "Keep <b>bold</b>")

    def test_data_mode_allows_only_i_and_converts_entities(self) -> None:
        raw = '<b>Bold</b> <i>Avatar</i> &amp; &lt;2&gt;\u00a0end'
        sanitized = pvp_edit.sanitize_html(raw, "data")
        self.assertEqual(sanitized, "Bold <i>Avatar</i> &amp; &lt;2&gt; end")
        self.assertEqual(pvp_edit.sanitized_to_data_text(sanitized), "Bold <i>Avatar</i> & <2> end")

    def test_span_class_validation(self) -> None:
        raw = '<span class="ok-1 2">a</span><span class="BAD_CLASS!">b</span>'
        self.assertEqual(pvp_edit.sanitize_html(raw, "static"), '<span class="ok-1 2">a</span><span>b</span>')


class ReplacementTests(unittest.TestCase):
    def test_static_nested_spans_inline_i_and_attr_text_trap(self) -> None:
        html_doc = (
            '<a href="#head.s1" title=\'data-ck="head.s1"\' data-ck="head.a1">Link</a>\n'
            '<span class="outer" data-ck="head.s1">  Before <span class="inner">mid <span>deep</span></span> <i>tail</i>  </span>\n'
        )
        updated, changed, conflict = pvp_edit.replace_static_key(
            html_doc,
            "head.s1",
            "Before <span class=\"inner\">mid <span>deep</span></span> <i>tail</i>",
            'Updated <span class="inner">text</span> <i>here</i>',
        )
        self.assertIsNone(conflict)
        self.assertTrue(changed)
        self.assertIn(
            '<span class="outer" data-ck="head.s1">  Updated <span class="inner">text</span> <i>here</i>  </span>',
            updated,
        )
        self.assertIn('href="#head.s1"', updated)

    def test_static_conflict_and_unknown_key(self) -> None:
        html_doc = '<p data-ck="calc.p1">Current text</p>'
        _, changed, conflict = pvp_edit.replace_static_key(html_doc, "calc.p1", "Stale text", "New text")
        self.assertFalse(changed)
        self.assertIsNotNone(conflict)

        _, changed2, conflict2 = pvp_edit.replace_static_key(html_doc, "calc.missing", "x", "y")
        self.assertFalse(changed2)
        self.assertEqual(conflict2, "unknown key")

    def test_data_replacement_with_escaped_quotes_non_unique_and_non_string(self) -> None:
        data_obj = {
            "scenes": [
                {"title": 'Say "hi"', "seconds": 5, "body": ["Dup", "Unique"]},
                {"title": "Other", "seconds": 10, "body": ["Dup"]},
            ]
        }
        data_js = (
            'const DATA = {\n'
            '  scenes: [\n'
            '    { title: "Say \\"hi\\"", seconds: 5, body: ["Dup", "Unique"] },\n'
            '    { title: "Other", seconds: 10, body: ["Dup"] },\n'
            '  ]\n'
            '};\n'
        )
        updated, changed, conflict = pvp_edit.replace_data_key(
            data_js, data_obj, "data:scenes.0.title", 'Say "hi"', 'Say "hello" <i>now</i>'
        )
        self.assertIsNone(conflict)
        self.assertTrue(changed)
        self.assertIn('"Say \\"hello\\" <i>now</i>"', updated)

        _, changed_dup, conflict_dup = pvp_edit.replace_data_key(
            data_js, data_obj, "data:scenes.0.body.0", "Dup", "Changed"
        )
        self.assertFalse(changed_dup)
        self.assertEqual(conflict_dup, "not unique in data.js")

        _, changed_num, conflict_num = pvp_edit.replace_data_key(
            data_js, data_obj, "data:scenes.0.seconds", "5", "6"
        )
        self.assertFalse(changed_num)
        self.assertEqual(conflict_num, "unknown data key")


class HttpAndSaveTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        tmp_path = Path(self.tmp.name)
        self.repo = tmp_path / "repo"
        self.docroot = tmp_path / "docroot"
        self.docroot.mkdir()

        subprocess.run(["git", "clone", str(REPO_ROOT), str(self.repo)], check=True, capture_output=True)
        self.ctx = pvp_edit.EditContext(
            repo=self.repo,
            docroot=self.docroot,
            allowed_origins={"https://pvp.logira.co"},
            author="Adam Dachis <327643+adachis@users.noreply.github.com>",
            dev=False,
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), pvp_edit.make_handler(self.ctx))
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)

    def _stop_server(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def _request(self, method: str, path: str, headers: dict[str, str], body: bytes | None = None) -> tuple[int, dict[str, str], bytes]:
        conn = HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request(method, path, body=body, headers=headers)
        resp = conn.getresponse()
        data = resp.read()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        conn.close()
        return resp.status, resp_headers, data

    def test_preflight_origin_and_content_type_checks(self) -> None:
        status, hdrs, _ = self._request("OPTIONS", "/save", {"Origin": "https://pvp.logira.co"})
        self.assertEqual(status, 204)
        self.assertEqual(hdrs.get("access-control-allow-origin"), "https://pvp.logira.co")
        self.assertEqual(hdrs.get("vary"), "Origin")
        self.assertEqual(hdrs.get("access-control-allow-methods"), "GET, POST, OPTIONS")
        self.assertEqual(hdrs.get("access-control-allow-headers"), "content-type")
        self.assertEqual(hdrs.get("access-control-allow-private-network"), "true")
        self.assertEqual(hdrs.get("access-control-max-age"), "600")

        # Missing Origin rejected with 403.
        status_no_orig, _, _ = self._request(
            "POST", "/save", {"Content-Type": "application/json"}, b'{"edits":[]}'
        )
        self.assertEqual(status_no_orig, 403)

        # Disallowed Origin rejected with 403.
        status_bad_orig, _, _ = self._request(
            "POST",
            "/save",
            {"Origin": "https://evil.example", "Content-Type": "application/json"},
            b'{"edits":[]}',
        )
        self.assertEqual(status_bad_orig, 403)

        # Wrong Content-Type rejected with 415.
        status_ct, hdrs_ct, _ = self._request(
            "POST",
            "/save",
            {"Origin": "https://pvp.logira.co", "Content-Type": "text/plain"},
            b'{"edits":[]}',
        )
        self.assertEqual(status_ct, 415)
        self.assertEqual(hdrs_ct.get("access-control-allow-origin"), "https://pvp.logira.co")

    def test_ping_and_full_save_builds_deploys_and_commits(self) -> None:
        status_p, hdrs_p, body_p = self._request("GET", "/ping", {"Origin": "https://pvp.logira.co"})
        self.assertEqual(status_p, 200)
        self.assertEqual(hdrs_p.get("access-control-allow-origin"), "https://pvp.logira.co")
        ping_json = json.loads(body_p.decode("utf-8"))
        self.assertTrue(ping_json["ok"])
        self.assertEqual(ping_json["name"], "pvp-edit")
        self.assertTrue(ping_json["head"])

        before_head = ping_json["head"]
        payload = {
            "edits": [
                {
                    "key": "foot.span2",
                    "before": "Research as of September 25, 2026.  These are estimates, not disclosures.",
                    "html": "Research as of September 25, 2026.  Updated footer note.",
                },
                {
                    "key": "data:scenes.0.title",
                    "before": "Bus explosion",
                    "html": "Bus explosion test",
                },
                {
                    "key": "calculator.p1",
                    "before": "Wrong stale text",
                    "html": "Should conflict",
                },
            ]
        }
        status_s, _, body_s = self._request(
            "POST",
            "/save",
            {"Origin": "https://pvp.logira.co", "Content-Type": "application/json"},
            json.dumps(payload).encode("utf-8"),
        )
        self.assertEqual(status_s, 200)
        res = json.loads(body_s.decode("utf-8"))
        self.assertTrue(res["ok"])
        self.assertEqual(res["applied"], ["foot.span2", "data:scenes.0.title"])
        self.assertEqual(len(res["conflicts"]), 1)
        self.assertEqual(res["conflicts"][0]["key"], "calculator.p1")
        self.assertTrue(res["commit"])
        self.assertNotEqual(res["commit"], before_head)

        deployed = (self.docroot / "index.html").read_text(encoding="utf-8")
        self.assertIn("<title>Prompt vs. Production</title>", deployed)
        self.assertIn("Updated footer note.", deployed)
        self.assertIn("Bus explosion test", deployed)

        log = subprocess.run(
            ["git", "log", "-1", "--format=%an <%ae>|%cn <%ce>|%B"],
            cwd=self.repo,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        self.assertIn("Adam Dachis <327643+adachis@users.noreply.github.com>|Adam Dachis <327643+adachis@users.noreply.github.com>|", log)
        self.assertIn("Edit site copy on the page\n\nfoot.span2\ndata:scenes.0.title", log)

        dirty = subprocess.run(
            ["git", "status", "--porcelain", "--untracked-files=no"],
            cwd=self.repo,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        self.assertEqual(dirty, "", "a page save must leave the checkout clean")


if __name__ == "__main__":
    unittest.main()
