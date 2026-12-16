"""Local edit server for Prompt vs. Production on-page copy editing."""
from __future__ import annotations

import argparse
import fcntl
import html
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any
from urllib.parse import urlsplit

MAX_BODY_BYTES = 256 * 1024
MAX_EDITS = 500
DEFAULT_ORIGIN = "https://pvp.logira.co"
DEFAULT_AUTHOR = "Adam Dachis <327643+adachis@users.noreply.github.com>"

STATIC_ALLOWED_TAGS = frozenset({"i", "em", "b", "strong", "small", "sup", "sub", "br", "a", "span"})
DATA_ALLOWED_TAGS = frozenset({"i"})
DROP_CONTENT_TAGS = frozenset({"script", "style", "iframe", "object", "embed", "svg", "math", "template"})
VOID_TAGS = frozenset({
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
    "param", "source", "track", "wbr",
})
DEV_ORIGIN_RE = re.compile(r"^http://(?:127\.0\.0\.1|localhost)(?::\d+)?$")
CLASS_RE = re.compile(r"^[a-z0-9 -]+$")


def is_origin_allowed(origin: str | None, allowed_origins: set[str], dev: bool) -> bool:
    """Return True if Origin is allowed by exact match or --dev local patterns."""
    if not origin:
        return False
    if origin in allowed_origins:
        return True
    if dev and DEV_ORIGIN_RE.match(origin):
        return True
    return False


def _is_safe_href(raw: str) -> str | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    compact = re.sub(r"[\x00-\x20]+", "", cleaned).lower()
    if compact.startswith(("http://", "https://", "mailto:")) or cleaned.startswith("#"):
        return cleaned
    return None


class _Sanitizer(HTMLParser):
    def __init__(self, allowed_tags: frozenset[str]) -> None:
        super().__init__(convert_charrefs=True)
        self.allowed_tags = allowed_tags
        self.out: list[str] = []
        self.drop_stack: list[str] = []
        self.emit_stack: list[str] = []

    def _format_attrs(self, tag: str, attrs: list[tuple[str, str | None]]) -> str:
        if tag == "a":
            for k, v in attrs:
                if k.lower() == "href" and v is not None:
                    safe = _is_safe_href(v)
                    if safe is not None:
                        return f' href="{html.escape(safe, quote=True)}"'
            return ""
        if tag == "span":
            for k, v in attrs:
                if k.lower() == "class" and v is not None:
                    cls = v.strip()
                    if cls and CLASS_RE.fullmatch(cls):
                        return f' class="{html.escape(cls, quote=True)}"'
            return ""
        return ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if self.drop_stack:
            if lower in DROP_CONTENT_TAGS and lower not in VOID_TAGS:
                self.drop_stack.append(lower)
            return
        if lower in DROP_CONTENT_TAGS:
            if lower not in VOID_TAGS:
                self.drop_stack.append(lower)
            return
        if lower in self.allowed_tags:
            attr_str = self._format_attrs(lower, attrs)
            self.out.append(f"<{lower}{attr_str}>")
            if lower not in VOID_TAGS:
                self.emit_stack.append(lower)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if self.drop_stack or lower in DROP_CONTENT_TAGS:
            return
        if lower in self.allowed_tags:
            attr_str = self._format_attrs(lower, attrs)
            self.out.append(f"<{lower}{attr_str}>")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if self.drop_stack:
            for i in range(len(self.drop_stack) - 1, -1, -1):
                if self.drop_stack[i] == lower:
                    del self.drop_stack[i:]
                    break
            return
        if lower in VOID_TAGS:
            return
        for i in range(len(self.emit_stack) - 1, -1, -1):
            if self.emit_stack[i] == lower:
                while len(self.emit_stack) > i:
                    open_tag = self.emit_stack.pop()
                    self.out.append(f"</{open_tag}>")
                break

    def handle_data(self, data: str) -> None:
        if self.drop_stack:
            return
        cleaned = data.replace("\u00a0", " ")
        self.out.append(html.escape(cleaned, quote=False))

    def result(self) -> str:
        while self.emit_stack:
            self.out.append(f"</{self.emit_stack.pop()}>")
        return "".join(self.out)


def sanitize_html(raw_html: str, mode: str) -> str:
    """Sanitize HTML for static or data copy blocks."""
    allowed = STATIC_ALLOWED_TAGS if mode == "static" else DATA_ALLOWED_TAGS
    parser = _Sanitizer(allowed)
    parser.feed(raw_html)
    parser.close()
    return parser.result()


