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

    def download_plan(self):
        with self.page.expect_download() as download:
            self.page.locator("#reviewDownload").click()
        self.assertEqual(download.value.suggested_filename, "review-plan.json")
        return json.loads(download.value.path().read_bytes())

    def test_review_plan_is_local_and_independent_of_the_scan(self):
        page = self.page
        page.goto(HTML.as_uri())
        page.locator("#review").wait_for()
        page.set_input_files("#pickFile", {
            "name": "private-source.html", "mimeType": "text/html",
            "buffer": b'<script>window.fired=1</script><img src="private.jpg">',
        })
        page.locator("#detail").get_by_text("private-source.html").wait_for()
        page.get_by_role("button", name="浏览器验收").click()
        dialog = page.get_by_role("dialog", name="浏览器验收计划")
        self.assertIn("可信网页", dialog.inner_text())
        self.assertIn("python tools/review.py campus/index.html --plan review-plan.json --out review-output",
                      dialog.inner_text())
        self.assertEqual(dialog.locator('a[target="_blank"][rel~="noreferrer"][rel~="noopener"]')
                         .get_attribute("href"), "https://github.com/apxiaoqin-alt/carrycheck/blob/main/tools/README.md")
        desktop = {"name": "Desktop", "width": 1366, "height": 768}
        phone = {"name": "Phone", "width": 390, "height": 844}
        self.assertEqual(self.download_plan(), {"version": 1, "viewports": [desktop, phone], "steps": []})
        page.locator("#reviewPhone").uncheck()
        page.locator("#reviewCampus").click()
        self.assertEqual(self.download_plan(), {
            "version": 1, "viewports": [desktop], "steps": [
                {"name": "切换至黄昏", "action": "click", "selector": "[data-time='dusk']"},
                {"name": "确认黄昏模式", "action": "visible", "selector": "body.dusk [data-time='dusk'][aria-pressed='true']"},
                {"name": "切换至白昼", "action": "click", "selector": "[data-time='day']"},
                {"name": "确认白昼模式", "action": "visible", "selector": "body:not(.dusk) [data-time='day'][aria-pressed='true']"},
            ],
        })
        self.assertIsNone(page.evaluate("window.fired"))
        page.keyboard.press("Escape")
        self.assertTrue(page.locator("#review").evaluate("el => el === document.activeElement"))
        page.locator("#lang").click()
        page.get_by_role("button", name="Browser checks").click()
        self.assertIn("trusted pages", page.get_by_role("dialog").inner_text())
        self.assertEqual(page.locator(".review-step").count(), 4)
        page.locator("#reviewClear").click()
        page.locator("#reviewUndo").click()
        self.assertEqual(page.locator(".review-step").count(), 4)
        page.locator("#reviewClear").click()
        page.locator("#reviewPhone").check()
        page.locator("#reviewDesktop").uncheck()
        self.assertEqual(self.download_plan(), {"version": 1, "viewports": [phone], "steps": []})
        page.locator("#reviewDesktop").check()
        page.locator("#reviewCampus").click()
        sample = json.loads((ROOT / "examples/campus-review.json").read_text(encoding="utf-8"))
        self.assertEqual(self.download_plan(), sample)

    def test_review_step_editing_validation_and_order(self):
        page = self.page
        page.goto(HTML.as_uri() + "#en")
        page.locator("#review").click()
        page.locator("#reviewDesktop").uncheck()
        page.locator("#reviewPhone").uncheck()
        unexpected = []
        page.on("download", lambda d: unexpected.append(d.suggested_filename))

        def reject(selector):
            page.locator("#reviewDownload").click()
            self.assertEqual(page.locator(selector).get_attribute("aria-invalid"), "true")
            self.assertTrue(page.locator(selector).evaluate("el => el === document.activeElement"))
            self.assertFalse(unexpected)

        reject("#reviewDesktop")
        page.locator("#reviewDesktop").check()
        page.locator("#reviewAdd").click()
        for invalid in ("", " " * 5, "a" * 61, "abc\u200bdef"):
            page.locator("[name=name]").fill(invalid)
            reject("[name=name]")
        name = '<img src=x onerror="window.fired=1">'
        page.locator("[name=name]").fill("  " + name + "  ")
        for invalid in ("", ">>", "body >> h1", "xpath=//h1", "h1:visible", "h1:has-text('hi')",
                        "h1:is(:playwright-test)", "#", "x" * 301):
            page.locator("[name=selector]").fill(invalid)
            reject("[name=selector]")
        page.locator("[name=selector]").fill("  h1  ")
        page.locator("[name=action]").select_option("text")
        for invalid in ("", " " * 5, "a" * 201):
            page.locator("[name=text]").fill(invalid)
            reject("[name=text]")
        page.locator("[name=text]").fill("  Library  ")
        page.locator("#reviewAdd").click()
        steps = page.locator(".review-step")
        steps.last.locator("[name=name]").fill("End")
        steps.last.locator("[name=selector]").fill("footer")
        steps.last.locator("[name=action]").select_option("scroll")
        steps.last.locator("[data-edit=up]").click()
        self.assertEqual(self.download_plan()["steps"], [
            {"name": "End", "action": "scroll", "selector": "footer"},
            {"name": name, "action": "text", "selector": "h1", "text": "Library"},
        ])
        self.assertFalse(page.locator("#reviewSteps img").count())
        steps.first.locator("[data-edit=down]").click()
        steps.last.locator("[data-edit=remove]").click()
        steps.first.locator("[name=action]").select_option("visible")
        self.assertTrue(steps.first.locator("[name=text]").is_hidden())
        self.assertEqual(self.download_plan()["steps"], [{"name": name, "action": "visible", "selector": "h1"}])
        for _ in range(7):
            page.locator("#reviewAdd").click()
        self.assertEqual(steps.count(), 8)
        self.assertTrue(page.locator("#reviewAdd").is_disabled())
        self.assertIsNone(page.evaluate("window.fired"))

    def test_review_small_screens(self):
        page = self.page
        page.set_viewport_size({"width": 320, "height": 520})
        for language in ("zh", "en"):
            page.goto(HTML.as_uri() + "#" + language)
            page.reload()
            page.locator("#review").click()
            page.locator("#reviewCampus").click()
            first = page.locator(".review-step").first
            first.locator("[name=action]").select_option("text")
            first.locator("[name=text]").fill("Dusk")
            self.assertTrue(page.evaluate("document.documentElement.scrollWidth<=innerWidth"))
            self.assertTrue(page.locator("#reviewDialog,#reviewBody,.review-step").evaluate_all(
                "els => els.every(el => el.scrollWidth <= el.clientWidth)"))
            self.assertEqual(self.download_plan()["steps"][0]["text"], "Dusk")
            page.keyboard.press("Escape")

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
