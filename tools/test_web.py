"""Verify the built single file in a real offline browser. Run npm run build first."""
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = Path(__file__).resolve().parent.parent
HTML = ROOT / 'dist' / 'CarryCheck.html'


@unittest.skipUnless(sync_playwright, "Playwright is optional")
class WebTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.downloads = tempfile.TemporaryDirectory(dir=ROOT)
        cls.browser = cls.pw.chromium.launch(
            downloads_path=cls.downloads.name,
            executable_path=os.environ.get("CARRYCHECK_BROWSER"),
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.downloads.cleanup()

    def setUp(self):
        self.page = self.browser.new_page(offline=True, accept_downloads=True, locale="zh-CN")
        self.addCleanup(self.page.close)
        self.errors = []
        self.page.on("pageerror", lambda exc: self.errors.append(str(exc)))
        self.page.on("request", lambda req: self.errors.append(req.url)
                     if req.url.startswith(("http:", "https:")) else None)
        self.page.set_default_timeout(20000)

    def tearDown(self):
        self.assertFalse(self.errors)

    def download(self, button):
        with self.page.expect_download() as d:
            self.page.locator(button).click()
        return d.value.path().read_bytes()

    def test_sample_and_zip(self):
        page = self.page
        page.goto(HTML.as_uri())
        page.locator("[data-n='2']").click()
        self.assertIn("styles/view.css", page.locator("#detail").inner_text())
        self.assertTrue(page.locator('#pack').is_disabled())
        result = json.loads(self.download("#save"))
        self.assertEqual([item["code"] for item in result["issues"]], ["REMOTE","CASE","MISSING"])
        page.locator("#swap").click()
        page.locator(".emblem.success").wait_for()
        archive = ZipFile(BytesIO(self.download("#pack")))
        self.assertIsNone(archive.testzip())
        self.assertEqual(set(archive.namelist()), {
            "index.html","scripts/walk.js","styles/view.css","assets/campus.svg","assets/mark.svg",
        })
        with tempfile.TemporaryDirectory() as temp:
            archive.extractall(temp)
            page.goto((Path(temp) / 'index.html').as_uri())
            page.locator('[data-time="dusk"]').click()
            self.assertEqual(page.locator('[data-time="dusk"]').get_attribute("aria-pressed"),"true")

    def test_inputs_modes_mobile_and_language(self):
        page = self.page
        page.goto(HTML.as_uri())
        page.locator("#swap").wait_for()
        page.set_input_files("#pickFolder", ROOT / "examples" / "campus")
        page.locator(".emblem.success").wait_for()
        self.assertEqual(len(json.loads(self.download("#save"))['files']),5)
        page.locator("#lang").click()
        page.locator("#guide").click()
        page.locator("dialog[open]").wait_for()
        page.keyboard.press("Escape")
        page.set_viewport_size({"width":320, "height":780})
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        page.set_input_files("#pickFile", {"name": "other.html", "mimeType": "text/html",
                                           "buffer": b'<img src="/missing.png">'})
        page.get_by_text("Root-relative URL").wait_for()
        page.locator('[data-mode="site"]').click()
        page.get_by_text("Missing file",exact=True).wait_for()
        self.assertEqual(json.loads(self.download("#save"))["mode"], "site")

    def test_saved_report_is_inert(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "index.html").write_text(
                '<img src="%3C/script%3E%3Cscript%3Ewindow.fired=1%3C/script%3E">',encoding="utf8")
            report = root / "report.html"
            proc = subprocess.run(["node", str(ROOT / 'bin/carrycheck.mjs'), str(root),
                                   "--report", str(report)], capture_output=True)
            self.assertEqual(proc.returncode, 1)
            self.page.goto(report.as_uri())
            self.page.locator("#detail").wait_for()
            self.assertIsNone(self.page.evaluate("window.fired"))
            self.assertFalse(self.page.locator("#pack").count())
            self.assertIn("</script>",self.page.locator("#detail").inner_text())
