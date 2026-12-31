---
name: sangulum-build
description: Read or edit BUILD.sangulum, find affected targets, explain dependencies, plan and verify builds in Blood, C, C++ and Go.
---

`BUILD.sangulum` declares what a project builds: targets with their files, tests and
dependencies. Sangulum Build finds what a change affects and builds and tests exactly that.

## Commands

A Shopper guest has `sangulum` ready to run for Blood, C and C++, but no Go compiler.
`sangulum --help` lists the commands and `sangulum COMMAND --help` explains one. Trust the
help over this skill if they differ. Outside of a guest the command can be missing. A person
installs it with `nix profile install github:timfewi/sangulum.build`. A chat without a guest
cannot run commands, so suggest them there.

| Question | Command |
| --- | --- |
| Which targets does my change affect? | `sangulum affected --project DIR --changed PATH --json` |
| Why this target? | `sangulum explain TARGET --project DIR --changed PATH --json` |
| What would run? | `sangulum plan TARGET --project DIR --json` |
| Does it build and pass its tests? | `sangulum verify TARGET --project DIR --json` |
| Who owns this file? | `sangulum lang owners DIR/BUILD.sangulum PATH` |
| Is the manifest valid and formatted? | `sangulum lang fmt`, as shown below |

`DIR` holds `BUILD.sangulum`. Every `PATH` starts there, so strip `DIR/` from the paths
of `git status`. Repeat `--changed` for each file and give both sides of a rename.

`fmt` reads a manifest, prints the formatted text and changes no file. So compare the two:

```sh
sangulum lang fmt < DIR/BUILD.sangulum | cmp - DIR/BUILD.sangulum
```

No output means that the manifest is valid and formatted. For an invalid one `fmt` names
the line on stderr.

## After a change

1. `git status --short` for the changed files.
2. `affected` with these files. Each target it names needs a new build. Files under
   `undeclared` belong to no target. That is fine for documentation, but declare a source first.
3. `verify` for each affected target. It builds in a clean copy with the declared files
   only, including your uncommitted edits, and always runs the tests again.
4. Report the target, whether its build and test ran, and the hash of the output.

`verify --keep-outputs NAME` keeps the result under
`~/.local/state/sangulum-build/outputs/NAME`. Choose a new name each time.

## Read the result

With `--json` a command prints one JSON object on stdout, without it a text for people.
Exit 0 is success, 1 a failure, 2 wrong usage. Go to the first failed action. The ones
after it were skipped.

| Result | Meaning |
| --- | --- |
| A build cannot find a file that exists | The file is missing in `inputs` |
| `tests_unproved` | The tests ran, but nothing proves a fresh pass |
| `engine_unavailable` | The Engine cannot start. `sangulum engine` tells why |
| `executed (unsupported_inputs)` | Built afresh, because C code or a workspace cannot be reused |

## Edit the manifest

```text
target worker {
    rule "blood-program"
    entry "worker.main"
    inputs [
        "package.blood",
        "package.lock",
        list "src/store/store.files",
        test "src/main.blood",
    ]
    outputs ["build/worker"]
    needs []
}
```

- Every file that the target reads stands in `inputs`. Put `test` before a file whose tests
  the target runs. There is no separate `tests` field any more. An older manifest that has
  one is refused: move its entries into `inputs` with `test` before them.
- `list` names a file with more entries, one per line: `source "store.blood"` or
  `test "store_tests.blood"`. These paths start at the directory of the list.
- Rules are `blood`, `c`, `cpp` or `go` with `-program`, `-library` or `-test`. Only a program
  has `entry`, and one file in `outputs`. A library in Go names an archive there, a test nothing.
  The languages differ in this:

| Language | Always in `inputs` | `entry` | Tests |
| --- | --- | --- | --- |
| Blood | `package.blood`, `package.lock` | Function `app.main` | `test` blocks in any source |
| C, C++ | Nothing | Source `src/main.c` | Sources with a `main` of their own |
| Go | `go.mod`, and `go.sum` if there is one | Package `./cmd/app` | `*_test.go` |

- `needs [core]` takes bare target names without cycles. `native ["c"]` lets Blood and Go compile C.
- `excluded ["tools"]` outside of the targets names sources that belong to none.
- There are no patterns, variables or commands. A comment has a line of its own.
- Never redirect the output of `sangulum lang` into the file that it reads. Write it to a new
  file and move that one into place.
- Afterwards run `plan` for the target. It finds undeclared sources and missing files.
