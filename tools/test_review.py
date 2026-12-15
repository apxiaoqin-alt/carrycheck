"""Check the plan contract, real runner and portable report as delivered."""
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

if __package__:
    from . import review, runner
else:
    import review
    import runner

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = Path(__file__).resolve().parent.parent
PHONE = {"name": "phone", "width": 390, "height": 844}
DESKTOP = {"name": "desktop", "width": 1366, "height": 768}
CLICK = {"action": "click", "selector": "#try", "name": "Try it"}


def plan(*steps, views=None):
    return {"version": 1, "viewports": [PHONE] if views is None else views, "steps": list(steps)}


class PlanTest(unittest.TestCase):
    def test_schema_and_bounds(self):
        sample = review.read_plan(ROOT / "examples" / "campus-review.json")
        self.assertEqual(len(sample["steps"]), 4)
        self.assertEqual(review.read_plan(None)["steps"], [])
        self.assertEqual(review.validate_plan(plan(CLICK)), plan(CLICK))
        for data in (
            [], {**plan(), "version": True}, {**plan(), "script": "run()"},
            plan(views=[]), plan(views=[PHONE, {**PHONE, "name": "PHONE "}]),
            plan(views=[{**PHONE, "width": 239}]), plan(views=[{**PHONE, "height": 390.5}]),
            plan(views=[{**DESKTOP, "height": 1800}]), plan(*([CLICK] * 9)),
            plan({**CLICK, "action": "eval"}), plan({**CLICK, "action": "text"}),
            plan({**CLICK, "selector": ".a >> nth=0"}), plan({**CLICK, "selector": "b:visible"}),
            plan({**CLICK, "selector": " "}), plan({**CLICK, "text": "unexpected"}),
            plan({**CLICK, "name": "\udfff"}),
        ):
            with self.subTest(data=data), self.assertRaises(ValueError):
                review.validate_plan(data)

    def test_bad_json_and_existing_output(self):
        with tempfile.TemporaryDirectory(dir=ROOT) as folder:
            path = Path(folder) / "plan.json"
            for value in (b"\xff", b"x" * 65537, b'{"version":1,"version":1,"steps":[],"viewports":[]}'):
                path.write_bytes(value)
                with self.assertRaises(ValueError):
                    review.read_plan(path)
            result = subprocess.run([sys.executable, review.__file__, ROOT / "examples/campus/index.html",
                                     "--out", folder, "--json"], capture_output=True, timeout=20)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)["status"], "error")
            self.assertEqual(list(Path(folder).iterdir()), [path])
            self.assertEqual(path.read_bytes(), value)


