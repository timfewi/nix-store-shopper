---
name: nix-native
description: Diagnose Nix CLI, flake locks, missing outputs, build failures, store dependencies and NixOS generations.
---

## Pick the target

In host chat use `nix_inputs` with `{}` if offered for the current host lock.
It can truncate results. There is no host shell. In the offline guest, commands
inspect the guest store and project copy. Missing cached inputs can block a
valid flake. Never change pins or enable networking to hide this.

Choose the smallest relevant check below. Examples assume a trusted flake
root. Replace `hello`, `x86_64-linux` and `myhost` with discovered names.
Use `nix --version` and `nix build --help` to check local syntax. If features
are disabled, use `nix --extra-experimental-features 'nix-command flakes' flake show --no-write-lock-file`.

## Find the input or output

- **Which files changed?** — `git status --short` and `git diff -- flake.nix flake.lock`
- **Is the file in Git's index?** — `git --literal-pathspecs ls-files --error-unmatch -- path/to/file.nix`
- **Does it parse?** — `nix-instantiate --parse flake.nix > /dev/null`
- **Which inputs does the root use?** — `jq '.nodes[.root].inputs' flake.lock`
- **What revisions are locked?** — `jq '.nodes | map_values(.locked.rev)' flake.lock`
- **Which source was resolved?** — `nix flake metadata --json --no-write-lock-file .`
- **Which outputs exist?** — `nix flake show --no-write-lock-file .`
- **What is the evaluator system?** — `nix eval --impure --raw --expr builtins.currentSystem`
- **Which package names exist?** — `nix eval --no-write-lock-file --json .#packages.x86_64-linux --apply builtins.attrNames`
- **What version is selected?** — `nix eval --no-write-lock-file --raw .#packages.x86_64-linux.hello.version`

A Git flake can omit untracked files. Report the missing path before changing
the index. Follow lock node IDs and follows paths from the root. The evaluator
system can differ from the build target. In Shopper shell, `nixr 'hello.version'`
queries preloaded nixpkgs, which may differ from the project's pin.

## Isolate a failure

1. Evaluate output definitions with `nix flake check --no-build --no-write-lock-file --show-trace`.
   Follow the first relevant project file and line in the trace.
2. Preview work with `nix build --dry-run --no-link --no-write-lock-file .#hello`.
   For an actual build use `nix build -L --no-link --print-out-paths --no-write-lock-file .#hello`.
   Keep the output path. Use the failing derivation path from an error for `nix log DRV`.
3. Inspect the recipe with `nix derivation show --no-write-lock-file .#hello`.
   Keep environment values private. For a trusted development shell use
   `nix develop --no-write-lock-file . --command just --list`. Shell hooks can run code.
4. To run flake checks including builds use `nix flake check -L --no-write-lock-file`.
   Report the exact stage reached. A parse check alone says nothing about evaluation.

## Trace a store path

Replace OUT and DEP with complete store paths. Use a realized output for
runtime questions and a .drv path for build inputs.

| Goal | Command |
| --- | --- |
| Direct dependencies | `nix-store --query --references OUT` |
| Recursive closure | `nix-store --query --requisites OUT` |
| Paths pointing to OUT | `nix-store --query --referrers OUT` |
| Producing derivation if known | `nix-store --query --deriver OUT` |
| Dependency chain | `nix why-depends OUT DEP` |
| Closure size | `nix path-info -Sh OUT` |
| Roots retaining OUT | `nix-store --query --roots OUT` |
| Compare generations | `nix store diff-closures OLD NEW` |

## NixOS and intentional changes

- List machines with `nix eval --json --no-write-lock-file .#nixosConfigurations --apply builtins.attrNames`.
  Inspect an option with `nix eval --json --no-write-lock-file .#nixosConfigurations.myhost.config.services.openssh.enable`.
- Build with `nix build --no-link --print-out-paths --no-write-lock-file .#nixosConfigurations.myhost.config.system.build.toplevel`.
  On the actual NixOS host compare `readlink -f /run/current-system` and
  `readlink -f /run/booted-system`. A build does not activate a generation.
- Only for a requested pin change use `nix flake update nixpkgs` and review
  `git diff -- flake.lock` before repeating the failing check. Keep secrets
  and local weights outside derivations. Never switch generations or collect
  garbage as a diagnostic step.

## Evaluate small expressions

Use `nix eval --expr '1 + 2'` for values, `nix eval --raw --expr '"hello"'`
for unquoted strings and `nix eval --json --expr '{ enabled = true; }'` for
structured output. Use `nix eval --file ./default.nix` for a trusted file.
Keep shell single quotes around expressions containing dollar signs.

Each line below is an independent expression. Evaluate one at a time.

```nix
let x = 3; in x * 2
let name = "worker"; in "${name}.service"
let cfg = { port = 80; }; in cfg.host or "localhost"
let cfg = { port = 80; }; in cfg ? port
let port = 80; in { inherit port; enabled = true; }
rec { a = 2; b = a + 1; }.b
{ a = 1; } // { a = 2; b = 3; }
[ 1 2 ] ++ [ 3 ]
(x: x + 1) 4
({ port ? 80, ... }: port) {}
if builtins.isString "ok" then 1 else 0
assert 2 > 1; true
map (x: x * 2) [ 1 2 3 ]
builtins.filter (x: x > 1) [ 1 2 3 ]
builtins.foldl' (sum: x: sum + x) 0 [ 1 2 3 ]
builtins.attrNames { a = 1; b = 2; }
builtins.mapAttrs (name: value: value + 1) { count = 2; }
builtins.fromJSON ''{"enabled":true}''
builtins.typeOf ./.
builtins.tryEval (throw "probe")
builtins.trace "evaluated" 42
```

