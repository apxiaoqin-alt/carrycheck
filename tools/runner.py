"""Run validated interaction plans on trusted builds in offline Chromium."""

from collections import Counter
from contextlib import suppress
from time import monotonic

if __package__:
    from .smoke import launch_browser, offline_context
else:
    from smoke import launch_browser, offline_context


_EVENTS = {
    "BLOCKED_REQUEST": "Network requests blocked",
    "BLOCKED_SOCKET": "WebSocket attempts intercepted",
    "FAILED_REQUEST": "Failed resource requests",
    "PAGE_ERROR": "Uncaught JavaScript exceptions",
    "CONSOLE_ERROR": "Console errors",
    "DIALOG_DISMISSED": "Browser dialogs dismissed",
}
_WARNINGS = {"HORIZONTAL_OVERFLOW", "EMPTY_PAGE", "DIALOG_DISMISSED"}
_BUDGET_SECONDS = 300

# Pass selectors and text as values. No plan fields become JavaScript source.
_TEXT_VISIBLE = """([selector, expected]) => {
  let nodes;
  try { nodes = document.querySelectorAll(selector); }
  catch { return "invalid"; }
  if (nodes.length > 1) return "ambiguous";
  const node = nodes[0];
  if (!node || getComputedStyle(node).visibility !== "visible") return false;
  const box = node.getBoundingClientRect();
  return box.width > 0 && box.height > 0 &&
    (node.innerText ?? node.textContent ?? "").includes(expected);
}"""

# Return counts and flags only. A canvas, media surface, styled block or shadow
# host may be useful without any text, so err on the side of skipping a warning.
_INSPECT = """() => {
  const root = document.documentElement, body = document.body;
  if (!root) return false;
  const overflow = Math.max(root.scrollWidth,
    document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth;
  let broken = 0;
  for (const image of document.images) {
    if ((image.currentSrc || image.hasAttribute("src") || image.srcset) &&
        image.complete && !image.naturalWidth) broken++;
  }
  let empty = !body || !body.innerText?.trim();
  if (empty && body) {
    const nodes = body.getElementsByTagName("*");
    if (nodes.length > 2000) empty = false;
    for (const el of [root, body, ...(empty ? nodes : [])]) {
      if (!empty) break;
      const style = getComputedStyle(el);
      if (style.visibility !== "visible" || style.display === "none") continue;
      if (style.backgroundImage !== "none" || el.shadowRoot || el.localName.includes("-")) {
        empty = false;
      } else if (el !== root && el !== body) {
        const box = el.getBoundingClientRect();
        if (box.width && box.height &&
            (el.matches("canvas,svg,img,video,audio,iframe,object,embed,input,button,textarea,select,meter,progress,hr") ||
             style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.boxShadow !== "none" ||
             parseFloat(style.borderTopWidth) > 0)) empty = false;
      }
    }
  }
  return {broken, overflow, empty};
}"""


def _issue(code, detail):
    return {"level": "warning" if code in _WARNINGS else "error", "code": code, "detail": detail}


def _record(step):
    return {"name": step["name"], "action": step["action"], "status": "skip",
            "ms": 0, "screenshot": None, "issues": []}


def _perform(page, step, entry, timeout):
    action = step["action"]
    if action == "load":
        page.goto(entry.as_uri(), wait_until="load", timeout=timeout)
        return
    selector = step["selector"]
    target = page.locator("css=" + selector)
    if action == "click":
        target.click(timeout=timeout)
    elif action == "visible":
        target.wait_for(state="visible", timeout=timeout)
    elif action == "scroll":
        target.scroll_into_view_if_needed(timeout=timeout)
    elif action == "text":
        state = page.wait_for_function(_TEXT_VISIBLE, arg=[selector, step["text"]], timeout=timeout)
        if state.json_value() is not True:
            raise ValueError("Invalid or ambiguous selector.")
    else:
        raise ValueError("Unsupported plan action.")


def _time_left(deadline, desired):
    remaining = int((deadline - monotonic()) * 1000)
    if remaining <= 0:
        raise TimeoutError
    return min(remaining, desired)


