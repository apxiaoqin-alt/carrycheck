# CarryCheck

[中文说明](README.zh-CN.md) · [Contribute](CONTRIBUTING.md) · [Coverage](docs/coverage.md) · [MIT](LICENSE)

Check an HTML handoff before sending it. CarryCheck traces local assets from one page through CSS, JavaScript, SVG, glTF and GLB 2.0 metadata. It shows where a missing file was requested and flags paths that might break on another machine.

**[Download CarryCheck.html](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck.html)** · **[Offline kit with examples](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck-offline.zip)** · [Download the sample browser report](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck-review.html) · [SHA-256](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/SHA256SUMS.txt) · [All releases](https://github.com/apxiaoqin-alt/carrycheck/releases)

No account, installation or server required. Save the HTML file and open it in a desktop browser. If you chose the ZIP, extract it first. The kit includes the same HTML app, a sample report, a campus demo and a bilingual quick start. Project files stay on your device.

## Try it in a minute

1. In the built-in demo, select **Missing file**. Follow the reference from `index.html` to the stylesheet and its missing image.
2. Choose **View fixed version** and **Pack ZIP**. Extract the archive, open `index.html` and try the day and dusk modes. Only five files are needed. The unrelated notes stay behind.
3. Use **Open folder** to scan a build of your own. **Open HTML** is for self-contained pages. A single file selection does not grant access to siblings.

## Verify an interaction at two widths

Open the sample browser report linked above. Switch between desktop and phone widths and inspect the dusk and daylight steps. Screenshots are embedded, so the report travels as a single HTML file.

To check a page of your own, open **Browser checks** in the app. Add clicks, scrolls, visibility checks or text assertions and export `review-plan.json`. Running a plan requires the offline kit, Python 3.10+, Playwright and Chromium. **Run trusted pages only.** This step executes page scripts.

To try the bundled plan, extract the kit and unzip `campus.zip` into `campus`. From the kit root, run the following commands. The first two need network access for initial installation.

```sh
python -m pip install "playwright>=1.48,<2"
python -m playwright install chromium
python tools/review.py campus/index.html --plan examples/campus-review.json --out review-output
```

Open `review-output/report.html` and inspect the screenshots before sharing. For your own build, replace the entry and plan paths and choose a new output directory. The phone preset resizes desktop Chromium. [Runner guide](tools/README.md).

## Feedback and first contributions

[Report a missed or incorrect result](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=incorrect-result.yml) · [Report a tool failure](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=bug.yml) · [Suggest an improvement](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=feature.yml)

Select **Feedback** in the app to save a Markdown template offline. Only the version and delivery mode are prefilled. Review and redact your example before posting. Creating an issue or submitting a pull request requires a GitHub account.

A short, reproducible example or a clearer translation can be a first contribution. [Read the guide](CONTRIBUTING.md), [browse existing issues](https://github.com/apxiaoqin-alt/carrycheck/issues) or [report a security concern privately](SECURITY.md).

## Build from source

The CLI and builder require Node.js 20+ and have no third-party runtime dependencies. Run `node scripts/build.mjs` to create `dist/CarryCheck.html`. For reproducible public downloads see [the release guide](docs/releases.md).

## Command line

```sh
node bin/carrycheck.mjs examples/campus --strict
node bin/carrycheck.mjs examples/campus --report review.html --pack handoff.zip
node bin/carrycheck.mjs examples/campus --entry index.html --mode site --json
```

| Option | Meaning |
| --- | --- |
| `--mode file` | Default. Simulate double-click delivery. Warn about local browser restrictions on modules, workers and fetch. |
| `--mode site` | Treat the selected folder as the origin root, including for paths that start with `/`. Remote dependencies still fail. |
| `--entry PATH` | Relative to the selected directory. Defaults to `index.html`. |
| `--strict` | Fail on warnings too. |
| `--json` | Print a [versioned result](docs/coverage.md#report-contract) to stdout. |
| `--report PATH` | Write a standalone interactive report containing paths, findings and the built-in sample. It excludes your source contents. |
| `--pack PATH` | With zero findings, write a deterministic ZIP of traced files only. The original files remain unchanged. |

Output paths must be new. Exit code **0** means the chosen check passed, **1** means there are blocking findings, and **2** indicates invalid input, an I/O error or another failure. Even without `--strict`, warnings block ZIP export.

## GitHub Actions

This repository includes a composite action. In a checkout of CarryCheck, the following steps audit the included sample. [The CI workflow](.github/workflows/ci.yml) checks the CLI and single-file app and runs browser tests separately. To reuse the action in another repository, check out a reviewed revision of CarryCheck into `tools/carrycheck`, change `uses: ./` to `uses: ./tools/carrycheck` and point `directory` at your build folder.

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: actions/setup-node@v7
    with:
      node-version: 24
  - uses: ./
    with:
      directory: examples/campus
      entry: index.html
      mode: file
      strict: 'true'
```

The action runs a static scan and emits up to 50 annotations. Review reports and CI logs for private filenames or URLs before sharing them.

## In another JavaScript project

```js
import { audit } from './src/audit.mjs'

const html = new TextEncoder().encode('<img src="missing.png">')
const result = await audit([
  { path: 'index.html', size: html.length, read: async () => html }
], { entry: 'index.html', mode: 'file' })
console.log(result.issues[0].code) // MISSING
```

## Limits and verification

The scanner recognizes a practical subset of HTML, CSS and JavaScript. It can miss navigation links, runtime-generated paths and assets inside opaque payloads. ZIP contains only traced files. Check the extracted result on the target device and exercise interactions that load more data. The [optional Chromium check](tools/README.md) only covers the entry and steps you choose. Check touch input and visual correctness on the target device.

```sh
node --test
node scripts/build.mjs
node bin/carrycheck.mjs dist --entry CarryCheck.html --strict
```

Bug reports with a tiny, redistributable failing page are especially useful. See [the contribution guide](CONTRIBUTING.md) for the test and release workflow.
