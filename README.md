# Nix Store Shopper

[MIT License](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Architecture](docs/architecture.md)

A terminal coding agent that can check what Linux is running before suggesting
a code change. The native [Blood](https://github.com/anomalyco/blood) CLI
reads systemd state, follows Nix store references and estimates build
parallelism from cgroup limits and memory pressure.

**Research question** — Can a coding model solve more verified tasks per
dollar if it can query operating system state? This project includes a
baseline, per-turn measurements and an offline NixOS test guest. No cost
or performance improvement has been established.

## Quick start

From the repository root with Nix flakes enabled, try the local tools
without a model account.

```sh
nix run . -- budget
nix run . -- inspect systemd-journald.service
nix run . -- chat offline cli/src/budget.blood
```

Type a message and press Enter. The offline provider reads the first line
of the first selected file and echoes the prompt. It exercises the real Pi
tool loop without sending data to a model. Use `/quit` to exit.

## Local inference

Use a trusted GGUF with a tool-calling chat template. The tested starting
point is [Qwen3.5 0.8B Q8_0](https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/blob/main/Qwen3.5-0.8B-Q8_0.gguf).
Place it at `$XDG_DATA_HOME/nix-store-shopper/model.gguf` (default
`~/.local/share/nix-store-shopper/model.gguf`) or set `SHOPPER_MODEL` to the file.
Keep weights outside the checkout. The build downloads no model.

```sh
nix run . -- chat local cli/package.blood
```

Try asking “Use the read tool on cli/package.blood. What value is set
for toolchain?” A successful read displays `[read]`. The answer streams as
it is generated. Keep the chat open to reuse the model and prompt cache.

The pinned llama.cpp runs once per session on a private Unix socket.
The local provider uses no cloud model key and has no automatic fallback.
Optional tools such as `--fly` can still contact external services. Local
chat runs on the current system and has the same file permissions as
other chat modes. The disposable guest runs the scripted provider.

Use `SHOPPER_THREADS` to tune CPU usage. The default is six threads or
fewer on smaller machines. The local profile uses an 8192-token context,
512 output tokens per call and up to four calls per turn. Start a new
session for unrelated work. Small models can skip tools or guess answers.

Read the [architecture and experiment plan](docs/architecture.md) for
the execution path, trust boundaries and comparison method.

## Host testing and skills

Run these commands from a trusted checkout. Host mode uses the current
user's permissions. No machine rebuild, service installation or model
account is required.

```sh
nix develop
just host-test
build/nix-store-shopper skills
just local --skill blood cli/package.blood
just local --plain --skill nixos-mcp-rust --nix
```

The host test runs the native probes, an offline tool call, skill selection,
a real Rust MCP lockfile query and a Linux Ichnora client check. To exercise
inference with the local GGUF, run `just bench-local`. Pipe one prompt per
line to `build/nix-store-shopper chat local` for headless use.

The [skill catalog](skills/catalog.json) is the allowlist. Only requested
skills enter the model prompt. Repeat `--skill NAME` to combine them.
`sangulum.build` is an alias for `sangulum-build`. Add a skill by creating
`skills/NAME/SKILL.md` with a name and a one-line description and including
the name in the catalog. The installed package uses its bundled catalog.
Rebuild after editing. No home-directory skill search is performed.

| Guidance | Capabilities |
| --- | --- |
| `linux-engineer`, `process-debugging`, `nix-native` | Linux evidence, process diagnosis and Nix build reasoning |
| `blood`, `sangulum-build`, `sangulum-engine` | Blood development, affected targets and workspace forks |
| `computer-use` | Interaction planning only. No desktop driver is installed. |
| `ichnora-memory` | Add `--memory` to enable service history for the current worktree. |
| `nixos-mcp-rust` | Add `--nix` to enable `nix_inputs` for the current flake.lock. |

Selecting guidance never enables tools. A cloud model can receive selected
tool results, including lockfile metadata or retrieved memory. Check the
checkout before enabling either tool. The Rust MCP adapter accepts one
fixed local operation. It passes no model-selected paths or commands.

The Linux package pins the [Ichnora 0.33.0 CLI](https://github.com/timfewi/ichnora/releases/tag/v0.33.0).
An existing memory service and a matching project scope are required for
retrieval. The host test reports their availability and never enrolls a
checkout. It leaves the host daemon and database untouched. On macOS,
memory requires an independently installed compatible client.

## Platforms

| Platform | Capabilities | Verification |
| --- | --- | --- |
| NixOS on x86-64 | Chat, Linux probes, service and store inspection, KVM guest | Built and tested |
| Other x86-64 Linux | Chat and local probes, systemd and Nix when available | Native CLI smoke-tested on Ubuntu |
| ARM64 Linux | Same flake package and development shell | Evaluated only |
| Apple Silicon macOS | Chat, files, basic platform and interface queries, Fly.io CLI | Evaluated only |

The build uses Blood 0.0.26. Its x86-64 release targets x86-64-v3.
Use macOS 15 or newer on Apple Silicon. Linux pressure, systemd and GPU
probes require the corresponding Linux interfaces. Nix is needed for the
build instructions on every platform.

## Development

```sh
nix develop
just build
just check
build/nix-store-shopper
```

`devenv shell` is an alternative to `nix develop`. Both provide the same
project tools, including Blood, Clang, Node, llama.cpp, SecretSpec, mcp-nixos and Fly.io's
`flyctl`. No npm install is required. The Pi SDK uses the layout of the
pinned nixpkgs package.

| Command | Result |
| --- | --- |
| `nix build` | Packaged CLI with the Pi bridge |
| `just local cli/package.blood` | Interactive local model session |
| `just bench-local` | Three local sessions with checked answers and tool calls |
| `nix flake check` | Build and smoke-test the local target |
| `nix-build nix/package.nix --arg withPi false` | Native probes without the JavaScript bridge |
| `just vm-test` | Boot the isolated guest and check two offline sessions |
| `just vm` | Open the guest on the terminal |

Keep `build/lib` beside the development binary. Each chat starts one Node
process for [Pi](https://github.com/earendil-works/pi), model calls and
coding tools. Blood sends JSON strings and receives one JSON object per
line with success, text and a continuation flag. Failed turns exit with a nonzero status.
For unattended runs set a deadline in the calling process.

## NixOS module

Add the repository as a flake input named `shopper`. Import its module
in the desired host configuration.

```nix
{ inputs, ... }:
{
  imports = [ inputs.shopper.nixosModules.default ];
  programs.nix-store-shopper = {
    enable = true;
    withFlyctl = true;
  };
}
```

The example assumes the host passes `inputs` through `specialArgs`.
The module installs the program. The optional CLI setting also puts
`flyctl` on PATH. The module creates no user, daemon or credentials.

## Use a cloud model

Run the following inside the development shell in a trusted checkout.
Enter the key at the hidden prompt. The [SecretSpec keyring provider](https://secretspec.dev/providers/keyring/)
stores it outside the repository.

```sh
secretspec set --profile anthropic --provider keyring --reason "Model setup" ANTHROPIC_API_KEY
secretspec check --profile anthropic --reason "Check model access" --no-prompt
just sonnet cli/src/budget.blood
```

The first free-form message can incur charges. `just sonnet` selects
`claude-sonnet-5-6`. The separate `just chat MODEL FILE` recipe uses the
OpenAI profile with a locally configured SOPS provider.

- **Read** selected regular files by passing paths such as `cli/src/main.blood`.
  Add `--edit` to allow changes to those files. Review the diff afterward.
  Path checks assume a trusted, stable directory. They are not a sandbox.
- **Inspect** with `/system`, `/budget`, `/cluster`, `/network`, `/inference`
  or `/inspect UNIT.service`. Cluster data covers the current node only.
  Slash commands display results locally. The model can also request
  service snapshots on Linux unless you use `--plain`.
- **Recall** with `--memory` to let the model query an installed Ichnora
  CLI for service history. Retrieval checks project and worktree scope.
- **Share deliberately.** Live providers can receive prompts, selected
  code, resource estimates, service paths and enabled tool results. The
  model has no unrestricted shell, build or deployment tool.

## Fly.io

Use the explicit executable name to avoid collisions with Concourse CI.

```sh
nix run .#flyctl -- version
nix run .#flyctl -- tokens create sprites --help
```

Inside the development shell, `just sonnet --fly cli/src/main.blood` enables
the optional `fly_read` tool. It exposes selected help topics and names
of Sprites starting with `nix-store-shopper-`. The organization defaults
to `personal`. Set `FLY_ORG` to choose another. Help for a command does
not grant the model permission to run it. Creating, destroying, deploying
and remote execution are unavailable through the tool.

For automation, use a short-lived [Sprites token](https://docs.fly.io/flyctl/cmd/fly_tokens_create_sprites)
limited to the intended resources. Store it separately from model keys.

```sh
secretspec set --profile sprites --provider keyring --reason "Sprites setup" SPRITE_TOKEN
secretspec run --profile sprites --reason "List project Sprites" -- flyctl sprites list --org personal --prefix nix-store-shopper-
```

The Sprites profile is separate from the Sonnet recipe. The chat tool uses
an existing Fly.io login or an explicitly supplied `SPRITE_TOKEN`.

## Disposable guest

On x86-64 Linux with KVM, `just vm` boots a NixOS MicroVM with a read-only
store image, a temporary writable overlay and its own Nix database. An
unprivileged service copies `cli/src/budget.blood` to a guest working directory.
Try `/inspect shopper-sample.service`, enter a message and use `/quit` to
power off. The guest has no network adapter, host directory mount, API
key or persistent disk. Every boot starts from the same image. There is
no live model gateway, RAM snapshot or edit export yet.

A direct reference connects two store objects. It can originate in a
different file in the unit's store object. A missing edge can reflect a
wrapper, interpreter or drop-in. An unreadable executable yields unknown.
None of these observations alone justifies restarting a service.

## Measure tool use

Compare fresh sessions with identical files, tasks, models and limits.

```sh
just sonnet --plain cli/src/budget.blood
just sonnet cli/src/budget.blood
```

The baseline omits the startup budget and service tool. The second variant
adds both. Lines prefixed with `MEASURE` on stderr record calls, tools,
elapsed time, token categories, tool errors and estimated USD per turn.
Check estimates against billing. Offline counts are synthetic. Include
failed attempts in total cost and score results with held-out checks.
Report pass rate and cost per verified success. Alternate trial order and
record cache hits.

The budget starts with `nproc`, applies cgroup v2 ancestor quotas and
memory headroom, reserves 40 percent and estimates 1 GiB per worker.
Memory or I/O full-stall pressure of at least one percent over ten seconds
suggests one worker. These are heuristics. The CLI recommends explicit
Nix daemon job and core limits without changing system settings.
