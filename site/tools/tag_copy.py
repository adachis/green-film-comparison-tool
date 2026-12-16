"""Tag qualifying static text blocks in site/src/index.html with data-ck keys."""
from __future__ import annotations

from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

INLINE_TAGS = frozenset({
    "i", "em", "b", "strong", "small", "sup", "sub", "br", "a", "span", "abbr", "code",
})
SKIP_TAGS = frozenset({
    "script", "style", "option", "button", "output", "svg", "title", "meta", "link", "head",
})
VOID_TAGS = frozenset({
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
    "param", "source", "track", "wbr",
})


def collect_app_ids(app_js_text: str) -> set[str]:
    """Return element IDs referenced via $("...") or getElementById("...") in app.js."""
    matches = re.findall(
        r"""(?:\$|document\.getElementById|getElementById)\(\s*["']([^"']+)["']\s*\)""",
        app_js_text,
    )
    return set(matches)


class _Node:
    def __init__(self, tag: str, attrs: dict[str, str | None], start_idx: int, tag_end_idx: int) -> None:
        self.tag = tag
        self.attrs = attrs
        self.start_idx = start_idx
        self.tag_end_idx = tag_end_idx
        self.children: list[_Node] = []
        self.direct_text: list[str] = []


class _TreeParser(HTMLParser):
    def __init__(self, text: str) -> None:
        super().__init__(convert_charrefs=False)
        self.text = text
        self.line_starts: list[int] = [0]
        for line in text.splitlines(keepends=True):
            self.line_starts.append(self.line_starts[-1] + len(line))
        self.root = _Node("root", {}, 0, 0)
        self.stack: list[_Node] = [self.root]

    def _offset(self, lineno: int, col: int) -> int:
        return self.line_starts[lineno - 1] + col

    def _make_node(self, tag: str, attrs: list[tuple[str, str | None]]) -> _Node:
        lineno, col = self.getpos()
        start_idx = self._offset(lineno, col)
        raw = self.get_starttag_text() or ""
        tag_end_idx = start_idx + len(raw)
        if self.text[start_idx:tag_end_idx] != raw:
            raise ValueError(f"Tag position mismatch at {lineno}:{col}")
        return _Node(tag.lower(), dict(attrs), start_idx, tag_end_idx)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = self._make_node(tag, attrs)
        self.stack[-1].children.append(node)
        if node.tag not in VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = self._make_node(tag, attrs)
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == lower:
                del self.stack[i:]
                break

    def handle_data(self, data: str) -> None:
        self.stack[-1].direct_text.append(data)


def _only_inline_descendants(node: _Node) -> bool:
    for child in node.children:
        if child.tag not in INLINE_TAGS:
            return False
        if not _only_inline_descendants(child):
            return False
    return True


def find_qualifying_nodes(html_text: str, app_ids: set[str]) -> list[tuple[_Node, str]]:
    """Return [(node, suggested_key), ...] for outermost qualifying static text blocks."""
    parser = _TreeParser(html_text)
    parser.feed(html_text)
    parser.close()

    counts: dict[tuple[str, str], int] = defaultdict(int)
    results: list[tuple[_Node, str]] = []

    def walk(node: _Node, section: str, in_skip: bool, ancestor_qualified: bool) -> None:
        cur_section = section
        if node.tag == "header":
            cur_section = "head"
        elif node.tag == "footer":
            cur_section = "foot"
        elif node.tag == "section" and node.attrs.get("id"):
            cur_section = node.attrs["id"] or cur_section

        skip_here = in_skip or (node.tag in SKIP_TAGS) or (node.attrs.get("id") in app_ids)
        qualifies = (
            not skip_here
            and node.tag != "root"
            and any(t.strip() for t in node.direct_text)
            and _only_inline_descendants(node)
        )
        if qualifies and not ancestor_qualified:
            counts[(cur_section, node.tag)] += 1
            key = f"{cur_section}.{node.tag}{counts[(cur_section, node.tag)]}"
            results.append((node, key))
        for child in node.children:
            walk(child, cur_section, skip_here, ancestor_qualified or qualifies)

    walk(parser.root, "page", False, False)
    return results


def tag_html(html_text: str, app_js_text: str) -> str:
    """Insert data-ck attributes into qualifying elements without reformatting anything else."""
    app_ids = collect_app_ids(app_js_text)
    nodes = find_qualifying_nodes(html_text, app_ids)
    insertions: list[tuple[int, str]] = []
    for node, key in nodes:
        if "data-ck" in node.attrs:
            continue
        raw = html_text[node.start_idx:node.tag_end_idx]
        if raw.endswith("/>"):
            pos = node.tag_end_idx - 2
        else:
            pos = node.tag_end_idx - 1
        insertions.append((pos, f' data-ck="{key}"'))

    out = html_text
    for pos, attr in sorted(insertions, key=lambda item: item[0], reverse=True):
        out = out[:pos] + attr + out[pos:]
    return out


def main() -> int:
    site_dir = Path(__file__).resolve().parent.parent
    index_path = site_dir / "src" / "index.html"
    app_path = site_dir / "src" / "app.js"
    original = index_path.read_text(encoding="utf-8")
    tagged = tag_html(original, app_path.read_text(encoding="utf-8"))
    if tagged != original:
        index_path.write_text(tagged, encoding="utf-8")
        print(f"Updated {index_path}")
    else:
        print(f"No changes needed in {index_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
