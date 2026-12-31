# Nix Store Shopper

[MIT License](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Architecture](docs/architecture.md)

A terminal coding agent that can check what Linux is running before suggesting
a code change. The native [Blood](https://github.com/anomalyco/blood) CLI
reads systemd state, follows Nix store references and estimates build
parallelism from cgroup limits and memory pressure.

> [!NOTE]
> **Research question:** Can a coding model solve more verified tasks per
> dollar if it can query operating system state? This project includes a
> baseline, per-turn measurements and an offline NixOS test guest. No cost
> or performance improvement has been established.

## What makes it different

Most coding agents run commands on your computer and edit your checkout directly.
With a [guest mode](#guest-shell), Shopper gives the model its own **offline virtual
machine with a copy of your project**. You get a patch back and decide.

```text
your checkout ──copy──▶ virtual machine ──check──▶ patch ──git apply──▶ your checkout
                        no network, no keys        you review it
```

### Three examples

**1. A command goes wrong.** The model runs `rm -rf *`. That only hits the copy.
`rollback` brings back the last accepted state. Your files were never in reach.

**2. "All tests pass."** With `--check 'just test'` you do not have to take the
word of the model for it. A fresh machine applies the patch to the original files
and runs the command. If it fails, you get no patch. Read the patch anyway,
because a model can also change the tests.

**3. A log with 60 MB.** With `--blood` the log stays outside the conversation. The
model writes a small program that finds the place and reads only the answer.

```blood
pub fn main(ctx: [u8]) -> [u8] {
    let at = ctx.find(0, ctx.len(), "ERR ")
    ctx[at..ctx.find_byte(at, ctx.len(), '\n')]
}
```

### Compared with other agents

|                        | Shopper in a guest mode   | [Claude Code][cc]                      | [Codex CLI][cx]                      | [Prime Agent][pa]                 |
| ---------------------- | ------------------------- | -------------------------------------- | ------------------------------------ | --------------------------------- |
| **Commands run**       | In an offline VM          | On your computer                       | On your computer                     | On your computer                  |
| **Protection**         | The VM, always on         | Permissions, sandbox if you turn it on | Sandbox, on by default               | Your user rights, no sandbox      |
| **Changes arrive as**  | A patch for `git apply`   | Edits in your checkout                 | Edits in your checkout               | Edits in your checkout            |

As described in their documentation in December 2026. You can also run any of them
in a virtual machine that you set up yourself.

[cc]: https://code.claude.com/docs/en/sandboxing
[cx]: https://developers.openai.com/codex/concepts/sandboxing
[pa]: https://github.com/PrimeIntellect-ai/prime-agent

### Strengths and weaknesses

| 👍 Good at | 👎 Not good at |
| --- | --- |
| **Risky commands.** Your files, keys and network are out of reach. | **Anything online.** No web search and no `npm install` or `cargo fetch` in the guest. |
| **Checked results.** With `--check` only a patch that passed reaches you. | **Many toolchains.** The guest has Bash, Git, Python, Node, Clang, Nix and Blood, but no Rust, Go or Java. |
| **Long logs and files.** Up to 64 MiB without filling the context. | **Other systems.** Guest modes need x86-64 Linux with KVM and about 4 GiB of disk. |
| **Linux and NixOS questions.** Answers can rest on systemd state and store paths. | **Comfort.** No editor extension, no images and no saved chats to resume. |
| **Predictable cost.** Fixed limits per turn, and each turn shows its tokens and cost. | **Track record.** It is young, and only Anthropic was tested with real requests. |

**Choose Shopper** if an agent should work on its own without touching your system,
or if a change must pass a check before you see it. **Choose another agent** if
the work needs the internet, a different toolchain or a polished interface.

We have not shown that Shopper solves more tasks or costs less than the others.

## Quick start

With Nix flakes enabled, start a chat in the project that you want to work on.

```sh
cd ~/my-project
nix run github:timfewi/nix-store-shopper#with-guest
```

Type a message and press Enter. The first time Shopper asks for a provider and an API
key, shows the models with their prices and then answers your message. It remembers the
model for the next start.

```text
Shopper · anthropic/claude-haiku-5-5 · RLM kernel · changes come as a patch · /help

anthropic/claude-haiku-5-5 · RLM kernel · /help
› Why does the test in tests/parser fail?
```

In a Git project with KVM the model works in its [virtual machine](#guest-shell), which
boots while you type. Everywhere else, and in the smaller default package without the
machine, the chat says so and only reads files that you name: `shopper FILE`.

The first message can stand in the command too, for example
`shopper "Why does the test in tests/parser fail?"`. With `< /dev/null` at the end the
chat is over after the answer, which is handy in a script.

| Command | What it does |
| --- | --- |
| `/login` | Sign in to a provider with an API key |
| `/model` | List the models of all your providers, or take one: `/model anthropic/claude-haiku-5-5` |
| `/logout` | Remove a stored API key |
| `/effort` | Choose how much the model thinks: `/effort high` |
| `/new` | Start again without what was said so far. Changed files stay |
| `/help` | List all commands |
| `/quit` | Leave |

Try it without an account. These commands send nothing to a model.

```sh
nix run . -- budget
nix run . -- inspect systemd-journald.service
nix run . -- chat offline cli/src/tools/budget.blood
```

The offline provider reads the first line of the first selected file and repeats your
message. It goes through the real tool loop.

## Where is what

```text
cli/src/
├── main.blood     The commands of the program
├── agent/         The chat, the loop of one turn, options and measurements
├── prompts/       What the model knows: the system prompt and the skills
├── tools/         What the model can do: tools, files and questions to the host
├── providers/     Who answers: the choice of a model, prices and the local model
│   ├── api/       One conversation in the three API formats
│   └── network/   HTTPS, TLS and retries
├── sandbox/
│   ├── host/      The session on your computer: budget, checks and patches
│   └── guest/     The agent inside the virtual machine and the RLM kernel
├── terminal/      What you see and type: cells, colours, the input field and panes
└── tests/         Tests of the whole program. Those in vm/ start guests
```

`guest/` holds the scripts that boot the virtual machine and run its shell,
`skills/` the guides for the model and `nix/` the packages. The
[architecture](docs/architecture.md) explains how the parts work together.

## Terminal workspace

In a checkout run `nix develop`, `just build` and then `build/shopper`. The program is
also installed as `nix-store-shopper`. Use `shopper panes` to try
two independent offline chats, or `shopper panes local` with a GGUF.
Each local chat starts its own model server and uses its own memory.

The left pane loads the Blood skill and the right loads Linux engineering.
Press Ctrl+h or Ctrl+l to switch, Ctrl+g then z to zoom or restore, and
type `/quit` to close the focused chat. Failed panes stay visible for
diagnosis. Press Ctrl+g then d to exit the workspace. The bundled tmux runs a separate
server without loading your tmux configuration. Disconnecting ends the
workspace. Both chats run as your user in the same directory.

| Key | In the input field |
| --- | --- |
| Enter | Send the message |
| Alt+Enter | Start a new line, also Shift+Enter where the terminal reports it |
| `/` | List the commands. Up and Down choose one, Tab completes it and Enter runs it |
| Up, Down | Move between lines, then bring back earlier messages of this chat |
| Ctrl+Left, Ctrl+Right | Move by words |
| Ctrl+A, Ctrl+E | Move to the start or the end of the line |
| Ctrl+W, Ctrl+U, Ctrl+K | Delete the word before the cursor, or the line up to it or after it |
| Ctrl+Z, Ctrl+Y | Undo and redo |
| Ctrl+C | Clear the text, or leave the chat when there is none |

In the list of providers or models, type to search, take a line with Enter and go back
with Esc. A line is a command if it starts with a known one or is a single word such as
`/hlep`, which the chat reports as unknown. A message can begin with a path such as
`/work/app.log`.

A pasted text stays one message, also with several lines, up to 64 KiB. Wait for the
field before you paste. While the agent works, the terminal itself collects what you
type. It sends each finished line afterwards and cuts lines after 4095 bytes. The chat
keeps earlier messages only until it ends.

On a terminal, each tool call is a cell with its command, its status and a
short excerpt of the result. Patches appear as a diff. `/show` prints the full
result of the last call. The line above the input shows the model, the size
of the context and the estimated cost. When the context is full, `/forget`
removes the last turn from the chat and leaves all files as they are. While the
agent works, Ctrl+C stops the chat, its guest and its local model. Set
`NO_COLOR=1` for output without colors.

Redirect chat stderr to collect full JSON measurement lines. On a
terminal, each turn shows compact timing, call and token counts.

## Guest shell

On x86-64 Linux with KVM, `--shell` gives the model a persistent Bash
session in an offline virtual machine. The host checkout never changes.
Try it without a model. The offline provider runs each message as a command.

```sh
nix run .#with-guest -- chat offline --shell
```

The [local model](#local-inference) works in every mode.

```sh
nix run .#with-guest -- chat local --nix-rlm
nix run .#with-guest -- chat local --blood
nix run .#with-guest -- chat local --shell --check 'cd cli && blood --frozen test --skip-tag program,vm'
```

| Mode        | The model acts through            | State between steps                  |
| ----------- | --------------------------------- | ------------------------------------ |
| `--shell`   | Bash with `nixr`                  | Shell variables, files               |
| `--nix-rlm` | A persistent Nix REPL             | Every name                           |
| `--blood`   | Bash and the RLM kernel           | Shell variables, files, one text     |

`shopper` without a mode uses `--blood`. If you name a mode or `--check`, the chat stops
with the reason when no guest can start.

The `with-guest` package adds about 4 GiB for Clang, QEMU and nixpkgs. The
default package omits it. In a checkout run `just guest` once and then
`build/shopper chat local --shell`.

`--effort low|medium|high|xhigh|max` sets the thinking effort of a chat with
or without a guest. Without it the provider's default for the model applies.

| In the guest            | Purpose                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `/work`, `/seed`        | Editable copy of the project and the read-only original                                                |
| `/context`              | Startup budget, the skills enabled in the catalog and project memory with `--memory`                   |
| `/out/N`                | Output of the last 32 commands, up to 8 MiB each                                                       |
| `ask "QUESTION" < FILE` | One question about one text to a fresh model context without tools                                     |
| `ask -n 12 "…" < FILE`  | The same question about 12 parts of a text, read at the same time                                      |
| `nixr CELL`             | Persistent Nix REPL with the pinned nixpkgs loaded                                                     |
| `blood run FILE.blood`  | Typed scripts for repeated or exact computation                                                        |

### Reading a whole text

A search finds words and not what people mean. For questions such as “Which customers
have already decided to leave?” the agent cuts the text into parts and lets a fresh
model read each of them at the same time:

```sh
ask -n 12 "Which customers have decided to leave? One line each: ID yes or ID no" < interviews.jsonl
ask -n 4 "Does this page contradict the release rules?" docs/*.md
```

The parts end at the end of a line, and where possible at an empty line or at the end of
a file. A record that must stay whole belongs on one line. The parts are about equally
large, and none holds more than 1 MiB. Each answer names the lines that it is about. A
part costs one of the 16 sub-queries of a turn. Questions to a local model run one after
the other.

### Nix cells

With `--nix-rlm` the model has one language, a persistent Nix REPL. A cell
holds bindings and an optional expression at the end. All names stay
available, without a compile step.

```nix
lines = lib.splitString "\n" (read "/work/app.log");
errors = builtins.filter (lib.hasInfix "error") lines;
map (ask "What is the likely cause?") (lib.take 3 errors)
```

`read PATH`, `write PATH TEXT`, `ask QUESTION TEXT` and `bash COMMAND` act on
the guest. `bash` returns `{ code, text }` and `slices LINES TEXT` cuts a long
text. Bindings see each other as in `let`, so `x = f x` is an infinite
recursion. They run once and in order, unlike in plain Nix, where an unused
`write` would never run. A binding that an earlier one uses runs at that point.
A cell with a syntax error does not run at all.
An error in a binding stops the cell and leaves no new names. An earlier binding
that catches it with `tryEval` still finishes, and the cell stops where the
failed binding stands. An error in the final expression keeps the names,
because their work is done. Elements of lists and
sets stay lazy. Names that start with `_` belong to the REPL. REPL commands
such as `:a` and `:l` are refused, because they would add names outside this order.
The names are lost when a cell exceeds its time limit, after a rollback and at
the end of the chat. Use `bash "rg ..."` for large files, because Nix splits
text far more slowly.

### The RLM kernel

`--blood` adds the kernel of [rlm.blood](https://github.com/timfewi/rlm.blood) to
Bash. It keeps one text of up to 64 MiB outside the conversation.

| Tool      | Purpose                                                                     |
| --------- | --------------------------------------------------------------------------- |
| `load`    | Make a file the text of the kernel, for example `/work/app.log` or `/out/3` |
| `execute` | Compile a cell and run it over the text. It returns a number or a text     |
| `slice`   | Show up to 4096 bytes                                                       |
| `ask`     | Put up to 4096 bytes and a question to a fresh model context                |

```blood
pub fn main(ctx: [u8]) -> u64 { ctx.count_byte('\n') }
```

```blood
pub fn main(ctx: [u8]) -> [u8] { ctx[0..ctx.find_byte(0, ctx.len(), '\n')] }
```

A cell can also ask. This one returns the first error that a fresh model finds
serious. Each question costs one of the 16 sub-queries of a turn, and the waits do
not count towards the time of the cell. Without a sub-query left the cell ends with
an error, and the text stays loaded. With `try_ask` instead of `ask` it can go on and
return what it has so far.

```blood
pub fn main(ctx: [u8]) -> [u8] {
    let at: u64 = 0
    while at < ctx.len() {
        let line = ctx[at..ctx.next_line(mut at)]
        if line.starts_with("ERR") && ask(b"Is this serious? Answer yes or no in lower case.", line).starts_with("yes") { return line }
    }
    ctx[0..0]
}
```

[jit-blood](https://github.com/timfewi/jit-blood) compiles a cell within
milliseconds. It knows numbers, texts, lists of numbers and errors, but neither
files nor output, so commands and edits go through Bash. Positions are byte offsets in the
file, also when it is no UTF-8. `load` then shows `?` for every byte outside
ASCII. An excerpt holds at most 64 KiB. The work of a cell and its time of 50
seconds are limited. Splitting 64 MiB into words takes about a fifth of the work,
and an endless cell stops without losing the text. A new shell keeps the text and
a rollback discards it.

The revision of the kernel is pinned in `flake.lock`. Use
`nix flake update rlm-blood` to move to its latest version.

### Checks and patches

The model also gets `rollback` and, with `--check COMMAND`, `check`. Both
start a fresh guest, which takes about a second. A check rebuilds the
state there from the original and the patch. Only a state that passes
becomes a patch. A turn with new edits ends with a `git apply`
command. Without `--check` the patch is labelled `unchecked`. The model
can edit test files too, so review the patch before applying it.

A guest session has no tools on the host. `--host` adds the read-only
`service_snapshot`, and files listed on the command line are read on the host.
The ready line names every tool outside the guest.

The guest receives all tracked files of the current Git checkout with
their uncommitted edits. Untracked files are left out and counted at
startup. Use `git add --intent-to-add` to include one. A hosted model can
read everything in the guest. Each user turn allows 32 commands and 16
sub-queries. Sub-queries use the same provider and appear in the usage.
A guest uses half of the free memory up to 4 GiB, and a check briefly runs
a second one. The guest modes cannot be combined with each other, `--edit` or `--fly`.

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

The pinned llama.cpp runs once per session on a free port of `127.0.0.1` and
answers only to a random key that the chat creates for it.
The local provider uses no cloud model key and has no automatic fallback.
Optional tools such as `--fly` can still contact external services. Local
chat runs on the current system and has the same file permissions as
other chat modes. In a guest mode its commands run in the guest. The
separate NixOS guest of `just vm` runs the scripted provider.

Use `SHOPPER_THREADS` to tune CPU usage. The default is six threads or
fewer on smaller machines. The local profile uses an 8192-token context,
512 output tokens per call and up to four calls per turn, or 32 in a
guest mode. Start a new session for unrelated work. Small models can skip tools or guess answers.

Read the [architecture and experiment plan](docs/architecture.md) for
the execution path, trust boundaries and comparison method.

## Host testing and skills

Run these commands from a trusted checkout. Host mode uses the current
user's permissions. No machine rebuild, service installation or model
account is required.

```sh
nix develop
just program-test
build/shopper skills
just local --skill blood cli/package.blood
just local --plain --skill nixos-mcp-rust --nix
```

The program test runs the built program with an offline tool call, skill selection,
a planned local model and the pinned helper programs. Pipe one prompt per
line to `build/shopper chat local` for headless use with the local GGUF.

The [skill catalog](skills/catalog.json) is the allowlist. The default guest
prompt lists names and descriptions. The model reads individual guides from
`/context/skills/NAME.md` as needed. Use `--skill git-expert` to put a full
guide directly in the prompt, including in host chat. Repeat `--skill NAME` to combine them.
`sangulum.build` is an alias for `sangulum-build`. Add a skill by creating
`skills/NAME/SKILL.md` with a name and a one-line description and including
the name in the catalog. The installed package uses its bundled catalog.
Rebuild after editing. No home-directory skill search is performed.

| Guidance                                            | Capabilities                                                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `linux-engineer`, `process-debugging`, `nix-native` | Linux evidence, process diagnosis and Nix build reasoning                                                   |
| `git-expert`                                        | Repository discovery, worktrees, history, object storage and optional Git tools                             |
| `blood`                                             | Blood development                                                                                           |
| `sangulum-build`                                    | What a change affects, and builds and tests of the targets in `BUILD.sangulum`                              |
| `sangulum-engine`                                   | Copies of the workspace to try several solutions side by side                                               |
| `ichnora-memory`                                    | Add `--memory` to enable service history for the current worktree.                                          |
| `nixos-mcp-rust`                                    | Add `--nix` to enable `nix_inputs` for the current flake.lock.                                              |
| `rlm`                                               | Large inputs with slices, sub-queries and snapshots. Add `--shell`, `--nix-rlm` or `--blood` for the tools. |
| `rlm-blood`                                         | The RLM kernel of `--blood`: finding, counting and quoting in one long text, also with `rlm-blood` in bash. |

Selecting guidance never enables tools. A cloud model can receive selected
tool results, including lockfile metadata or retrieved memory. Check the
checkout before enabling either tool. The Rust MCP adapter accepts one
fixed local operation. It passes no model-selected paths or commands.

The Linux package pins the [Ichnora 0.33.0 CLI](https://github.com/timfewi/ichnora/releases/tag/v0.33.0).
An existing memory service and a matching project scope are required for
retrieval. The program never enrolls a checkout. On macOS,
memory requires an independently installed compatible client.

## Platforms

| Platform            | Capabilities                                                             | Verification                      |
| ------------------- | ------------------------------------------------------------------------ | --------------------------------- |
| NixOS on x86-64     | Chat, Linux probes, service and store inspection, guest shell, KVM guest | Built and tested                  |
| Other x86-64 Linux  | Chat and local probes, systemd and Nix when available                    | Native CLI smoke-tested on Ubuntu |
| ARM64 Linux         | Same flake package and development shell                                 | Evaluated only                    |
| Apple Silicon macOS | Chat, files, basic platform and interface queries, Fly.io CLI            | Evaluated only                    |

The build uses Blood 0.0.26. Its x86-64 release targets x86-64-v3.
Use macOS 15 or newer on Apple Silicon. Linux pressure, systemd and GPU
probes require the corresponding Linux interfaces. Nix is needed for the
build instructions on every platform.

## Development

```sh
nix develop
just build
just check
build/shopper
```

`nix develop` provides all project tools, including Blood, Clang, llama.cpp,
mcp-nixos and Fly.io's `flyctl`.

| Command                                        | Result                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `nix build`                                    | Packaged CLI                                                                                      |
| `just local cli/package.blood`                 | Interactive local model session                                                                   |
| `nix flake check`                              | Build and smoke-test the local target                                                             |
| `just program-test`                            | Run the built program without a guest                                                             |
| `just shell-test`                              | Check the guest modes with real virtual machines                                                  |
| `just sangulum`                                | Build and test the Blood program with [Sangulum Build](https://github.com/timfewi/sangulum.build) |
| `just vm-test`                                 | Boot the isolated guest and check two offline sessions                                            |
| `just vm`                                      | Open the guest on the terminal                                                                    |

`just sangulum` compiles in separate workspaces that contain only the files declared in
[BUILD.sangulum](cli/BUILD.sangulum), so add new source files to that list. It takes
about five seconds each time. `just build` is faster because it reuses results.

Keep `build/lib` beside the development binary. The program itself runs the
model turns and tools. With a guest mode it starts a second copy of itself as
the kernel of the guest. When input is not a terminal, a failed turn ends the chat with a
nonzero status. A patch that could not be saved is tried again after the next turn
and gives a nonzero status if it is still unsaved at the end. For unattended runs set a deadline in the calling process.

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
The module installs the program. Set `withGuest = true` to include the
guest shell on x86-64. The optional CLI setting also puts
`flyctl` on PATH. The module creates no user, daemon or credentials.

## Use a cloud model

Type `/login` in a chat, choose a provider and paste the API key when the field asks for
it, because only that field hides the text. Shopper asks the provider whether the key is
valid, stores it and lists the models. `/model` changes the
model at any time, also in the middle of a chat. The new model gets your messages and
the answers so far, but not the details of earlier tool calls. Files in the guest stay.

Stored keys are plain text in `~/.config/nix-store-shopper/keys.json`, which only your user
can read. A key belongs to its server, so another address in `providers.json` needs a new
login. A key in the environment comes first and is never stored.

On the command line name a model as `PROVIDER/MODEL`. `shopper providers` lists the
providers and whether you can use them. Models that start with `claude-` belong to Anthropic
and other names without a provider to OpenAI.

| Provider      | Access                              | Example                                     |
| ------------- | ----------------------------------- | ------------------------------------------- |
| `anthropic`   | `ANTHROPIC_API_KEY`                 | `anthropic/claude-haiku-5-5`                |
| `openai`      | `OPENAI_API_KEY`                    | `openai/MODEL`                              |
| `chatgpt`     | ChatGPT plan after `codex login`    | `chatgpt/MODEL`                             |
| `openrouter`  | `OPENROUTER_API_KEY`                | `openrouter/MAKER/MODEL`                    |
| `opencode`    | `OPENCODE_API_KEY`                  | `opencode/MODEL`                            |
| `opencode-go` | `OPENCODE_API_KEY`                  | `opencode-go/MODEL`                         |

Only Anthropic was tested with real requests. The other providers are tested
against recorded forms of their APIs.

The ChatGPT login belongs to the Codex CLI. The chat reads it from
`~/.codex/auth.json` and never renews it, so start `codex` once when it has expired.
Only the address of ChatGPT gets this login.

Add a server or change the address of a known one in
`~/.config/nix-store-shopper/providers.json`. `wire` is `completions`,
`responses` or `messages`. `key` names the environment variable with the key
and is left out for a server without one. A `http` address is accepted
only here.

```json
{
  "lab": { "url": "http://127.0.0.1:8080/v1", "wire": "completions" },
  "proxy": { "url": "https://models.example.com/v1", "key": "PROXY_API_KEY", "wire": "messages" }
}
```

Encrypted connections use TLS 1.3 and the certificates of the system. Set
`SSL_CERT_FILE` to use others.

If you prefer not to store a key, put it into the environment of the chat, for example
from a secret manager. Keep keys out of the repository. This asks for the key without
showing it.

```sh
read -rs ANTHROPIC_API_KEY && export ANTHROPIC_API_KEY
build/shopper chat claude-sonnet-5-6 cli/src/tools/budget.blood
```

The first free-form message can incur charges.

- **Read** selected regular files by passing paths such as `cli/src/main.blood`.
  Add `--edit` to allow changes to those files. Review the diff afterward.
  An edit stops if the file changed since the model read it. Only a save in
  the same instant can be lost. Path checks assume a trusted, stable directory.
  They are not a sandbox.
- **Inspect** with `/system`, `/budget`, `/cluster`, `/network`, `/inference`
  or `/inspect UNIT.service`. Cluster data covers the current node only.
  Slash commands display results locally. The model can also request
  service snapshots on Linux unless you use `--plain`.
- **Recall** with `--memory` to let the model query an installed Ichnora
  CLI for service history. Retrieval checks project and worktree scope.
- **Share deliberately.** Live providers can receive prompts, selected
  code, resource estimates, service paths and enabled tool results. The
  model has no shell, build or deployment tool on the host.

## Fly.io

Use the explicit executable name to avoid collisions with Concourse CI.

```sh
nix run .#flyctl -- version
nix run .#flyctl -- tokens create sprites --help
```

Inside the development shell, add `--fly` to a chat to enable the optional
`fly_read` tool. It exposes selected help topics and names of Sprites
starting with `nix-store-shopper-`. The organization defaults
to `personal`. Set `FLY_ORG` to choose another. Help for a command does
not grant the model permission to run it. Creating, destroying, deploying
and remote execution are unavailable through the tool.

For automation, use a short-lived [Sprites token](https://docs.fly.io/flyctl/cmd/fly_tokens_create_sprites)
limited to the intended resources. Store it separately from model keys.
The chat tool uses an existing Fly.io login or an explicitly supplied `SPRITE_TOKEN`.

## Disposable guest

On x86-64 Linux with KVM, `just vm` boots a NixOS MicroVM with a read-only
store image, a temporary writable overlay and its own Nix database. An
unprivileged service copies `cli/src/tools/budget.blood` to a guest working directory.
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
build/shopper chat claude-sonnet-5-6 --plain cli/src/tools/budget.blood
build/shopper chat claude-sonnet-5-6 cli/src/tools/budget.blood
```

The baseline omits the startup budget and service tool. The second variant
adds both. Lines prefixed with `MEASURE` on stderr record calls, tools with
their place, times, token categories, failures, the verification result and
estimated USD per turn. The
[architecture guide](docs/architecture.md#how-to-measure-speed) defines each value.
Check estimates against billing. Offline counts are synthetic. Include
failed attempts in total cost and score results with held-out checks.
Report pass rate and cost per verified success. Alternate trial order and
record cache hits.

The budget starts with `nproc`, applies cgroup v2 ancestor quotas and
memory headroom, reserves 40 percent and estimates 1 GiB per worker.
Memory or I/O full-stall pressure of at least one percent over ten seconds
suggests one worker. These are heuristics. The CLI recommends explicit
Nix daemon job and core limits without changing system settings.
