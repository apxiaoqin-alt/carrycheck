# How CarryCheck follows files

## Path rules

The build directory is a virtual root. Keep filenames relative, preserve case, and separate path components with a forward slash. The scanner strips URL queries and fragments before file lookup, decodes ordinary percent escapes, rejects encoded separators, and reports excess parent traversal. It never retrieves a URL. The first HTML `base[href]` affects document-relative requests. A remote base is a finding.

| Reference | Relative to | Scope |
| --- | --- | --- |
| HTML | Document base | Script, frame, image, responsive image candidates, stylesheets, media, common preload links, model-viewer sources and posters |
| CSS | Stylesheet or embedding document | Literal `url()` and `@import`, with comments skipped |
| SVG | SVG file or embedding page | Common image, use, style and paint references |
| Module | Importing module | Literal imports, re-exports, dynamic import with a string, `new URL(path, import.meta.url)` |
| Import map | Document base | Exact and prefix keys of a global imports table. Scoped maps require review. |
| Browser requests | Document or worker | Literal `fetch`, Worker, SharedWorker, `importScripts`, selected `.src` assignments and loader calls |
| JSON glTF or GLB 2.0 JSON chunk | Model file | `buffers[].uri` and `images[].uri`. Embedded data is counted without decoding. |

The graph is traversed breadth first. Loops terminate even when stylesheets import one another. Shared scripts may be checked in multiple document contexts. The UI displays one path to a source. For shared scripts this path may differ from the page that triggered a particular behavior. A query-only reference reuses its base path. File mode treats root-relative paths as errors. Site mode assumes an origin root and resolves explicit directory URLs to `index.html`.

For [GLB 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout), only the header and first JSON chunk are needed to trace standard URIs. The CLI and browser use byte ranges. API callers can supply an async `readRange(start, end)` returning a Uint8Array with an exclusive end. Without it, GLB inputs over 128 MiB are refused. CarryCheck does not validate geometry or other chunks.

## Report contract

JSON schema version 1 has the following fields. Consumers should tolerate new issue codes.

| Field | Meaning |
| --- | --- |
| `version`, `entry`, `mode` | Contract version, root-relative entry, delivery mode |
| `totalFiles`, `files`, `bytes` | Count of indexed inputs, sorted traced files with path and size, total traced bytes |
| `referenceCount`, `embedded` | References visited across contexts and inline data references encountered |
| `edges` | Resolved local links. Each records source, one-based line, kind of reference in `via`, and target. |
| `issues` | Findings with level, code, source, line, via, target and optional spelling hint. Line 1 is used for file-level findings. |
| `ok` | True when no errors exist. Check `issues.length === 0` for pack readiness, subject to ZIP limits. |

Errors cover missing and ambiguous paths, spelling mismatches, portability, nonlocal requests, unsupported protocols, unresolved imports, invalid text and malformed glTF lists. Warnings flag likely computed requests, temporary blob addresses and APIs that may fail in file mode. Line numbers are best effort for escaped markup and JSON glTF. A file that exists may still be corrupt or unsuitable for its MIME type.

## Operational limits

- The CLI skips symlinks, hidden entries and node_modules and indexes at most 100,000 files. Use a dedicated build folder and keep it unchanged during scanning.
- Source text must be UTF-8, at most 128 MiB per text file and 256 MiB total. The graph allows 20,000 parse contexts and 250,000 visited references.
- The classic uncompressed ZIP writer supports at most 65,534 files and 256 MiB including headers. It rejects unsafe path components and names that collide across common filesystems. It uses deterministic ordering and a fixed DOS timestamp.
- The lexical parsers do not implement full browser grammars. They may over-report dormant code, responsive alternatives or library methods. They may miss generated URLs, navigation, manifest icons, custom aliases, CSS image-set strings, service workers, Three.js setPath/setResourcePath, GLB extension-specific fields and inline data payloads.
- No archive is guaranteed complete. Test the unpacked result. Prefer the original build folder for apps with runtime routing. The optional Chromium runner executes trusted code and observes the initial page only.
