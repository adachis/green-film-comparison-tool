"""End-to-end Playwright test for on-page edit mode."""
from __future__ import annotations

import os
import re
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

SERVER_DIR = Path(__file__).resolve().parent
REPO_ROOT = SERVER_DIR.parent.parent
SCREENS_DIR = REPO_ROOT / "out" / "screens"


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_http(url: str, timeout: float = 10.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urlopen(url, timeout=1.0) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.1)
    raise RuntimeError(f"Timed out waiting for {url}")


def _check_toolbar_layout(page, width: int, height: int) -> None:
    metrics = page.evaluate(
        """() => {
          const bar = document.querySelector('.pvp-edit-bar');
          const r = bar.getBoundingClientRect();
          const btns = Array.from(bar.querySelectorAll('.pvp-edit-actions button'))
            .filter((b) => b.offsetParent !== null)
            .map((b) => b.getBoundingClientRect());
          let minBtnGap = Infinity;
          for (let i = 0; i < btns.length; i++) {
            for (let j = i + 1; j < btns.length; j++) {
              const a = btns[i], b = btns[j];
              const dx = Math.max(0, Math.max(a.left - b.right, b.left - a.right));
              const dy = Math.max(0, Math.max(a.top - b.bottom, b.top - a.bottom));
              const gap = (a.bottom <= b.top || b.bottom <= a.top) ? dy : dx;
              minBtnGap = Math.min(minBtnGap, gap);
            }
          }
          const cs = getComputedStyle(bar);
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            padTop: parseFloat(cs.paddingTop),
            padBottom: parseFloat(cs.paddingBottom),
            padLeft: parseFloat(cs.paddingLeft),
            padRight: parseFloat(cs.paddingRight),
            minBtnGap,
            scrollOverflow: document.documentElement.scrollWidth > window.innerWidth,
            btnOverflows: btns.some((b) => b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > r.bottom),
          };
        }"""
    )
    assert not metrics["scrollOverflow"], f"Horizontal overflow at {width}x{height}: {metrics}"
    assert not metrics["btnOverflows"], f"Button overflowed toolbar at {width}x{height}: {metrics}"
    assert metrics["minBtnGap"] >= 7.5, f"Button gap < 8px at {width}x{height}: {metrics}"
    assert min(metrics["padTop"], metrics["padBottom"], metrics["padLeft"], metrics["padRight"]) >= 12, (
        f"Toolbar padding < 12px at {width}x{height}: {metrics}"
    )
    if width == 390:
        assert abs(metrics["left"] - 12) <= 1 and abs((width - metrics["right"]) - 12) <= 1, (
            f"Mobile toolbar margins not 12px at {width}x{height}: {metrics}"
        )


