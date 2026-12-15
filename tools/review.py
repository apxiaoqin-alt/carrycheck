"""Run explicit interactions on a trusted local page, with portable evidence."""
import argparse
import base64
from contextlib import suppress
import json
from pathlib import Path
import re
import sys

VERSION = "0.2.0"
TOOL_DIR = Path(__file__).resolve().parent
PRESETS = [
    {"name": "Desktop", "width": 1366, "height": 768},
    {"name": "Phone", "width": 390, "height": 844},
]
ACTIONS = ("click", "visible", "text", "scroll")
SLOT = "/* REPORT_DATA */"


def fields(data, keys, location):
    if not isinstance(data, dict) or set(data) != set(keys):
        raise ValueError(f"{location} requires exactly {', '.join(keys)}.")


def short_string(value, maximum, label):
    if (not isinstance(value, str) or not value.strip() or len(value) > maximum
            or not value.isprintable() or any(0xD800 <= ord(c) <= 0xDFFF for c in value)):
        raise ValueError(f"{label} requires 1 to {maximum} printable characters.")
    return value.strip()


def validate_plan(data):
    """Accept only a small declarative language. There is no arbitrary script step."""
    fields(data, ["version", "viewports", "steps"], "The plan")
    if type(data["version"]) is not int or data["version"] != 1:
        raise ValueError("Only review plan version 1 is supported.")
    views, steps = data["viewports"], data["steps"]
    if not isinstance(views, list) or not 1 <= len(views) <= 3:
        raise ValueError("Select one to three viewports.")
    if not isinstance(steps, list) or len(steps) > 8:
        raise ValueError("Use an array of up to eight steps.")
    clean = {"version": 1, "viewports": [], "steps": []}
    names = set()
    for n, item in enumerate(views, 1):
        where = f"Viewport {n}"
        fields(item, ["name", "width", "height"], where)
        name = short_string(item["name"], 60, where + " name")
        if name.casefold() in names:
            raise ValueError("Viewport names must be distinct.")
        names.add(name.casefold())
        if any(type(item[k]) is not int or not 240 <= item[k] <= 1920 for k in ("width", "height")):
            raise ValueError(f"{where} dimensions must be integers from 240 to 1920.")
        if item["width"] * item["height"] > 2_100_000:
            raise ValueError(f"{where} must not exceed 2.1 million pixels.")
        clean["viewports"].append({**item, "name": name})
    for n, item in enumerate(steps, 1):
        where = f"Step {n}"
        if not isinstance(item, dict) or item.get("action") not in ACTIONS:
            raise ValueError(f"{where} requires one of {', '.join(ACTIONS)}.")
        action = item["action"]
        fields(item, ["name", "action", "selector"] + (["text"] if action == "text" else []), where)
        name = short_string(item["name"], 60, where + " name")
        selector = short_string(item["selector"], 300, where + " CSS selector")
        if ">>" in selector or re.search(
            r"^(?:css|xpath|text|id|role)\s*=|:(?:has-text|text(?:-is|-matches)?|visible|"
            r"nth-match|right-of|left-of|above|below|near|playwright[-\w]*)(?:\(|\b)",
            selector, re.IGNORECASE,
        ):
            raise ValueError(f"{where} requires a plain CSS selector.")
        step = {"name": name, "action": action, "selector": selector}
        if action == "text":
            step["text"] = short_string(item["text"], 200, where + " text")
        clean["steps"].append(step)
    return clean


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Review plan contains a duplicate field.")
        result[key] = value
    return result


def read_plan(path):
    if path is None:
        return {"version": 1, "viewports": PRESETS, "steps": []}
    if not path.is_file() or path.stat().st_size > 65536:
        raise ValueError("Supply a review plan JSON file up to 64 KiB.")
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_keys)
    except (UnicodeError, ValueError, RecursionError):
        raise ValueError("Check the review plan for invalid UTF-8, JSON or duplicate fields.") from None
    return validate_plan(data)


def summarize(viewports):
    counts = dict.fromkeys(("pass", "warn", "fail", "skip"), 0)
    for view in viewports:
        for step in view["steps"]:
            counts[step["status"]] += 1
    status = "fail" if counts["fail"] or counts["skip"] else "warn" if counts["warn"] else "pass"
    return {"version": 1, "appVersion": VERSION, "status": status,
            "counts": counts, "viewports": viewports}