def sanitized_to_data_text(sanitized_html: str) -> str:
    """Convert sanitized data-mode HTML to data.js string form (literal <i>/</i>, decoded entities)."""
    parts = re.split(r"(<i>|</i>)", sanitized_html)
    return "".join(part if part in ("<i>", "</i>") else html.unescape(part) for part in parts)


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def normalize_for_compare(raw: str) -> str:
    """Strip tags, decode entities, turn U+00A0 into space, collapse whitespace, and trim."""
    parser = _TextExtractor()
    parser.feed(raw)
    parser.close()
    text = "".join(parser.parts).replace("\u00a0", " ")
    return re.sub(r"\s+", " ", text).strip()


class _StaticLocator(HTMLParser):
    def __init__(self, html_text: str, target_key: str) -> None:
        super().__init__(convert_charrefs=False)
        self.html_text = html_text
        self.target_key = target_key
        self.line_starts: list[int] = [0]
        for line in html_text.splitlines(keepends=True):
            self.line_starts.append(self.line_starts[-1] + len(line))
        self.matches: list[tuple[int, int, str]] = []
        self.tracking = False
        self.track_tag = ""
        self.depth = 0
        self.end_tag_start: int | None = None

    def _offset(self, lineno: int, col: int) -> int:
        return self.line_starts[lineno - 1] + col

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        lineno, col = self.getpos()
        start_idx = self._offset(lineno, col)
        raw = self.get_starttag_text() or ""
        tag_end_idx = start_idx + len(raw)

        if self.tracking and lower == self.track_tag and lower not in VOID_TAGS:
            self.depth += 1

        for name, val in attrs:
            if name == "data-ck" and val == self.target_key:
                self.matches.append((start_idx, tag_end_idx, lower))
                if len(self.matches) == 1 and lower not in VOID_TAGS:
                    self.tracking = True
                    self.track_tag = lower
                    self.depth = 1

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lineno, col = self.getpos()
        start_idx = self._offset(lineno, col)
        raw = self.get_starttag_text() or ""
        tag_end_idx = start_idx + len(raw)
        for name, val in attrs:
            if name == "data-ck" and val == self.target_key:
                self.matches.append((start_idx, tag_end_idx, tag.lower()))

    def handle_endtag(self, tag: str) -> None:
        if not self.tracking:
            return
        lower = tag.lower()
        if lower == self.track_tag:
            self.depth -= 1
            if self.depth == 0:
                lineno, col = self.getpos()
                self.end_tag_start = self._offset(lineno, col)
                self.tracking = False


def replace_static_key(
    index_html: str, key: str, before: str, raw_html: str
) -> tuple[str, bool, str | None]:
    """Apply a static key edit to index.html.

    Returns (new_index_html, changed, conflict_reason).
    """
    locator = _StaticLocator(index_html, key)
    locator.feed(index_html)
    locator.close()

    if len(locator.matches) == 0:
        return index_html, False, "unknown key"
    if len(locator.matches) > 1:
        return index_html, False, "duplicate key in index.html"
    _, tag_end_idx, tag_name = locator.matches[0]
    if tag_name in VOID_TAGS or locator.end_tag_start is None:
        return index_html, False, "malformed element in index.html"

    inner_raw = index_html[tag_end_idx:locator.end_tag_start]
    if normalize_for_compare(before) != normalize_for_compare(inner_raw):
        return index_html, False, "text changed since page loaded"

    sanitized = sanitize_html(raw_html, "static").strip()
    if inner_raw.strip() == "":
        lead = ""
        trail = ""
    else:
        lead_match = re.match(r"^\s*", inner_raw)
        trail_match = re.search(r"\s*$", inner_raw)
        lead = lead_match.group(0) if lead_match else ""
        trail = trail_match.group(0) if trail_match else ""
    replacement = f"{lead}{sanitized}{trail}"
    if replacement == inner_raw:
        return index_html, False, None

    updated = index_html[:tag_end_idx] + replacement + index_html[locator.end_tag_start:]
    return updated, True, None


