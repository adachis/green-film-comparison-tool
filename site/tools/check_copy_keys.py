"""Validate data-ck copy keys in site/src/index.html and site/src/app.js."""
from __future__ import annotations

from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import sys
from typing import Any

from tag_copy import collect_app_ids, find_qualifying_nodes


class _AllCopyKeysParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.keys: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for name, val in attrs:
            if name == "data-ck":
                self.keys.append(val or "")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)


def load_data(data_js_path: Path) -> dict[str, Any]:
    """Load DATA object from site/src/data.js via Node."""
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


def resolve_data_template(data: Any, template: str) -> list[str]:
    """Expand a dot-separated path template (allowing ${var} wildcards) into concrete paths."""
    parts = template.split(".")
    paths: list[tuple[str, Any]] = [("", data)]
    for seg in parts:
        next_paths: list[tuple[str, Any]] = []
        is_var = seg.startswith("${") and seg.endswith("}")
        for prefix, cur in paths:
            if is_var:
                if isinstance(cur, list):
                    if not cur:
                        raise KeyError(f"Empty list at {prefix or '<root>'} for {template}")
                    for idx, item in enumerate(cur):
                        p = f"{prefix}.{idx}" if prefix else str(idx)
                        next_paths.append((p, item))
                elif isinstance(cur, dict):
                    if not cur:
                        raise KeyError(f"Empty object at {prefix or '<root>'} for {template}")
                    for key, item in cur.items():
                        p = f"{prefix}.{key}" if prefix else str(key)
                        next_paths.append((p, item))
                else:
                    raise KeyError(f"Cannot iterate {type(cur).__name__} at {prefix} for {template}")
            else:
                p = f"{prefix}.{seg}" if prefix else seg
                if isinstance(cur, list):
                    if not seg.isdigit():
                        raise KeyError(f"Non-numeric list index {seg!r} in {template}")
                    idx = int(seg)
                    if idx < 0 or idx >= len(cur):
                        raise KeyError(f"Index {idx} out of range at {prefix} for {template}")
                    next_paths.append((p, cur[idx]))
                elif isinstance(cur, dict):
                    if seg not in cur:
                        raise KeyError(f"Missing key {seg!r} at {prefix} for {template}")
                    next_paths.append((p, cur[seg]))
                else:
                    raise KeyError(f"Cannot index {type(cur).__name__} at {prefix} for {template}")
        paths = next_paths

    resolved: list[str] = []
    for full_path, val in paths:
        if not isinstance(val, str):
            raise TypeError(f"data:{full_path} is {type(val).__name__}, expected string")
        resolved.append(full_path)
    return resolved


def check_site(site_dir: Path | None = None) -> list[str]:
    """Return a list of error strings (empty if all checks pass)."""
    if site_dir is None:
        site_dir = Path(__file__).resolve().parent.parent
    src = site_dir / "src"
    index_text = (src / "index.html").read_text(encoding="utf-8")
    app_text = (src / "app.js").read_text(encoding="utf-8")
    data = load_data(src / "data.js")

    errors: list[str] = []

    # 1. Check for duplicate or empty keys in index.html.
    parser = _AllCopyKeysParser()
    parser.feed(index_text)
    parser.close()
    counts = Counter(parser.keys)
    for key, count in counts.items():
        if not key:
            errors.append("Empty data-ck attribute found in index.html")
        elif count > 1:
            errors.append(f"Duplicate data-ck key in index.html: {key!r} ({count} times)")

    # 2. Check every qualifying static text block in index.html has a key.
    app_ids = collect_app_ids(app_text)
    for node, suggested in find_qualifying_nodes(index_text, app_ids):
        ck = node.attrs.get("data-ck")
        if not ck:
            snippet = "".join(node.direct_text).strip().replace("\n", " ")[:50]
            errors.append(
                f"Qualifying <{node.tag}> lacks data-ck (suggested {suggested!r}): {snippet!r}"
            )

    # 3. Check every data: path in app.js resolves to a string in DATA.
    data_templates = re.findall(r"""data-ck=["']data:([^"']+)["']""", app_text)
    if not data_templates:
        errors.append("No data: copy keys found in app.js")
    for tpl in data_templates:
        try:
            resolve_data_template(data, tpl)
        except (KeyError, TypeError) as exc:
            errors.append(f"Invalid data key template {tpl!r} in app.js: {exc}")

    return errors


def main() -> int:
    errors = check_site()
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
