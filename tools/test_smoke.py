"""Run with python -m unittest discover -s tools from the checkout."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


class SmokeTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.entry = self.root / "example #1.html"
        self.browser = os.environ.get("CARRYCHECK_BROWSER")

    def run_check(self, expected, *args):
        command = [sys.executable, str(Path(__file__).with_name("smoke.py")),
                   str(self.entry), "--json", "--wait-ms", "200", *args]
        if self.browser:
            command.extend(["--browser", self.browser])
        result = subprocess.run(command, capture_output=True, timeout=60, text=True)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")
        self.assertNotIn(self.root.name, result.stdout)
        self.assertNotIn("secret", result.stdout)
        return json.loads(result.stdout)

    def require_browser(self):
        if importlib.util.find_spec("playwright") is None:
            self.skipTest("Install playwright for the optional browser tests.")

    def test_invalid_input(self):
        self.assertEqual(self.run_check(2)["status"], "error")
        self.entry.write_text("<h1>Example</h1>", encoding="utf-8")
        self.run_check(2, "--wait-ms", "-10")
        prior = self.root / "existing.png"
        prior.write_bytes(b"keep")
        self.run_check(2, "--screenshot", str(prior))
        self.assertEqual(prior.read_bytes(), b"keep")

    def test_local_build(self):
        self.require_browser()
        (self.root / "app.js").write_text(
            "setTimeout(() => { document.querySelector('h1').hidden = false; }, 80);",
            encoding="utf-8",
        )
        self.entry.write_text(
            "<h1 hidden>Offline</h1><script src='app.js'></script>", encoding="utf-8",
        )
        shot = self.root / "result.png"
        report = self.run_check(0, "--expect", "h1", "--screenshot", str(shot))
        self.assertEqual(report, {"status": "pass", "issues": []})
        self.assertTrue(shot.read_bytes().startswith(b"\x89PNG"))

    def test_blocked_and_broken(self):
        self.require_browser()
        self.entry.write_text("""
            <img src="missing.png?secret=1">
            <img src="data:image/png,invalid">
            <script>
                fetch("https://example.invalid/secret?secret=1").catch(() => {});
                new WebSocket("wss://example.invalid/secret");
                throw new Error("secret");
            </script>
            """, encoding="utf-8")
        report = self.run_check(1, "--expect", "#missing", "--timeout-ms", "1500")
        self.assertEqual(report["status"], "fail")
        codes = {issue["code"] for issue in report["issues"]}
        self.assertTrue({"BROKEN_IMAGE", "FAILED_REQUEST", "BLOCKED_REQUEST",
                         "BLOCKED_SOCKET", "PAGE_ERROR", "EXPECTED_ELEMENT"} <= codes, report)


if __name__ == "__main__":
    unittest.main()
