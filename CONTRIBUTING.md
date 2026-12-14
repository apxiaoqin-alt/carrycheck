# Contributing

A good first contribution is a small page that loads a resource CarryCheck misses. False positives are just as useful. Describe how you open it, what you expect, what happened and the smallest set of files that shows the difference. Use original or redistributable examples and remove personal data.

## Local workflow

1. Use Node 20+ and run `node --test` from the checkout. No npm install is required.
2. Add a regression test. Markup and literal extraction belong in `test/extract.test.mjs`. Resolution, contexts and limits belong in `test/audit.test.mjs`. Use tiny byte arrays for assets.
3. Keep the static pass offline and avoid running project code. A new rule needs a positive example and a nearby counterexample.
4. Run `node scripts/build.mjs` and `node bin/carrycheck.mjs dist --entry CarryCheck.html --strict`. Verify the built-in sample, fix toggle and ZIP export. Update both languages if UI wording changed.
5. For browser behavior, follow [the Playwright instructions](tools/README.md) and run `python -m unittest discover -s tools -v` after building. Tests can use an installed Chrome via the CARRYCHECK_BROWSER environment variable.

The single-file builder wraps the core modules in private scopes. Each core module has one named export and no external imports. Update the builder and browser tests when changing this boundary.

## Review and releases

- Classify reports as a missed dependency, false positive, packaging defect or usability problem. Ask for a reduced case when needed. Avoid requesting private builds.
- Review path resolution, new file reads, output compatibility, accessibility and both interface languages. Link test cases to the report they address. Explain intentional behavior changes in the changelog.
- Before tagging, run the checks in a clean checkout, inspect `npm pack --dry-run` and open the extracted sample in a browser with networking off. Compare the ZIP hash across two runs.
- Bump the version in package.json, web/index.html and CLI help together. Record known limitations and publish the source and built HTML from the same revision. Verify the published download before announcing it.

Contributions are accepted under the [MIT license](LICENSE).
