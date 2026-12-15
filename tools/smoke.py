"""Exercise a trusted local HTML build in a fresh, offline Chromium context."""

import argparse
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit
from urllib.request import url2pathname


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("entry", type=Path, help="trusted local .html or .htm file")
    parser.add_argument("--browser", type=Path, help="path to Chrome or Chromium")
    parser.add_argument("--expect", metavar="CSS", help="wait for a visible element")
    parser.add_argument("--wait-ms", default=500, type=int, help="extra observation time")
    parser.add_argument("--timeout-ms", default=10000, type=int, help="limit per operation")
    parser.add_argument("--screenshot", type=Path, help="new PNG path for the viewport")
    parser.add_argument("--json", action="store_true", help="emit one JSON object")
    return parser.parse_args(argv)


def validate(args):
    if not (0 <= args.wait_ms <= 30000 and 1 <= args.timeout_ms <= 120000):
        raise ValueError("Use wait-ms 0..30000 and timeout-ms 1..120000.")
    if args.expect is not None and not args.expect.strip():
        raise ValueError("Supply a CSS selector to --expect.")
    for path in (args.entry, args.browser, args.screenshot):
        if path and str(path).replace("\\", "/").startswith("//"):
            raise ValueError("Use local paths only.")
    if not args.entry.is_file() or args.entry.suffix.lower() not in (".html", ".htm"):
        raise ValueError("Entry must be an existing local HTML file.")
    if args.browser and not args.browser.is_file():
        raise ValueError("Check --browser. The executable was not found.")
    if args.screenshot and (
        args.screenshot.suffix.lower() != ".png"
        or not args.screenshot.parent.is_dir()
        or args.screenshot.exists()
    ):
        raise ValueError("Use a new .png file in an existing directory.")


def resource_label(url, root):
    """Keep relative paths and hostnames, discard credentials, queries and fragments."""
    try:
        parsed = urlsplit(url)
        if parsed.scheme == "file":
            if parsed.netloc:
                return "[nonlocal file]"
            local = Path(url2pathname(parsed.path))
            if not local.is_relative_to(root) or ".." in local.parts:
                return "[outside entry directory]"
            label = local.relative_to(root).as_posix()
        elif parsed.hostname:
            label = f"{parsed.scheme}://{parsed.hostname}"
        elif parsed.scheme:
            label = parsed.scheme + ":"
        else:
            label = unquote(parsed.path.rsplit("/", 1)[-1])
        return "".join(c for c in label if c.isprintable())[:180]
    except (ValueError, OSError):
        return "[resource]"


def launch_browser(playwright, executable=None):
    return playwright.chromium.launch(
        executable_path=str(executable.resolve()) if executable else None,
        headless=True,
        args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND",
              "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    )


def offline_context(browser, viewport, timeout_ms, record, root=None):
    """Start fresh. Omit root for diagnostics that collect event counts only."""
    context = browser.new_context(
        offline=True, service_workers="block", accept_downloads=False, viewport=viewport,
    )
    context.set_default_timeout(timeout_ms)

    def local(url):
        return (url.startswith(("file:///", "data:", "blob:", "about:"))
                and not url.startswith("file:////"))

    def intercept(route):
        url = route.request.url
        if local(url):
            route.continue_()
        else:
            record("BLOCKED_REQUEST", resource_label(url, root) if root else "")
            route.abort("internetdisconnected")

    def reject_socket(socket):
        # Route locally without a server connection. Calling close() synchronously
        # in a socket route can deadlock Playwright's dispatcher.
        record("BLOCKED_SOCKET", resource_label(socket.url, root) if root else "")

    def request_failed(request):
        if local(request.url):
            label = resource_label(request.url, root) if root else ""
            reason = request.failure or ""
            if not re.fullmatch(r"net::[A-Z_0-9]+", reason):
                reason = "load failed"
            record("FAILED_REQUEST", f"{label} ({reason})")
        elif request.failure != "net::ERR_INTERNET_DISCONNECTED":
            # Some requests fail in Chromium before they reach the route handler.
            record("FAILED_REQUEST", resource_label(request.url, root) if root else "")

    def error_raised(event):
        if not root:
            record("PAGE_ERROR", "")
            return
        # Arbitrary error messages can contain document data. Print type and location only.
        error = event.error
        name = error.name if re.fullmatch(r"[A-Za-z]+Error|Error", error.name or "") else "Error"
        match = re.search(r":(\d+):(\d+)\)?(?:\n|$)", error.stack or "")
        suffix = f" at {match[1]}:{match[2]}" if match else ""
        record("PAGE_ERROR", name + suffix)

    context.route("**/*", intercept)
    context.route_web_socket("**/*", reject_socket)
    context.on("requestfailed", request_failed)
    context.on("weberror", error_raised)
    return context


def check(args, playwright):
    from playwright.sync_api import Error, TimeoutError as BrowserTimeout

    entry = args.entry.resolve()
    issues = {}

    def record(code, detail):
        issues[code, detail] = {"code": code, "detail": detail}

    browser = launch_browser(playwright, args.browser)
    try:
        context = offline_context(browser, {"width": 1366, "height": 768},
                                  args.timeout_ms, record, entry.parent)
        page = context.new_page()
        try:
            page.goto(entry.as_uri(), wait_until="load")
        except BrowserTimeout:
            record("LOAD_TIMEOUT", "Page load exceeded the time limit.")
        except Error:
            record("LOAD_FAILED", "Chromium could not open the entry.")
        if args.expect:
            try:
                page.locator("css=" + args.expect).first.wait_for(state="visible")
            except BrowserTimeout:
                record("EXPECTED_ELEMENT", "First matching element did not become visible.")
            except Error:
                raise ValueError("Check --expect. The selector could not be evaluated.") from None
        page.wait_for_timeout(args.wait_ms)
        broken = page.evaluate("""() => Array.from(document.images)
            .filter(img => (img.currentSrc || img.hasAttribute('src') || img.srcset)
                && img.complete && !img.naturalWidth)
            .map(img => img.currentSrc || img.getAttribute('src') || '')""")
        for url in broken:
            record("BROKEN_IMAGE", resource_label(url, entry.parent) or "[empty source]")
        if args.screenshot:
            png = page.screenshot(type="png")
            with args.screenshot.open("xb") as output:
                output.write(png)
    finally:
        browser.close()
    return [issues[key] for key in sorted(issues)]


def main(argv=None):
    args = parse_args(argv)
    try:
        validate(args)
        try:
            from playwright.sync_api import BrowserContext, Error, sync_playwright
        except ImportError:
            raise ValueError("Install Playwright for Python 1.48 or later.") from None
        if not hasattr(BrowserContext, "route_web_socket"):
            raise ValueError("Install Playwright for Python 1.48 or later.")
        try:
            with sync_playwright() as runtime:
                issues = check(args, runtime)
        except Error:
            raise ValueError(
                "Chromium check failed. Verify Playwright >=1.48, the browser installation "
                "and that the page stays open."
            ) from None
    except (OSError, ValueError) as exc:
        message = "Could not read or write a local file." if isinstance(exc, OSError) else str(exc)
        if args.json:
            print(json.dumps({"status": "error", "error": message}))
        else:
            print(f"ERROR  {message}", file=sys.stderr)
        return 2
    status = "fail" if issues else "pass"
    if args.json:
        print(json.dumps({"status": status, "issues": issues}))
    else:
        print(f"{status.upper()}  {len(issues)} finding(s)")
        for issue in issues:
            print(f"{issue['code']}  {issue['detail']}")
    return int(bool(issues))


if __name__ == "__main__":
    raise SystemExit(main())