def load_data_object(data_js_path: Path) -> dict[str, Any]:
    """Load DATA from site/src/data.js via Node."""
    proc = subprocess.run(
        [
            "node",
            "-e",
            "const D=require(process.argv[1]); console.log(JSON.stringify(D));",
            str(data_js_path.resolve()),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def resolve_data_value(data: Any, path: str) -> str | None:
    """Walk dot/index path in DATA; return string or None if missing/non-string."""
    cur = data
    if not path:
        return None
    for seg in path.split("."):
        if isinstance(cur, list):
            if not seg.isdigit():
                return None
            idx = int(seg)
            if idx < 0 or idx >= len(cur):
                return None
            cur = cur[idx]
        elif isinstance(cur, dict):
            if seg not in cur:
                return None
            cur = cur[seg]
        else:
            return None
    return cur if isinstance(cur, str) else None


def replace_data_key(
    data_js_text: str, data_obj: dict[str, Any], key: str, before: str, raw_html: str
) -> tuple[str, bool, str | None]:
    """Apply a data: key edit to data.js.

    Returns (new_data_js_text, changed, conflict_reason).
    """
    path = key[5:]
    old_val = resolve_data_value(data_obj, path)
    if old_val is None:
        return data_js_text, False, "unknown data key"

    if normalize_for_compare(before) != normalize_for_compare(old_val):
        return data_js_text, False, "text changed since page loaded"

    sanitized = sanitize_html(raw_html, "data")
    new_val = sanitized_to_data_text(sanitized).strip()
    if new_val == old_val:
        return data_js_text, False, None

    old_encoded = json.dumps(old_val, ensure_ascii=False)
    count = data_js_text.count(old_encoded)
    if count != 1:
        return data_js_text, False, "not unique in data.js"

    new_encoded = json.dumps(new_val, ensure_ascii=False)
    updated = data_js_text.replace(old_encoded, new_encoded, 1)
    return updated, True, None


def _parse_author(author: str) -> tuple[str, str]:
    match = re.match(r"^(.*?)\s*<([^>]+)>$", author.strip())
    if not match:
        raise ValueError(f"Invalid --author format: {author!r}")
    return match.group(1).strip(), match.group(2).strip()


def _git(repo: Path, args: list[str], author: str | None = None) -> subprocess.CompletedProcess[str]:
    cmd = ["git"]
    if author:
        name, email = _parse_author(author)
        cmd.extend(["-c", f"user.name={name}", "-c", f"user.email={email}"])
    cmd.extend(args)
    return subprocess.run(cmd, cwd=repo, capture_output=True, text=True, check=True)


class EditContext:
    """Server configuration and save workflow."""

    def __init__(
        self,
        repo: Path,
        docroot: Path,
        allowed_origins: set[str],
        author: str,
        dev: bool,
    ) -> None:
        self.repo = repo.resolve()
        self.docroot = docroot.resolve()
        self.allowed_origins = allowed_origins
        self.author = author
        self.dev = dev
        _parse_author(author)

    def head_sha(self) -> str:
        proc = _git(self.repo, ["rev-parse", "--short", "HEAD"])
        return proc.stdout.strip()

    def save_edits(self, edits: list[dict[str, str]]) -> tuple[int, dict[str, Any], list[str]]:
        """Apply edits under exclusive lock.

        Returns (http_status, payload, applied_keys).
        """
        lock_path = self.repo / ".git" / "pvp-edit.lock"
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        with lock_path.open("a+", encoding="utf-8") as lock_file:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            try:
                return self._save_locked(edits)
            finally:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)

    def _save_locked(self, edits: list[dict[str, str]]) -> tuple[int, dict[str, Any], list[str]]:
        status_proc = _git(
            self.repo, ["status", "--porcelain", "--", "site/src/index.html", "site/src/data.js"]
        )
        if status_proc.stdout.strip():
            return (
                409,
                {"ok": False, "error": "The repository has uncommitted changes in site source files."},
                [],
            )

        index_path = self.repo / "site" / "src" / "index.html"
        data_path = self.repo / "site" / "src" / "data.js"
        index_text = index_path.read_text(encoding="utf-8")
        data_text = data_path.read_text(encoding="utf-8")
        try:
            data_obj = load_data_object(data_path)
        except Exception:
            return 500, {"ok": False, "error": "Could not load site data."}, []

        orig_index = index_text
        orig_data = data_text
        applied: list[str] = []
        conflicts: list[dict[str, str]] = []

        for item in edits:
            key = item["key"]
            before = item["before"]
            raw_html = item["html"]
            if key.startswith("data:"):
                new_data_text, changed, conflict = replace_data_key(
                    data_text, data_obj, key, before, raw_html
                )
                if conflict:
                    conflicts.append({"key": key, "reason": conflict})
                elif changed:
                    data_text = new_data_text
                    applied.append(key)
                    # Update cached in-memory string value for subsequent edits in same batch.
                    cur: Any = data_obj
                    parts = key[5:].split(".")
                    for seg in parts[:-1]:
                        cur = cur[int(seg)] if isinstance(cur, list) else cur[seg]
                    last = parts[-1]
                    new_val = sanitized_to_data_text(sanitize_html(raw_html, "data")).strip()
                    if isinstance(cur, list):
                        cur[int(last)] = new_val
                    else:
                        cur[last] = new_val
            else:
                new_index_text, changed, conflict = replace_static_key(
                    index_text, key, before, raw_html
                )
                if conflict:
                    conflicts.append({"key": key, "reason": conflict})
                elif changed:
                    index_text = new_index_text
                    applied.append(key)

        if not applied:
            return 200, {"ok": True, "applied": [], "conflicts": conflicts, "commit": None}, []

        tmp_deploy = self.docroot / ".index.html.new"
        try:
            if index_text != orig_index:
                index_path.write_text(index_text, encoding="utf-8")
            if data_text != orig_data:
                data_path.write_text(data_text, encoding="utf-8")

            build_proc = subprocess.run(
                [sys.executable, "site/build.py"],
                cwd=self.repo,
                capture_output=True,
                text=True,
            )
            if build_proc.returncode != 0:
                raise RuntimeError("Site build failed.")

            built_site = self.repo / "site" / "dist" / "site" / "index.html"
            if not built_site.is_file():
                raise RuntimeError("Built site file is missing.")
            built_text = built_site.read_text(encoding="utf-8")
            if "<title>Prompt vs. Production" not in built_text:
                raise RuntimeError("Built site failed title verification.")

            self.docroot.mkdir(parents=True, exist_ok=True)
            tmp_deploy.write_text(built_text, encoding="utf-8")
            os.chmod(tmp_deploy, 0o644)
            os.replace(tmp_deploy, self.docroot / "index.html")

            _git(self.repo, ["add", "site/src/index.html", "site/src/data.js", "site/dist"])
            msg = "Edit site copy on the page\n\n" + "\n".join(applied)
            _git(
                self.repo,
                ["commit", f"--author={self.author}", "-m", msg],
                author=self.author,
            )
            commit_sha = self.head_sha()
        except Exception as exc:
            if tmp_deploy.exists():
                try:
                    tmp_deploy.unlink()
                except OSError:
                    pass
            subprocess.run(
                ["git", "checkout", "HEAD", "--", "site/src/index.html", "site/src/data.js", "site/dist"],
                cwd=self.repo,
                capture_output=True,
                text=True,
            )
            err = str(exc) if isinstance(exc, RuntimeError) else "Failed to build or commit changes."
            return 500, {"ok": False, "error": err}, []

        return (
            200,
            {"ok": True, "applied": applied, "conflicts": conflicts, "commit": commit_sha},
            applied,
        )


def make_handler(ctx: EditContext) -> type[BaseHTTPRequestHandler]:
    """Create a request handler bound to EditContext."""

    class EditHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _origin(self) -> str | None:
            return self.headers.get("Origin")

        def _write_cors_headers(self, origin: str | None) -> None:
            if is_origin_allowed(origin, ctx.allowed_origins, ctx.dev):
                self.send_header("Access-Control-Allow-Origin", origin or "")
                self.send_header("Vary", "Origin")

        def _send_json(self, status: int, payload: dict[str, Any], keys: list[str] | None = None) -> None:
            origin = self._origin()
            path = urlsplit(self.path).path
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self._write_cors_headers(origin)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            self._log(self.command, path, origin, status, keys or [])

        def _log(self, method: str, path: str, origin: str | None, status: int, keys: list[str]) -> None:
            key_str = ",".join(keys) if keys else "-"
            print(
                f"{method} {path} origin={origin or '-'} status={status} keys={key_str}",
                file=sys.stderr,
                flush=True,
            )

        def do_OPTIONS(self) -> None:
            origin = self._origin()
            path = urlsplit(self.path).path
            if not is_origin_allowed(origin, ctx.allowed_origins, ctx.dev):
                self._send_json(403, {"ok": False, "error": "Origin not allowed."})
                return
            self.send_response(204)
            self._write_cors_headers(origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Content-Length", "0")
            self.end_headers()
            self._log("OPTIONS", path, origin, 204, [])

        def do_GET(self) -> None:
            path = urlsplit(self.path).path
            if path != "/ping":
                self._send_json(404, {"ok": False, "error": "Not found."})
                return
            try:
                head = ctx.head_sha()
            except Exception:
                self._send_json(500, {"ok": False, "error": "Could not read repository state."})
                return
            self._send_json(200, {"ok": True, "name": "pvp-edit", "head": head})

        def do_POST(self) -> None:
            path = urlsplit(self.path).path
            if path != "/save":
                self._send_json(404, {"ok": False, "error": "Not found."})
                return

            origin = self._origin()
            if not is_origin_allowed(origin, ctx.allowed_origins, ctx.dev):
                self._send_json(403, {"ok": False, "error": "Origin not allowed."})
                return

            ctype = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
            if ctype != "application/json":
                self._send_json(415, {"ok": False, "error": "Content-Type must be application/json."})
                return

            raw_len = self.headers.get("Content-Length")
            if raw_len is None:
                self._send_json(400, {"ok": False, "error": "Missing Content-Length header."})
                return
            try:
                content_len = int(raw_len)
            except ValueError:
                self._send_json(400, {"ok": False, "error": "Invalid Content-Length header."})
                return
            if content_len < 0 or content_len > MAX_BODY_BYTES:
                self._send_json(413, {"ok": False, "error": "Request body exceeds the 256 KB limit."})
                return

            raw_body = self.rfile.read(content_len)
            try:
                payload = json.loads(raw_body.decode("utf-8"))
            except Exception:
                self._send_json(400, {"ok": False, "error": "Request body must be valid JSON."})
                return

            if not isinstance(payload, dict) or not isinstance(payload.get("edits"), list):
                self._send_json(400, {"ok": False, "error": "Request must include an edits list."})
                return

            raw_edits = payload["edits"]
            if len(raw_edits) > MAX_EDITS:
                self._send_json(400, {"ok": False, "error": "Too many edits in one request."})
                return

            edits: list[dict[str, str]] = []
            for item in raw_edits:
                if (
                    not isinstance(item, dict)
                    or not isinstance(item.get("key"), str)
                    or not isinstance(item.get("before"), str)
                    or not isinstance(item.get("html"), str)
                ):
                    self._send_json(400, {"ok": False, "error": "Each edit needs string key, before, and html."})
                    return
                edits.append({"key": item["key"], "before": item["before"], "html": item["html"]})

            try:
                status, resp, applied = ctx.save_edits(edits)
            except Exception:
                self._send_json(500, {"ok": False, "error": "Unexpected error while saving edits."})
                return
            self._send_json(status, resp, applied)

    return EditHandler


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Run the Prompt vs. Production on-page edit server.")
    parser.add_argument("--repo", required=True, type=Path, help="Path to the git repository checkout.")
    parser.add_argument("--docroot", required=True, type=Path, help="Directory where index.html is deployed.")
    parser.add_argument("--bind", default="127.0.0.1", help="Address to bind (default: 127.0.0.1).")
    parser.add_argument("--port", default=8795, type=int, help="Port to listen on (default: 8795).")
    parser.add_argument(
        "--origin",
        action="append",
        dest="origins",
        help=f"Allowed Origin header (repeatable; default: {DEFAULT_ORIGIN}).",
    )
    parser.add_argument(
        "--author",
        default=DEFAULT_AUTHOR,
        help=f"Git author and committer (default: {DEFAULT_AUTHOR}).",
    )
    parser.add_argument(
        "--dev",
        action="store_true",
        help="Also allow http://127.0.0.1:* and http://localhost:* origins.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    origins = set(args.origins) if args.origins else {DEFAULT_ORIGIN}
    ctx = EditContext(
        repo=args.repo,
        docroot=args.docroot,
        allowed_origins=origins,
        author=args.author,
        dev=args.dev,
    )
    server = ThreadingHTTPServer((args.bind, args.port), make_handler(ctx))
    print(f"pvp-edit listening on http://{args.bind}:{args.port}", file=sys.stderr, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
