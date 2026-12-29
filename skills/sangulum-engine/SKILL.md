---
name: sangulum-engine
description: Plan reproducible workspace forks, command replay and VM checkpoints with Sangulum Engine.
---

Verify the source revision, pending changes and backend. A directory fork
shares the host's process and access boundaries. Use a configured guest for
isolation. Keep state outside the source tree. Account for uncommitted files
and submodules omitted from a Git archive.

For a trusted project, inspect `sangulum list --json` first. Prepare the
requested revision, fork a uniquely named trial and use `sangulum inspect`
to confirm it. Use a clean environment and a timeout for execution. Compare
the fork to its seed and verify before exporting a patch. Only restore,
apply, drop or collect state when authorized. Preserve the original workspace.