def _step(page, step, record, entry, output, filename, events, deadline, timeout_ms, wait_ms):
    """Return False if later steps no longer have a reliable starting state."""
    from playwright.sync_api import Error, TimeoutError as BrowserTimeout

    begin = monotonic()
    issues = record["issues"]
    proceed = True
    loading = step["action"] == "load"
    try:
        try:
            _perform(page, step, entry, _time_left(deadline, timeout_ms))
        except BrowserTimeout:
            issues.append(_issue("LOAD_TIMEOUT" if loading else "STEP_TIMEOUT",
                                 "Page load timed out." if loading else "Action timed out."))
            proceed = False
        except (Error, ValueError):
            issues.append(_issue("LOAD_FAILED" if loading else "STEP_FAILED",
                                 "Could not open the entry." if loading else
                                 "Action failed. Check the selector and page state."))
            proceed = False

        # Even if a required action failed, preserve the page in its failure state.
        if wait_ms:
            page.wait_for_timeout(_time_left(deadline, wait_ms))
        try:
            stats = page.wait_for_function(_INSPECT, timeout=_time_left(deadline, 3000)).json_value()
            if (not isinstance(stats, dict) or type(stats.get("broken")) is not int
                    or type(stats.get("overflow")) is not int or type(stats.get("empty")) is not bool):
                raise ValueError
            if stats["broken"]:
                issues.append(_issue("BROKEN_IMAGE", f"Broken images: {stats['broken']}."))
            if stats["overflow"] > 2:
                issues.append(_issue("HORIZONTAL_OVERFLOW",
                                     f"Content exceeds the viewport by {stats['overflow']} px."))
            if stats["empty"]:
                issues.append(_issue("EMPTY_PAGE", "No visible text or recognizable content found."))
        except (Error, ValueError):
            issues.append(_issue("INSPECTION_FAILED", "Could not inspect the document."))
            proceed = False
        try:
            png = page.screenshot(type="png", animations="disabled",
                                  timeout=_time_left(deadline, 5000))
            with (output / filename).open("xb") as stream:
                stream.write(png)
            record["screenshot"] = filename
        except (Error, OSError):
            issues.append(_issue("SCREENSHOT_FAILED", "Could not save the viewport image."))
            proceed = False
    except TimeoutError:
        issues.append(_issue("RUN_TIMEOUT", "The overall time budget was exhausted."))
        proceed = False
    except Error:
        issues.append(_issue("PAGE_CLOSED", "The test page is no longer available."))
        proceed = False

    for code, label in _EVENTS.items():
        if events[code]:
            issues.append(_issue(code, f"{label}: {events[code]}."))
    record["ms"] = round((monotonic() - begin) * 1000)
    record["status"] = ("fail" if any(i["level"] == "error" for i in issues)
                        else "warn" if issues else "pass")
    return proceed


def _viewport(browser, index, viewport, steps, entry, output, deadline, timeout_ms, wait_ms):
    from playwright.sync_api import Error

    records = [_record(step) for step in steps]
    result = {**viewport, "steps": records}
    current = records[0]
    if monotonic() >= deadline:
        current.update(status="fail", issues=[_issue("RUN_TIMEOUT", "No time left to open the page.")])
        return result
    events = Counter()

    def count(code, _detail):
        events[code] += 1

    def console(message):
        if message.type == "error":
            events["CONSOLE_ERROR"] += 1

    def dismiss(dialog):
        events["DIALOG_DISMISSED"] += 1
        with suppress(Error):
            dialog.dismiss()

    context = None
    try:
        size = {"width": viewport["width"], "height": viewport["height"]}
        context = offline_context(browser, size, timeout_ms, count)
        context.on("console", console)
        context.on("dialog", dismiss)
        page = context.new_page()
        page.emulate_media(reduced_motion="reduce")
        for number, (step, current) in enumerate(zip(steps, records)):
            events.clear()
            filename = f"{index:02d}-{number:02d}.png"
            if not _step(page, step, current, entry, output, filename, events,
                         deadline, timeout_ms, wait_ms):
                break
    except Error:
        current.update(status="fail", issues=[_issue("VIEWPORT_FAILED", "Browser context failed.")])
    finally:
        if context:
            with suppress(Error):
                context.close()
    return result


def run(plan, entry, output, browser=None, timeout_ms=5000, wait_ms=250):
    """Run a validated plan with an existing empty output directory and trusted entry."""
    try:
        from playwright.sync_api import BrowserContext, Error, sync_playwright
    except ImportError:
        raise ValueError("Install Playwright for Python 1.48 or later.") from None
    if not hasattr(BrowserContext, "route_web_socket"):
        raise ValueError("Install Playwright for Python 1.48 or later.")
    if not (1 <= timeout_ms <= 120000 and 0 <= wait_ms <= 30000):
        raise ValueError("Use timeout_ms 1..120000 and wait_ms 0..30000.")
    steps = [{"name": "Initial load", "action": "load"}, *plan["steps"]]
    entry = entry.resolve()
    try:
        with sync_playwright() as runtime:
            chromium = launch_browser(runtime, browser)
            try:
                deadline = monotonic() + _BUDGET_SECONDS
                return [_viewport(chromium, index, size, steps, entry, output,
                                  deadline, timeout_ms, wait_ms)
                        for index, size in enumerate(plan["viewports"], start=1)]
            finally:
                with suppress(Error):
                    chromium.close()
    except (Error, OSError):
        raise ValueError("Could not run Chromium. Check Playwright and the browser installation.") from None
