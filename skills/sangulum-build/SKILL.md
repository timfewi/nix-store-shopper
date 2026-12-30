---
name: sangulum-build
description: Read or edit BUILD.sangulum, find affected Blood or Go targets, explain dependencies, plan and verify builds.
---

## Identify the Build CLI and project

Build and Engine can both be named `sangulum`. Set `BUILD_CLI` to the
absolute path of the Build checkout's `build/sangulum`. Reserve
`SANGULUM_ENGINE` for the separate Engine executable. Use the actual
configured paths. A skill supplies neither binary. In host chat suggest
the commands. In a guest check availability before running them.

```sh
pwd
find . -name BUILD.sangulum -type f
cat cli/BUILD.sangulum
test -x "$BUILD_CLI"
```

Run the Shopper examples from the repository root. The project is `cli`,
the target is `nix-store-shopper` and the entry is `nix_store_shopper.main`.
Pass paths relative to the project. Strip the `cli/` prefix from Git paths.
A missing manifest means there is no declared graph at that location.
Check the project directory before proposing a new manifest.

## Find the smallest affected plan

```sh
"$BUILD_CLI" affected --project cli --changed src/sandbox/host/kernel.blood --json
"$BUILD_CLI" explain nix-store-shopper --project cli --changed src/sandbox/host/kernel.blood --json
"$BUILD_CLI" plan nix-store-shopper --project cli --json
```

- `affected` finds owners and dependents. Repeat `--changed` for each
  changed path. Include both sides of a rename.
- `explain` shows why a target is affected. Distinguish an input of the
  target from one reached through `needs`.
- `plan` orders actions without running them. Inspect the entry, input set,
  output path and tests. An empty impact result can indicate an undeclared
  input. Shopper builds the guest separately with Nix.

## Edit the manifest

Read neighboring targets first. Each target has six required fields.
A small independent Blood program would look like this:

```text
target worker {
    rule "blood-program"
    entry "worker.main"
    inputs ["package.blood", "package.lock", "src/main.blood"]
    tests ["src/main.blood"]
    outputs ["build/worker"]
    needs []
}
```

- Use quoted strings for paths. Use bare target names in `needs [core]`.
  Avoid duplicate entries and cycles. Each target declares one executable.
- List owned sources under `inputs`. Add a new Shopper Blood file there
  and to `tests` if it contains tests. Test sources must also be inputs.
  Keep at least one test source. Package declarations cannot serve as tests.
- For `go-program` use a local main package like `./cmd/app` as `entry`.
  Include `go.mod` and the required sources and tests. Check vendored dependencies.
- With the language tool available, preview formatting via
  `sangulum-lang fmt < cli/BUILD.sangulum`. Never redirect output back
  into the input file. Recheck the affected paths and plan after editing.

## Verify a trusted project

1. Confirm Git has a commit and Git and tar are available. Set
   `SANGULUM_BUILD_HOME` to a private absolute directory outside the
   checkout and Git metadata. For Blood check `BLOOD_CC` and
   `SANGULUM_BLOOD_V1_PATH`. For Go check `SANGULUM_GO_V1_PATH`.
2. Run `"$BUILD_CLI" engine --json`. Check backend availability. A missing
   or incompatible Engine needs a configuration fix before verification.
3. Run `"$BUILD_CLI" verify nix-store-shopper --project cli --json`.
   Verification captures declared inputs including current edits. For an
   explicitly requested artifact add `--keep-outputs NAME` with a fresh name.
   On success look under `$SANGULUM_BUILD_HOME/outputs/NAME/build/nix-store-shopper`.
4. Distinguish executed, reused, joined, failed and skipped actions. Follow
   the first failure. `tests_unproved` means fresh test evidence is missing.
   A reused build still requires tests. Report the output hash if available.

Read one JSON object from stdout and diagnostics from stderr. Exit 2 means
usage error, 1 means failure. For Shopper also run `just check` from the
root to test the built program. Check the executable path in `just --show sangulum`
before using a wrapper with a separately built checkout.