def render_report(result, directory):
    template = (TOOL_DIR / "review-report.html").read_text(encoding="utf-8")
    if template.count(SLOT) != 1:
        raise ValueError("The offline report template is incomplete.")

    def with_image(step):
        name = step["screenshot"]
        if not name:
            return step
        if not re.fullmatch(r"[0-9]{2}-[0-9]{2}\.png", name):
            raise ValueError("Unexpected screenshot name.")
        raw = (directory / name).read_bytes()
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("Unexpected screenshot format.")
        return {**step, "screenshot": "data:image/png;base64," + base64.b64encode(raw).decode("ascii")}

    portable = {**result, "viewports": [
        {**v, "steps": [with_image(s) for s in v["steps"]]} for v in result["viewports"]
    ]}
    payload = json.dumps(portable, separators=(",", ":")).replace("<", "\\u003c")
    return template.replace(SLOT, payload)


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("entry", type=Path, help="trusted local HTML file (executes its scripts)")
    parser.add_argument("--plan", type=Path, help="JSON plan from the CarryCheck browser app")
    parser.add_argument("--out", type=Path, default=Path("review-output"), help="new evidence directory")
    parser.add_argument("--browser", type=Path, help="Chrome or Chromium executable")
    parser.add_argument("--timeout-ms", type=int, default=5000, help="per operation, 100..30000")
    parser.add_argument("--wait-ms", type=int, default=250, help="settling time for each capture, 0..3000")
    parser.add_argument("--json", action="store_true", help="write results to stdout as JSON")
    parser.add_argument("--strict", action="store_true", help="return exit code 1 for warnings too")
    return parser.parse_args(argv)


def check_options(args):
    for path in (args.entry, args.plan, args.out, args.browser):
        if path and str(path).replace("\\", "/").startswith("//"):
            raise ValueError("Select local files and a local output directory.")
    if not args.entry.is_file() or args.entry.suffix.lower() not in (".html", ".htm", ".xhtml"):
        raise ValueError("Select a trusted local HTML file.")
    if args.browser and not args.browser.is_file():
        raise ValueError("The selected browser executable is missing.")
    if not 100 <= args.timeout_ms <= 30000 or not 0 <= args.wait_ms <= 3000:
        raise ValueError("Use --timeout-ms 100..30000 and --wait-ms 0..3000.")
    if args.out.exists() or not args.out.parent.is_dir():
        raise ValueError("Choose a new output directory under an existing parent.")


def execute(args):
    check_options(args)
    plan = read_plan(args.plan)
    try:
        from playwright.sync_api import BrowserContext, Error
        if __package__:
            from .runner import run
        else:
            from runner import run
    except ImportError:
        raise ValueError("Install Playwright for Python 1.48+ and keep the tools folder intact.") from None
    if not hasattr(BrowserContext, "route_web_socket"):
        raise ValueError("Install Playwright for Python 1.48 or later.")
    if not (TOOL_DIR / "review-report.html").is_file():
        raise ValueError("Missing review-report.html next to the runner.")
    args.out.mkdir(mode=0o700)
    try:
        views = run(plan, args.entry.resolve(), args.out.resolve(), browser=args.browser,
                    timeout_ms=args.timeout_ms, wait_ms=args.wait_ms)
    except (Error, ValueError, OSError) as exc:
        # Let a first-time user install Chromium and retry the same command.
        # rmdir only succeeds when the directory contains no evidence.
        with suppress(OSError):
            args.out.rmdir()
        if not isinstance(exc, Error):
            raise
        raise ValueError("Chromium could not complete the run. Check the browser installation and page.") from None
    if len(views) != len(plan["viewports"]) or any(len(v["steps"]) != len(plan["steps"])+1 for v in views):
        raise ValueError("Incomplete browser run. Review the browser installation and re-run.")
    result = summarize(views)
    with (args.out / "results.json").open("x", encoding="utf-8", newline="\n") as f:
        json.dump(result, f, indent=2)
        f.write("\n")
    with (args.out / "report.html").open("x", encoding="utf-8", newline="\n") as f:
        f.write(render_report(result, args.out))
    return result


def main(argv=None):
    args = parse_args(argv)
    try:
        result = execute(args)
    except (OSError, ValueError) as exc:
        message = "Unable to read or write a local file." if isinstance(exc, OSError) else str(exc)
        print(json.dumps({"status": "error", "error": message}) if args.json else "ERROR  " + message,
              file=sys.stdout if args.json else sys.stderr)
        return 2
    if args.json:
        print(json.dumps(result))
    else:
        print("CarryCheck", VERSION, result["status"].upper(),
              " ".join(f"{key}={count}" for key, count in result["counts"].items()))
        for i, view in enumerate(result["viewports"], 1):
            for j, step in enumerate(view["steps"]):
                for issue in step["issues"]:
                    print(f"View {i}, step {j}  {issue['level']}  {issue['code']}")
        print("Open report.html in the new output directory. Review screenshots before sharing.")
    return int(result["status"] == "fail" or (args.strict and result["status"] == "warn"))


if __name__ == "__main__":
    sys.exit(main())
