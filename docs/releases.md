# Publishing the offline app

Users can download [the HTML app](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck.html), [the kit](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck-offline.zip) and [checksums](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/SHA256SUMS.txt) without logging in. The workflow artifact is an intermediate build for maintainers.

## Check a release locally

Use Node.js 20+ and the optional [browser test dependencies](../tools/README.md) in a clean checkout.

```sh
node --test
node scripts/build.mjs
node bin/carrycheck.mjs dist --entry CarryCheck.html --strict
python -m unittest discover -s tools -v
npm run package:offline
```

The packaging script writes three files to `dist/release` from an explicit list of inputs. It ignores unrelated files in the build directory. Extract the kit elsewhere, turn off networking and open `CarryCheck.html`. Open the feedback panel and save a local template. Test the bundled `campus.zip` and `example-report.html`. Follow the [runner instructions](../tools/README.md) to execute the bundled plan against the extracted campus. Review the report offline. Avoid committing any local output or adding a report from a private project to a release.

The separate `CarryCheck-review.html` release example contains real screenshots and timings from a fresh CI run of the public campus example. It is built only for a release, outside the deterministic three-file build. Its digest is checked independently against the published asset metadata. Screenshots and timings may vary across Chromium versions.

To verify the reproducible build, put its HTML, ZIP and checksum manifest together. Run `sha256sum -c SHA256SUMS.txt` on Linux or `shasum -a 256 -c SHA256SUMS.txt` on macOS. On Windows, use `Get-FileHash CarryCheck.html, CarryCheck-offline.zip -Algorithm SHA256` and compare the values with the manifest. File names stay constant across releases. To pin a version, use its specific download links from the [releases page](https://github.com/apxiaoqin-alt/carrycheck/releases).

## Publish from main

1. Review the release notes, demo and contributor links. Bump the stable version in `package.json`, `web/index.html`, `bin/carrycheck.mjs` and `tools/review.py` together. Update [the changelog](../CHANGELOG.md).
2. On a push to the upstream `main` branch, the workflow compares the version to the first parent. It only selects a stable version increase. Keep the bump in the last commit of a multi-commit push, or merge it in a pull request.
3. Linux and Windows core checks and the Chromium suite must pass. The publish job alone has write access. It checks the current tip, verifies the files from that run and creates a GitHub Release at the tested SHA. Pull requests and forks cannot run this job.
4. A separate job with no repository permissions downloads the versioned and latest assets without authentication. It verifies the manifest digest from the tested build, both file hashes, the copy of the app inside the kit and the separate browser report. Check that this job passed before sharing the links.

## Recovery

Inspect [the workflow](../.github/workflows/ci.yml), existing tags and draft releases before retrying. A network interruption can leave a draft. Do not move a tag or replace published assets. If the version is still unused, rerun the workflow manually on `main` with **publish** selected. A matching published tag at exactly the tested commit is verified again without rewriting the release. If the public bytes are wrong or the tag points at a different commit, fix the build and bump the patch version.