def main() -> int:
    SCREENS_DIR.mkdir(parents=True, exist_ok=True)
    edit_port = _free_port()
    site_port = _free_port()

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        repo = tmp_path / "repo"
        docroot = tmp_path / "docroot"
        docroot.mkdir()

        subprocess.run(["git", "clone", str(REPO_ROOT), str(repo)], check=True, capture_output=True)
        env = dict(os.environ)
        env["PVP_EDIT_ENDPOINT"] = f"http://127.0.0.1:{edit_port}"
        subprocess.run([sys.executable, "site/build.py"], cwd=repo, env=env, check=True, capture_output=True)
        shutil.copy2(repo / "site" / "dist" / "site" / "index.html", docroot / "index.html")

        before_count = int(
            subprocess.check_output(["git", "rev-list", "--count", "HEAD"], cwd=repo, text=True).strip()
        )

        edit_proc = subprocess.Popen(
            [
                sys.executable,
                str(SERVER_DIR / "pvp_edit.py"),
                "--repo",
                str(repo),
                "--docroot",
                str(docroot),
                "--bind",
                "127.0.0.1",
                "--port",
                str(edit_port),
                "--dev",
            ],
            cwd=repo,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        site_proc = subprocess.Popen(
            [sys.executable, "-m", "http.server", str(site_port), "--bind", "127.0.0.1", "--directory", str(docroot)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            _wait_http(f"http://127.0.0.1:{edit_port}/ping")
            _wait_http(f"http://127.0.0.1:{site_port}/")

            with sync_playwright() as p:
                browser = p.chromium.launch()
                context = browser.new_context(viewport={"width": 1440, "height": 900})
                page = context.new_page()
                console_errors: list[str] = []
                edit_requests: list[str] = []
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                page.on(
                    "request",
                    lambda req: edit_requests.append(req.url) if f":{edit_port}/" in req.url else None,
                )

                page.goto(f"http://127.0.0.1:{site_port}/", wait_until="networkidle")
                page.emulate_media(color_scheme="light")
                page.screenshot(path=str(SCREENS_DIR / "hero-1440.png"))
                page.set_viewport_size({"width": 390, "height": 844})
                page.screenshot(path=str(SCREENS_DIR / "hero-390.png"))
                page.set_viewport_size({"width": 1440, "height": 900})

                # 1. Shift held 1.5s then released -> no request, no toolbar.
                page.keyboard.down("Shift")
                page.wait_for_timeout(1500)
                page.keyboard.up("Shift")
                page.wait_for_timeout(400)
                assert len(edit_requests) == 0, f"Unexpected edit request after 1.5s hold: {edit_requests}"
                assert page.locator(".pvp-edit-bar").count() == 0

                # 2. Shift held 2.2s -> toolbar appears and blocks are editable.
                page.keyboard.down("Shift")
                page.wait_for_timeout(2200)
                page.keyboard.up("Shift")
                page.locator(".pvp-edit-bar").wait_for(state="visible", timeout=5000)
                assert page.locator('[data-ck][contenteditable="true"]').count() > 20

                # 3. Edit one static paragraph and capture screenshots in light and dark at both widths.
                static_block = page.locator('[data-ck="calculator.p1"]')
                new_static = "Pick what you are making and compare real shoots against AI video.  Every range stays visible."
                static_block.click()
                static_block.evaluate("(el, txt) => { el.textContent = txt; el.dispatchEvent(new Event('input', {bubbles: true})); }", new_static)
                assert "1 unpublished change" in page.locator(".pvp-edit-status").inner_text()

                page.emulate_media(color_scheme="light")
                page.set_viewport_size({"width": 1440, "height": 900})
                static_block.scroll_into_view_if_needed()
                _check_toolbar_layout(page, 1440, 900)
                page.screenshot(path=str(SCREENS_DIR / "edit-1440-light.png"))

                page.emulate_media(color_scheme="dark")
                page.screenshot(path=str(SCREENS_DIR / "edit-1440-dark.png"))

                page.set_viewport_size({"width": 390, "height": 844})
                static_block.scroll_into_view_if_needed()
                _check_toolbar_layout(page, 390, 844)
                page.screenshot(path=str(SCREENS_DIR / "edit-390-dark.png"))

                page.emulate_media(color_scheme="light")
                page.screenshot(path=str(SCREENS_DIR / "edit-390-light.png"))

                page.set_viewport_size({"width": 1440, "height": 900})

                # Also edit one scene body.
                scene_block = page.locator('[data-ck="data:scenes.0.body.0"]')
                new_scene = "The fireball is the small part.  <i>Spectre</i> burned 8,418 liters of kerosene for its explosion."
                scene_block.scroll_into_view_if_needed()
                scene_block.evaluate("(el, html) => { el.innerHTML = html; el.dispatchEvent(new Event('input', {bubbles: true})); }", new_scene)
                assert "2 unpublished changes" in page.locator(".pvp-edit-status").inner_text()

                # Publish.
                page.locator(".pvp-edit-btn.primary", has_text="Publish").click()
                page.locator(".pvp-edit-status", has_text=re.compile(r"^Published")).wait_for(state="visible", timeout=15000)

                after_count = int(
                    subprocess.check_output(["git", "rev-list", "--count", "HEAD"], cwd=repo, text=True).strip()
                )
                assert after_count == before_count + 1, f"Expected 1 new commit, got {before_count} -> {after_count}"
                deployed_html = (docroot / "index.html").read_text(encoding="utf-8")
                assert new_static in deployed_html
                assert "The fireball is the small part." in deployed_html

                # Reload shows the new text.
                page.reload(wait_until="networkidle")
                # The browser collapses the two spaces after a sentence when it renders.
                shown = page.locator('[data-ck="calculator.p1"]').inner_text()
                assert " ".join(shown.split()) == " ".join(new_static.split()), shown
                assert "The fireball is the small part." in page.locator('[data-ck="data:scenes.0.body.0"]').inner_text()

                # 4. With edit server stopped, 2.2s Shift hold changes nothing on screen.
                edit_proc.terminate()
                edit_proc.wait(timeout=5)
                page.reload(wait_until="networkidle")
                page.keyboard.down("Shift")
                page.wait_for_timeout(2200)
                page.keyboard.up("Shift")
                page.wait_for_timeout(500)
                assert page.locator(".pvp-edit-bar").count() == 0
                assert page.locator('[data-ck][contenteditable="true"]').count() == 0

                browser.close()
        finally:
            if edit_proc.poll() is None:
                edit_proc.terminate()
                edit_proc.wait(timeout=5)
            if site_proc.poll() is None:
                site_proc.terminate()
                site_proc.wait(timeout=5)

    print("e2e_test passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
