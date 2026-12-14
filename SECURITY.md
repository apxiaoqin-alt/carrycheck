# Reporting a problem privately

Please use GitHub private vulnerability reporting if enabled in the public repository. If that option is unavailable, ask for a private reporting channel in a minimal issue without sensitive details. Avoid attaching private builds, credentials or raw reports.

The static scanner does not execute scanned code. It reads from an input directory or browser-selected files. The optional browser check executes the page and must be limited to trusted builds. It tests page behavior and provides no isolation guarantee.

Treat reports, annotations and archives as potentially sensitive. They may contain resource names, paths and endpoints. Inspect files before sharing them. Do not scan a workspace while another process modifies its contents.
