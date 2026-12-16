"""Tests for tag_copy.py and check_copy_keys.py."""
from pathlib import Path
import re
import sys
import unittest

TOOLS_DIR = Path(__file__).resolve().parent
SITE_DIR = TOOLS_DIR.parent
sys.path.insert(0, str(TOOLS_DIR))

from check_copy_keys import check_site
from tag_copy import tag_html


class CopyKeyTests(unittest.TestCase):
    def test_tag_copy_is_byte_identical_without_attributes(self) -> None:
        index_path = SITE_DIR / "src" / "index.html"
        app_path = SITE_DIR / "src" / "app.js"
        current = index_path.read_text(encoding="utf-8")
        stripped = re.sub(r' data-ck="[^"]*"', "", current)
        retagged = tag_html(stripped, app_path.read_text(encoding="utf-8"))
        self.assertEqual(re.sub(r' data-ck="[^"]*"', "", retagged), stripped)
        self.assertEqual(retagged, current)

    def test_check_copy_keys_passes(self) -> None:
        self.assertEqual(check_site(SITE_DIR), [])


if __name__ == "__main__":
    unittest.main()
