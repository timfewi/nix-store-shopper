---
name: blood
description: Write and debug Blood packages, effects, ownership, tests and native builds.
---

## Locate the package

Run `blood -V` and read `package.blood` and `package.lock`. For Shopper,
start in `cli/` with Blood 0.0.30. Use the manifest's toolchain if it
changes. Check `blood toolchain list` on mismatch. Keep the lock intact.
Host chat has no shell. Run commands only where the package is available.

## Find real signatures before editing

| Need | Command |
| --- | --- |
| Available verbs and flags | `blood --help-all` or `blood test -h` |
| Language and standard library | `blood guide list`, `blood guide language`, `blood guide std` |
| Module outline | `blood --frozen map src/main.blood --outline` |
| Dependencies | `blood --frozen map --deps` |
| Find tests | `blood --frozen map --kind test --names` |
| Find standard functions | `blood map 'std.text.*' --sig` |
| Entry signature | `blood --frozen show --sig nix_store_shopper.main` |
| Trace a symbol | `blood show SYMBOL` and `blood show --callers SYMBOL` |
| Package catalogue | `blood pkg search QUERY`, `blood pkg info NAME`, `blood pkg why NAME` |

Use dotted names. Check `blood guide effects` for `needs` and `fails`.
Propagate declared errors with `?` and use `??` only for an intentional
fallback. Handle missing options separately. For move errors use
`blood guide ownership`. Check the last use of a borrowed value before
cloning it. On early returns close child pipes and wait for cleanup.
For tasks and cancellation use `blood guide concurrency`.

## Choose the next check

1. `blood --frozen check` checks types and ownership. Use
   `blood --json --frozen check` for structured diagnostics.
2. `blood --frozen lint` reports style and soundness. Preview automated
   edits with `blood --frozen lint --fix --dry-run`.
3. `blood --frozen test --list -k 'reject patterns'` lists candidates.
   Check the match count. Run `blood --frozen test -k 'reject patterns'`
   without `--list` to execute. Scope by file with
   `blood --frozen test src/main.blood` or run `blood --frozen test`.
   In this repository add `--skip-tag program,vm`. Those tests need the built program or KVM.
4. Verify native compilation with `blood --frozen build -o ../build/nix-store-shopper`
   when the build directory exists. A test can leave main uncompiled.
   From the Shopper root run `just check` for lints, unit tests and program tests.
   Update `cli/BUILD.sangulum` when adding a source or test file.

| Symptom | Focused follow-up |
| --- | --- |
| Flaky generated input | `blood guide testing`, `blood --frozen test --seed 42` or `blood --frozen test --replay TOKEN` |
| Slow tests | `blood --frozen test --slowest 5` |
| Native memory error | `blood --frozen test --asan` on supported targets |
| Performance regression | `blood guide perf`, `blood profile -h`, `blood bench -h` |
| Missing dependency offline | `blood guide packages` and inspect the lock and available cache |

Keep dependency changes separate. `blood pkg add`, `remove`, `update` and
`lock` affect project state. `blood pkg fetch` may require network access.

## Programs in the shopper guest

For a trusted script use `blood run FILE.blood`. Keep functions that you need
again in a small package with tests and run `blood test`. The cells of the
`execute` tool are a subset of Blood without lists and effects. Their structs can
only be errors.
