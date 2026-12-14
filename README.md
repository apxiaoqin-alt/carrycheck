# CarryCheck

[中文说明](README.zh-CN.md) · [Rule coverage](docs/coverage.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

Check an HTML handoff before you send it. CarryCheck follows references from one entry page through CSS, JavaScript, SVG, JSON glTF and GLB 2.0 metadata. It tells you which source line needs a file, whether the name matches on a case-sensitive machine, and which requests still need a network.

A campus viewer can load fine on the author's laptop while its textures live outside the folder. For example, `index.html` loads `js/view.js`, the script requests `models/campus.gltf`, and the model points at `textures/roof.png`. If the texture is missing, the report leads back to the model and shows the resolved filename `models/textures/roof.png`.

## Try it in a browser

**Download the standalone app.** Sign in to GitHub and open the [CarryCheck workflow](https://github.com/apxiaoqin-alt/carrycheck/actions/workflows/ci.yml). Select a successful run on `main`, then download `carrycheck-offline` from **Artifacts**. Extract it and open `CarryCheck.html`. The archive also includes a sample report and the campus demo.

The core and CLI need Node.js 20+ and no third-party packages. From the project root run the following command once.

```sh
node scripts/build.mjs
```

Open **dist/CarryCheck.html** directly in a modern desktop browser. That single file also works on computers without Node. The bilingual demo deliberately contains a network dependency, a case mismatch and a missing CSS image. Choose **View fixed version**, then **Pack ZIP**. Extract the five files and open `index.html` to switch between day and dusk. The unrelated `notes.txt` stays behind.

Choose **Open folder** for a local project. Select the HTML entry if the folder contains several. **Open HTML** is for self-contained pages. Browsers cannot inspect sibling files from a single file selection. The static pass reads local bytes without running project scripts or fetching URLs.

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

The scanner recognizes a practical subset of HTML, CSS and JavaScript. It can miss navigation links, runtime-generated paths and assets inside opaque payloads. ZIP contains only traced files. Check the extracted result on the target device and exercise interactions that load more data. For trusted pages the [optional Chromium check](tools/README.md) runs an offline first-load test.

```sh
node --test
node scripts/build.mjs
node bin/carrycheck.mjs dist --entry CarryCheck.html --strict
```

Bug reports with a tiny, redistributable failing page are especially useful. See [the contribution guide](CONTRIBUTING.md) for the test and release workflow.
