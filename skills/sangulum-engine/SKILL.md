---
name: sangulum-engine
description: Prepare Sangulum Engine bases, fork workspaces, replay commands, compare checkpoints and diagnose VM backends.
---

## Choose the backend and source

Examples use the Engine executable named `sangulum`. Confirm its path with
`command -v sangulum` and inspect `sangulum --help`. Expect `prepare`,
`fork` and `exec`. For `BUILD.sangulum` and `affected` use sangulum-build.
In Shopper host chat offer commands for the target terminal. An offline
guest may lack Engine, Git metadata and virtualization devices.

| Check | Command |
| --- | --- |
| Version | `sangulum --version` |
| Default backend | `sangulum capabilities --backend directory --json` |
| Configured VM | `sangulum capabilities --backend firecracker --json` or `sangulum capabilities --backend kvm --json` |
| Existing names and lineage | `sangulum list --json` |
| Capacity and project policy | `sangulum limits --json` |
| Source and local edits | `git rev-parse HEAD` and `git status --short` |

Check `ok`, `available` and `reason` separately. Never silently downgrade a VM
request to a directory. Use one canonical absolute private `SANGULUM_HOME`
outside the checkout. Directory forks share host access. Use only trusted
commands there. A clean environment still permits filesystem and network access.

## Prepare and fork

Use fresh names. Replace `seed42`, `trial42` and `saved42` throughout.
Pick exactly one source mode:

- `sangulum prepare --source . --rev HEAD --name seed42 --json` imports
  the committed archive. It omits uncommitted changes, .git and submodule
  contents. Verify the source subdirectory exists at that revision.
- `sangulum prepare --source . --working-tree --name seed42 --json` imports
  current files. Check included paths and sensitive files first.

A successful preparation publishes a read-only base. Run
`sangulum fork seed42 --name trial42 --json` for a writable copy.
Confirm the parent and backend with `sangulum inspect trial42 --json`.

## Execute and inspect

For a directory branch, a bounded example is:

```sh
sangulum exec trial42 --json --clean-env --timeout 60 -- pwd
sangulum inspect trial42 --json
sangulum diff trial42 --json
```

- Everything after `--` is literal argv. There is no implicit shell.
  For necessary environment variables add `--pass-env BLOOD_CC` before
  the separator with `--clean-env`. Avoid credentials.
- `--sandbox` uses bubblewrap and implies a clean environment. Check
  availability first. Directory execution restrictions differ from VM options.
- Inspect run ID, status, exit code, timeout and log paths. Exit 124 with
  `timed_out: true` indicates timeout. Investigate `runner_lost` before retrying.
  A failed command can leave changes. Compare the branch with its parent.

## Checkpoint, replay and export

| Intent | Command and effect |
| --- | --- |
| Seal current state | `sangulum checkpoint trial42 --name saved42 --json` creates a new base and leaves the branch editable |
| Continue independently | `sangulum fork saved42 --name next42 --json` |
| Repeat from pre-run input | `sangulum replay RUN_ID --name replay42 --json` executes again with recorded policy and current passed variables |
| Compare endpoints | `sangulum diff seed42 saved42 --json` lists workspace changes |
| Export on request | `sangulum export seed42 saved42 --output PATCH_FILE --json` writes a new file outside Engine state |
| Validate exported patch | `git -C ROOT apply --check /ABSOLUTE/PATCH_FILE` with ROOT as the top of the matching left tree |

Review the actual diff and verification results before applying anything.
Private roots stay outside the patch. A leftover file alone cannot prove export success.

## VM and storage diagnostics

For a configured KVM backend add `--backend kvm` at preparation. Fork and
inspect inherit the backend. Treat VM workspace paths as guest paths.
Use `run.stdout_path` and `run.stderr_path` for host logs. Experimental
diagnostics are `sangulum kvm-selftest --json`, `sangulum kvm-boot --json`,
`sangulum kvm-disk --json` and `sangulum kvm-restore --json`. Select only
the requested test with its required host devices and boot bundle.

Preview storage with `sangulum gc --dry-run --json`. On `busy` wait for
active operations. Only with authorization use `sangulum drop trial42 --json`
for an inactive branch or `sangulum gc --collect --json` for reclaimable data.
Bases require explicit expiry. Preview `sangulum gc --dry-run --expire saved42 --json`
and inspect dependencies before considering collection.
