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

    def test_feedback_is_opt_in_and_does_not_copy_scan_data(self):
        page = self.page
        page.goto(HTML.as_uri())
        page.locator("#dispute").click()
        dialog = page.get_by_role("dialog", name="反馈与贡献")
        dialog.wait_for()
        self.assertIn("登录", dialog.inner_text())
        repo = "https://github.com/apxiaoqin-alt/carrycheck/"
        forms = [repo + "issues/new?template=" + name + ".yml"
                 for name in ("incorrect-result", "bug", "feature")]

        def check_links(guide):
            links = page.locator('#feedbackLinks a[target="_blank"][rel~="noreferrer"][rel~="noopener"]')
            hrefs = links.evaluate_all("nodes => nodes.map(el => el.href)")
            self.assertEqual(hrefs, forms + [repo + "blob/main/" + guide])

        check_links("CONTRIBUTING.zh-CN.md")
        baseline = self.download("#draftDownload")
        version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
        self.assertIn("v" + version, baseline.decode())
        self.assertIn("检查模式 · file", baseline.decode())
        page.keyboard.press("Escape")
        self.assertTrue(page.locator("#dispute").evaluate("el => el === document.activeElement"))
        page.set_input_files("#pickFile", {
            "name": "private-source.html", "mimeType": "text/html",
            "buffer": b'<img src="private-resource.png?token=private-key">',
        })
        page.locator("#detail").get_by_text("private-source.html").wait_for()
        page.locator("#feedback").click()
        check_links("CONTRIBUTING.zh-CN.md")
        self.assertEqual(baseline, self.download("#draftDownload"))
        dialog.get_by_role("button", name="关闭").click()
        page.locator("[data-mode=site]").click()
        page.locator('[data-mode=site][aria-pressed=true]').wait_for()
        page.locator("#lang").click()
        page.locator("#feedback").click()
        check_links("CONTRIBUTING.md")
        self.assertIn("Sign in", page.get_by_role("dialog").inner_text())
        draft = self.download("#draftDownload").decode()
        self.assertIn("Delivery mode · site", draft)
        self.assertNotIn("private-", draft)

    def test_feedback_on_small_screens(self):
        page = self.page
        for language in ("zh", "en"):
            page.set_viewport_size({"width": 320, "height": 520})
            page.goto(HTML.as_uri() + "#" + language)
            page.reload()
            page.locator("#dispute").wait_for()
            self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            page.locator("#feedback").click()
            dialog = page.locator("#feedbackDialog[open]")
            self.assertTrue(dialog.evaluate("el => el.scrollWidth <= el.clientWidth"))
            self.assertTrue(self.download("#draftDownload"))
            page.keyboard.press("Escape")
            self.assertFalse(dialog.count())
