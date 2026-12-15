# Contribute to CarryCheck

[中文指南](CONTRIBUTING.zh-CN.md) · [Project overview](README.md) · [Search existing reports](https://github.com/apxiaoqin-alt/carrycheck/issues?q=is%3Aissue)

You can help by trying a page, clarifying a confusing instruction, translating a label or fixing a bug. English and Chinese reports are welcome. Reading public reports needs no GitHub account. Sign in to post a comment, open an issue or send a pull request.

## Pick a starting point

| What happened? | Where to go |
| --- | --- |
| A missing texture went unnoticed, or an existing file was flagged. | [Report an incorrect result](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=incorrect-result.yml) |
| The app won't open, ZIP export fails or a CLI command crashes. | [Report a tool failure](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=bug.yml) |
| You need a new rule or have a suggestion for the interface or docs. | [Suggest an improvement](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=feature.yml) |

If someone already reported it, add any new details to that thread. When a public report would reveal a security problem, follow [private reporting guidance](SECURITY.md).

## Try a first check without writing code

1. Open the standalone app using the [quick start](README.md). Select the missing CSS image in the built-in demo and check that the reference path leads through `styles/view.css`.
2. Choose **View fixed version** and **Pack ZIP**. Extract the ZIP in a new folder. Disconnect from the network, open `index.html` and switch between day and dusk.
3. If a step fails, mention which one, your CarryCheck version, browser and OS, and what appeared. For a wording improvement, quote the current label and propose a replacement.

Issues and pull requests are public. Share only examples you can redistribute. Replace project names, internal URLs, credentials and personal paths with placeholders. Check screenshots and log excerpts. Keep private builds and raw reports out of public threads.

## Submit a change

Fork the repository, create a branch and keep the change focused. For a translation or documentation correction, use GitHub's editor and check the rendered links. For code changes, use Node.js 20+ from the project root. The core has no npm dependencies.

```sh
node --test
node scripts/build.mjs
node bin/carrycheck.mjs dist --entry CarryCheck.html --strict
```

- Reproduce the problem with a small test. Put parser cases in `test/extract.test.mjs` and path resolution cases in `test/audit.test.mjs`. Include a counterexample for a new rule. See [coverage](docs/coverage.md).
- Keep static checks offline and avoid executing the input. If changing module exports, update the single-file builder and its tests. Check both interface languages when changing user-facing text.
- For browser changes, follow [Playwright setup](tools/README.md), build the HTML, then run `python -m unittest discover -s tools -v`. Use trusted fixtures only.

[Open a pull request](https://github.com/apxiaoqin-alt/carrycheck/compare) targeting `main`. Choose **compare across forks** if needed. Explain the visible change, link any relevant issue and list what you verified or could not test. Contributions use the [MIT license](LICENSE).

## For maintainers

Reproduce reports with a reduced example, keep regression tests with fixes and document behavior changes. Follow the [release guide](docs/releases.md) when preparing a version.