`//` replaces whole attributes at the top level. For nested merges with
nixpkgs lib use `lib.recursiveUpdate`. Parenthesize calls inside lists.
Evaluation is lazy. `builtins.tryEval` is shallow. Force nested values with
`builtins.deepSeq value value`. In a trusted file use `import ./module.nix { inherit pkgs; }`
only if the file returns a function accepting pkgs. Inspect arguments with
`builtins.functionArgs (import ./module.nix)`. Avoid `--impure` unless the
specific input requires it.

## REPL

In Shopper shell try `nixr 'hello.version'`, `nixr 'x = 41'` then `nixr 'x + 1'`.
In Nix cell mode submit `x = 41; x + 1` directly. The wrapper accepts only
a subset of REPL commands, one per line. Use `nixr ':t hello'` or
`nixr ':doc builtins.map'`. A reset loses bindings.

In a separate interactive terminal run `nix repl`. Type the following
inside the REPL. Check `:?` for version differences.

| Goal | REPL input |
| --- | --- |
| Bind and inspect | `x = { count = 3; }` then `:t x` and `:p x` |
| Add attributes to scope | `:a { answer = 42; }` |
| Load trusted file or flake | `:l ./default.nix` or `:lf .` |
| Inspect loaded packages | `:ll` then `builtins.attrNames packages` if present |
| Reload after edits | `:r` |
| Read builtin docs or enable traces | `:doc builtins.map` or `:te true` |
| Inspect a derivation | `pkg = packages.x86_64-linux.hello` then `pkg.drvPath` |
| Build or inspect log | `:b pkg` or `:log pkg` |
| Build with local GC roots | `:bl pkg` |
| Shell with dependencies or built result | `:sh pkg` or `:u pkg` |
| Edit source or install into profile only on request | `:e pkg` or `:i pkg` |
| Help or exit | `:help` or `:q` |

## Command index for Nix 2.36.1

Choose one command and check its `--help` for arguments. Some commands
need experimental features. Use `nix __dump-cli` for the installed tree.
Commands that run code, fetch, publish, mutate or delete require matching
task scope. Never expose keys, environment exports or configuration secrets.

| Purpose | Commands |
| --- | --- |
| Help and diagnostics | `nix help`, `nix help-stores`, `nix version`, `nix config show`, `nix config check` |
| Find and inspect | `nix search`, `nix eval`, `nix repl`, `nix edit`, `nix derivation show` |
| Build or run | `nix build`, `nix log`, `nix run`, `nix bundle`, `nix derivation add` |
| Environments | `nix develop`, `nix print-dev-env`, `nix env shell` (also `nix shell`) |
| Format | `nix fmt`, `nix formatter build`, `nix formatter run` |
| Inspect flakes | `nix flake show`, `nix flake metadata`, `nix flake info`, `nix flake check` |
| Create and pin | `nix flake init`, `nix flake new`, `nix flake clone`, `nix flake lock`, `nix flake update` |
| Fetch or archive | `nix flake prefetch`, `nix flake prefetch-inputs`, `nix flake archive` |
| Registry | `nix registry list`, `nix registry resolve`, `nix registry add`, `nix registry pin`, `nix registry remove` |
| Inspect profiles | `nix profile list`, `nix profile history`, `nix profile diff-closures` |
| Change profiles | `nix profile add`, `nix profile remove`, `nix profile upgrade`, `nix profile rollback`, `nix profile wipe-history` |
| Inspect store | `nix store info`, `nix path-info`, `nix why-depends`, `nix store diff-closures`, `nix store path-from-hash-part` |
| Read store contents | `nix store ls`, `nix store cat`, `nix store dump-path`, `nix store build-trace info` |
| Import or transfer | `nix store add`, `nix store prefetch-file`, `nix copy`, `nix store copy-log`, `nix store copy-sigs` |
| Store transformations | `nix store make-content-addressed`, `nix store submit-output` |
| Integrity | `nix store verify`, `nix store repair`, `nix store sign` |
| Maintenance | `nix store optimise`, `nix store gc`, `nix store delete`, `nix store build-trace delete` |
| Administration | `nix daemon`, `nix store roots-daemon`, `nix upgrade-nix` |
| Archive files | `nix nar ls`, `nix nar cat`, `nix nar pack`, `nix nar dump-path` |
| Hashes | `nix hash file`, `nix hash path`, `nix hash convert` |
| Signing keys | `nix key generate-secret`, `nix key convert-secret-to-public` |
| Deprecated forms | `nix store add-file`, `nix store add-path`, `nix hash to-base16`, `nix hash to-base32`, `nix hash to-base64`, `nix hash to-sri` |

For older projects check `nix-instantiate --eval --strict --expr '1 + 2'`,
`nix-build default.nix --no-out-link`, `nix-shell --pure`, `nix-env -q`,
`nix-channel --list` and `nix-store --gc --print-roots`. Keep the project's
existing workflow.
