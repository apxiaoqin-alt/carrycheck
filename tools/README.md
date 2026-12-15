# Offline browser check

Use this optional check on **trusted builds only**. It runs the page's JavaScript.
Run it on the extracted ZIP to catch missing files and browser-specific failures.
The static scanner and ZIP writer do not require Python or Playwright.

## 快速上手

在完整包根目录把 `campus.zip` 解压到 `campus`，确认有 `campus/index.html`。从源码运行时，示例入口在 `examples/campus/index.html`。用 Python 3.10 或更新版本执行下方命令。安装依赖需要联网。已有 Chrome 可跳过第二行，在运行命令末尾指定 `--browser "C:\Program Files\Google\Chrome\Application\chrome.exe"`。

```sh
python -m pip install "playwright>=1.48,<2"
python -m playwright install chromium
python tools/review.py campus/index.html --plan examples/campus-review.json --out review-output
```

打开 `review-output/report.html`，可以切换屏幕宽度，逐步核对截图，跳到异常位置。只分享该 HTML 就能保留全部截图。`results.json` 供程序读取，另有独立 PNG。截图和步骤名称可能包含隐私信息，分享前请检查。

要改用自己的页面，打开 `CarryCheck.html`，点击“浏览器验收”。为每步填写名称和能唯一定位元素的 CSS 选择器。可执行点击、滚动到元素、检查元素是否可见、检查文字是否包含指定内容。导出 `review-plan.json` 至完整包目录，将命令中的入口和计划路径改为你的文件，每次指定新的输出目录。省略 `--plan` 只检查两种宽度下的首屏。

**仅对可信页面执行**。浏览器会运行页面脚本，模拟离线状态，无法隔离操作系统和本地文件。手机宽度使用桌面 Chromium，触屏操作和视觉效果还需实机确认。

## Step-by-step review

Use Python 3.10+ in a virtual environment. The first two commands above install Playwright and Chromium. In an extracted kit, unzip `campus.zip` into `campus`, then use the third command. From a source checkout use the following command instead.

```sh
python tools/review.py examples/campus/index.html --plan examples/campus-review.json --out review-output
```

For your own page, export `review-plan.json` from **Browser checks** in the app, then replace both file paths. Choose a new directory on each run. Omit `--plan` to capture only the first load at 1366 × 768 and 390 × 844. The phone preset uses desktop Chromium at a narrow width, without touch or device emulation.

A plan is UTF-8 JSON up to 64 KiB. This example waits for confirmation after clicking a button.

```json
{
  "version": 1,
  "viewports": [{"name": "Desktop", "width": 1366, "height": 768}],
  "steps": [
    {"name": "Save", "action": "click", "selector": "#save"},
    {"name": "Confirmation", "action": "text", "selector": "#notice", "text": "Saved"}
  ]
}
```

- Choose one to three uniquely named viewports. Each dimension must be 240–1920 CSS pixels, up to 2.1 million pixels per viewport.
- Use up to eight steps and one plain CSS selector per step. Select a single element in the main document. Names allow 60 characters, selectors 300 and expected text 200. Use printable characters. Leading and trailing whitespace is trimmed.
- `click` waits for an actionable element and clicks it. `scroll` brings a target into view. `visible` waits for a visible element, which can be outside the current viewport. `text` waits for a visible element whose displayed text contains the case-sensitive substring. Only `text` takes a `text` field.
- The runner opens a fresh context for each width, requests reduced motion and disables animations during screenshots. It captures the initial page and each attempted step. A failed action skips the rest of that viewport. Other viewports still run if time remains.
- `--timeout-ms` limits each action (default 5000, range 100–30000). `--wait-ms` sets an observation delay before each capture (default 250, range 0–3000). The run has an overall soft budget of 300 seconds.

Open `report.html` offline, including on another machine. Use `#zh` or `#en` to select a language. The report embeds the screenshots. For automation read `results.json`, which references PNG files by relative name, or use `--json` for the same output on stdout. Diagnostics contain counts in place of raw console messages. **Screenshots, step names and viewport labels may disclose private data.**

Blocked requests and WebSockets, failed requests, console errors, uncaught exceptions, broken images, failed actions and missing captures fail a review. Horizontal overflow above 2 px, apparently empty documents and dismissed dialogs are warnings. The layout checks are heuristics. Inspect the images yourself, especially for WebGL and canvas pages.

Exit **0** means no failures. Exit **1** means a failure or, with `--strict`, any warning. Exit **2** indicates a usage, setup or execution problem. Invalid command-line syntax uses the standard Python usage message.

## Single-page smoke test

For a quick first-load check from the same environment, use the smaller command.

```sh
python tools/smoke.py dist/index.html --expect "#ready" --screenshot preview.png
python tools/smoke.py dist/index.html --json --wait-ms 2000
```

Replace the path with your own entry and choose a visible marker that only appears
after initialization. To use an installed browser, omit the Chromium download and
pass `--browser "C:\Program Files\Google\Chrome\Application\chrome.exe"` on Windows
or an equivalent executable path on your platform.

### How the smoke test works

1. A fresh headless Chromium context opens the local file at 1366 × 768 via
   `file://`, without a web server. It emulates offline mode, blocks service
   workers, aborts intercepted network requests and routes WebSockets locally
   without connecting to a server.
2. After page load, `--expect CSS` waits for the first matching element to become
   visible. Each navigation or selector wait uses `--timeout-ms` (default 10000,
   range 1–120000). An additional `--wait-ms` (default 500, range 0–30000)
   allows delayed operations to run.
3. The check reports blocked connections, failed requests, uncaught page
   exceptions, navigation or visibility failures and completed images with zero
   natural width in the main document. The optional viewport capture requires
   a new PNG path in an existing directory, including when checks fail.

Exit code **0** means no findings in the observation window. **1** indicates
findings. **2** indicates a usage, installation or execution problem.
With `--json`, a completed check writes a single object such as
`{"status":"fail","issues":[{"code":"BROKEN_IMAGE","detail":"cover.png"}]}`.
Malformed command-line arguments use the standard Python usage message.
Repeated identical findings are grouped. Reports keep hostnames and local
relative filenames but omit network paths, queries, raw exception messages and
stack traces. Review reports and screenshots before sharing.

## Scope

This is a browser simulation. It provides no OS-level network isolation or
filesystem confinement. Keep untrusted input out of this step, including
unreviewed pull requests. For isolation use a disposable environment with
networking disabled and no sensitive data. Chromium versions can disagree on
`navigator.onLine`, and a routed WebSocket can appear connected locally.
The smoke test covers initial load only. Neither command evaluates canvas pixels or verifies all future requests, unfinished lazy loads and routes. Root-relative URLs, modules or
`fetch()` can behave differently on an HTTP server.

## Tests

In a source checkout run `node scripts/build.mjs`, then `python -m unittest discover -s tools -v` with the dependencies above.
For an installed browser, set the `CARRYCHECK_BROWSER` environment variable
to the executable path for tests. Browser tests skip if Playwright is absent.
The fixtures are generated in temporary directories.
