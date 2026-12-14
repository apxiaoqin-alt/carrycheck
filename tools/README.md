# Offline browser check

Use this optional check on **trusted builds only**. It runs the page's JavaScript.
Run it on the extracted ZIP to catch missing files and browser-specific failures.
The static scanner and ZIP writer do not require Python or Playwright.

## Quick start

From the repository root, use Python 3.10+ in a virtual environment.
Installation downloads the browser and the Python dependency.

```sh
python -m pip install "playwright>=1.48,<2"
python -m playwright install chromium
python tools/smoke.py dist/index.html --expect "#ready" --screenshot preview.png
python tools/smoke.py dist/index.html --json --wait-ms 2000
```

Replace the path with your own entry and choose a visible marker that only appears
after initialization. To use an installed browser, omit the Chromium download and
pass `--browser "C:\Program Files\Google\Chrome\Application\chrome.exe"` on Windows
or an equivalent executable path on your platform.

## What happens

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
The check does not click, scroll, test canvas pixels, or verify future requests,
unfinished lazy loads and every route. Root-relative URLs, modules or
`fetch()` can behave differently on an HTTP server.

## Tests

Run `python -m unittest discover -s tools -v` with the dependencies above.
For an installed browser, set the `CARRYCHECK_BROWSER` environment variable
to the executable path for tests. Browser tests skip if Playwright is absent.
The fixtures are generated in temporary directories.
