# Changelog

## 0.2.0

- Design and export ordered browser checks in the bilingual offline app. The built-in campus plan exercises both lighting modes.
- Run trusted local pages in offline Chromium. Capture the initial page and each action on desktop and phone-sized viewports.
- Inspect screenshots, timings, browser errors and blocked requests in a portable report. Horizontal overflow and possible blank pages appear as warnings.
- Include the optional Python runner, plan and documentation in the offline kit. The single-file scanner still does not execute scanned scripts.

## 0.1.1

- Download a standalone HTML app or an offline kit from public Releases without a GitHub account. Both come with SHA-256 checksums.
- Open the bilingual community panel to report incorrect findings, report app bugs, propose features or save a local Markdown draft.
- Help newcomers contribute through bilingual issue forms, contribution guides and small reproducible examples.

- Warn on computed JavaScript `.src` assignments so a strict check or ZIP export catches potential missing images.
- Accept dot-relative CLI and Action entries such as `./index.html` and `.\index.html`.

## 0.1.0 — initial build

- Trace a single HTML entry through linked markup, styles, literal JavaScript references, SVG, JSON glTF and GLB 2.0 metadata.
- Inspect findings in a bilingual offline browser interface or a Node CLI. Export JSON and self-contained HTML reports.
- Produce reproducible ZIP archives containing traced files. Refuse ambiguous paths and unresolved findings.
- Emit GitHub Actions annotations and provide an optional offline Chromium first-load check.

Known limitations include computed dependencies, navigation and opaque embedded payloads. See [coverage](docs/coverage.md) for details.