@unittest.skipUnless(sync_playwright, "Playwright is optional")
class InteractionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=ROOT)
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    def test_browser_setup_failure_allows_retry_but_keeps_evidence(self):
        out = self.folder / "out"
        args = review.parse_args([str(ROOT / "examples/campus/index.html"), "--out", str(out)])
        with patch.object(runner, "run", side_effect=ValueError("Browser missing")):
            with self.assertRaises(ValueError):
                review.execute(args)
        self.assertFalse(out.exists())

        def partial_run(*args, **kwargs):
            (out / "01-00.png").write_bytes(b"partial")
            raise ValueError("Browser closed")

        with patch.object(runner, "run", side_effect=partial_run):
            with self.assertRaises(ValueError):
                review.execute(args)
        self.assertEqual((out / "01-00.png").read_bytes(), b"partial")

    def run_plan(self, html, data, status, *extra, name="out"):
        entry = self.folder / "index.html"
        entry.write_text(html, encoding="utf-8")
        config = self.folder / "plan.json"
        config.write_text(json.dumps(data), encoding="utf-8")
        out = self.folder / name
        command = [sys.executable, review.__file__, entry, "--plan", config, "--json",
                   "--out", out, "--wait-ms", "70", "--timeout-ms", "1500", *extra]
        if os.getenv("CARRYCHECK_BROWSER"):
            command.extend(["--browser", os.environ["CARRYCHECK_BROWSER"]])
        proc = subprocess.run(command, capture_output=True, timeout=60)
        self.assertEqual(proc.returncode, status, (proc.stderr, proc.stdout))
        data = json.loads(proc.stdout)
        self.assertEqual(data, json.loads((out / "results.json").read_text(encoding="utf-8")))
        return data

    def test_failure_is_local_and_report_travels_alone(self):
        label = "</script><script>window.injected=1</script>"
        html = """<!doctype html><style>@media(max-width:500px){button{display:none}}</style>
          <button id="try" onclick="document.querySelector('h1').innerText='Success!'">Run</button>
          <h1>Waiting</h1><footer style="margin-top:1200px">More</footer>"""
        data = plan({**CLICK, "name": label},
                    {"name": "Check title", "action": "text", "selector": "h1", "text": "Success"},
                    {"name": "Scroll", "action": "scroll", "selector": "footer"},
                    {"name": "End", "action": "visible", "selector": "footer"},
                    views=[PHONE, DESKTOP])
        result = self.run_plan(html, data, 1)
        self.assertEqual(result["counts"], {"pass": 6, "warn": 0, "fail": 1, "skip": 3})
        phone, desktop = result["viewports"]
        self.assertEqual(phone["steps"][1]["issues"][0]["code"], "STEP_TIMEOUT")
        self.assertIsNone(phone["steps"][2]["screenshot"])
        for view in (phone, desktop):
            for step in view["steps"]:
                if step["status"] == "skip":
                    continue
                png = (self.folder / "out" / step["screenshot"]).read_bytes()
                self.assertEqual(struct.unpack(">II", png[16:24]), (view["width"], view["height"]))

        standalone = self.folder / "report.html"
        shutil.copyfile(self.folder / "out" / "report.html", standalone)
        self.assertNotIn(label, standalone.read_text(encoding="utf-8"))
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CARRYCHECK_BROWSER"))
            page = browser.new_page(offline=True, viewport={"width": 360, "height": 740})
            page.set_default_timeout(4000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(standalone.as_uri() + "#en")
            self.assertEqual(page.inner_text("#status"), "Failed")
            page.locator("#steps button").nth(1).click()
            self.assertEqual(page.inner_text("#stepName"), label)
            self.assertFalse(page.evaluate("Boolean(window.injected)"))
            self.assertTrue(page.is_visible("#issues .issue"))
            page.locator("#views [role=tab]").nth(1).click()
            page.wait_for_function("document.querySelector('#shot').naturalWidth === 1366")
            page.click("#expand")
            self.assertTrue(page.is_visible("#viewer"))
            page.keyboard.press("Escape")
            page.click("#lang")
            self.assertEqual(page.inner_text("#status"), "失败")
            self.assertFalse(page.evaluate("document.documentElement.scrollWidth > innerWidth"))
            self.assertEqual(errors, [])
            browser.close()

    def test_diagnostics_count_only(self):
        result = self.run_plan("""<!doctype html><p>Ready</p>
            <script>console.error('secret-phrase'); throw Error('secret-phrase')</script>
            <img src="https://example.invalid/secret-phrase.png">""", plan(), 1)
        self.assertNotIn("secret-phrase", json.dumps(result))
        issues = result["viewports"][0]["steps"][0]["issues"]
        self.assertTrue({"CONSOLE_ERROR", "PAGE_ERROR", "BLOCKED_REQUEST", "BROKEN_IMAGE"}
                        <= {item["code"] for item in issues})

    def test_warnings_and_strict_exit(self):
        page = '<!doctype html><div style="width:860px">Wide</div>'
        for code, args in ((0, []), (1, ["--strict"])):
            data = self.run_plan(page, plan(), code, *args, name=f"run{code}")
            self.assertEqual(data["status"], "warn")
            self.assertEqual(data["viewports"][0]["steps"][0]["issues"][0]["code"], "HORIZONTAL_OVERFLOW")


if __name__ == "__main__":
    unittest.main()
