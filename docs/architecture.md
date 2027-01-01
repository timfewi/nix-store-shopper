# Execution model and experiment plan

The first question is whether a small local model and precise OS queries
can finish common coding tasks quickly enough to keep the developer in
the terminal. A useful answer must be checkable. Speed alone can reward
a model that skipped the work.

## Ownership

| Directory | Responsibility |
| --- | --- |
| `cli/src/` | The whole program: chat, providers, tools, screen, host kernel, guest agent and local diagnostics |
| `cli/openssl/` | C shim between the TLS provider in `cli/src/providers/network/openssl/` and OpenSSL. Both come from Blood 0.0.26 under its [MIT license](../cli/openssl/LICENSE). The shim differs only in the namespace. The provider also implements the `tls.Tls` effect of Blood 0.0.30 and refuses to act as a server. They are copied because Blood compiles the C code of a fetched package only with headers outside of the Nix store. |
| `guest/` | Init, Bash loop, `ask` and Nix cells inside the guest |
| `nix/` | Reproducible package, development dependencies, NixOS module, shell guest and disposable NixOS guest |
| `skills/` | Declarative catalog and per-task guidance. A skill changes the prompt only. |

Inside `cli/src/`:

| Folder | Responsibility |
| --- | --- |
| `main.blood` | The commands of the program |
| `agent/` | A chat from its options to its last turn, the loop of one turn and its measurements |
| `prompts/` | The system prompt and the skills |
| `tools/` | The tools of a session, files on the host, and read-only questions to the host, the project memory, locked inputs and Fly.io |
| `providers/` | Which provider serves a model, prices and llama.cpp |
| `providers/api/` | One conversation and its form in the three APIs |
| `providers/network/` | Requests with streaming and retries, HTTPS and TLS |
| `sandbox/host/` | A guest session on the host: the copy of the project, the kernel process with its budget and ledger, patches and cleanup |
| `sandbox/guest/` | The guest agent and its side of the RLM kernel |
| `terminal/` | Output for people and scripts, the input field and panes |
| `tests/` | Tests of the whole program and their helpers. Those in `tests/vm/` start guests. |

All folders share the namespace `nix_store_shopper`, so moving a file changes no
code. Only the copied TLS provider in `providers/network/openssl/` has its own. Unit tests
stand below the code that they test or next to it.

The repository root holds the entry points for Nix and Just. The model file is
runtime data. The package and guest contain no weights, prompts from sessions
or credentials.

## One chat turn today

```mermaid
flowchart TD
    Input[Terminal or pipe] --> CLI[Blood CLI]
    CLI -->|Slash command| Probe[Local OS query]
    Probe --> Output[Terminal or stdout]
    CLI -->|Prompt| Agent[Agent loop]
    Agent --> Provider{Selected model}
    Provider --> Local[Private llama.cpp server]
    Provider --> Script[Offline fixture]
    Provider --> Remote[Explicit cloud model]
    Local --> Decision{Model response}
    Script --> Decision
    Remote --> Decision
    Decision -->|Tool request| Check[Check capability and arguments]
    Check -->|Result or error| Agent
    Decision -->|Text| CLIOut[Filter terminal control characters]
    CLIOut --> Output
    Decision -->|Usage| Measures[MEASURE on stderr]
```

1. **Start once.** The chat takes the model of the command line or the one of the last
   choice and opens the input field. A guest boots meanwhile, and the first message waits
   for it. Requests carry the credential of the selected provider. `/login` and `/model` also
   use the others to list their models. No helper program and no guest receives a credential. The instructions contain a budget snapshot except
   in plain mode. Named skills come from the bundled catalog.
   Tools follow from the explicit options and selected files. Local mode starts one model process for the chat.
2. **Route by intent expressed in the command.** A slash command stays
   on the machine. A normal prompt goes to the explicitly selected provider. No
   automatic model switch can move local work to a paid provider.
3. **Gather evidence.** The model chooses from registered tools. File
   operations recheck the selected path. Local reads return at most 60
   lines and 4096 characters of source per request. A service observation
   checks for changes across the query before reporting a store relation.
4. **Bound the loop.** Return tool results to the same session until the
   model answers or hits its call limit. The limit is four for local chat,
   twelve for other chat providers and 32 in a guest mode. Tool errors are counted separately.
   A completed response can still be incorrect.
5. **Present and measure.** On a terminal the answer and each tool call
   appear as they arrive. In a pipe the answer follows as a whole, except from a
   local model. A failed turn ends a piped chat with a nonzero status. Treat partial output
   as provisional. On exit the chat stops the local model and the kernel and
   removes their private directories.

A conversation is a list of finished JSON fragments in the form of the
provider's API. A response goes back unchanged with the next request,
including signed or encrypted reasoning, and nothing before it is ever
rewritten. That keeps the prompt cache of the provider valid. A request
is repeated up to three times after an overload or a lost connection, but
never once the user has seen text of the answer.

Only `/model` starts the conversation anew, because another provider has another form and
cannot read signed reasoning. The new model gets each earlier message with its final
answer and no tool details. The guest and its files stay as they are.

File checks assume a trusted, stable checkout. Local inference by itself
provides no filesystem isolation. No model-operated shell or deployment
command runs on the host. The NixOS guest of `just vm` uses a disposable
project seed and the scripted provider.

## Guest shell

`--shell` follows the [Recursive Language Model](https://alexzhang13.github.io/blog/2025/rlm/)
idea. Context, resources and memory are files in a REPL. The model reads
slices of them and can put a question about a slice to a fresh context
with `ask`. The depth is one. A sub-query has no tools, as in the
published experiments.

`ask -n PARTS` cuts a text into parts and puts all questions at once. A search by halving
finds the smallest size that the largest part can have. A part gets at most an eighth
more than that, so that it can end at an empty line or at the end of a file. When one
would still exceed 1 MiB with its question and headers, the first header counted as long
as the longest one, nothing is asked. The same goes for bytes that are no UTF-8, because
a model gets text. The guest agent takes all questions of one `ask` and those of others that arrive within 30
milliseconds and sends them to the host in one frame, or in several one after the other
when they are longer than a frame. The kernel on the host grants as many as the turn has
left, the chat asks the provider about them at the same time, and the answers return
together. So several `ask` in the background of one command run together as well. A local
model answers one question after the other. A cell of the RLM
kernel and a Nix cell wait for each answer before they ask again.

```mermaid
flowchart LR
    Model[Model] <--> Chat[Agent loop]
    Chat <-->|JSON lines| Kernel[Blood kernel on the host]
    Kernel <-->|virtio serial| Agent[Blood agent in the guest]
    Agent <--> Bash[Persistent Bash]
    Bash -->|ask| Agent
    Agent -->|Git tree and patch| Kernel
    Kernel -->|Original and patch| Fresh[Check in a fresh guest]
    Fresh -->|Verdict and tree| Kernel
```

The Blood kernel on the host owns everything the model must not decide,
namely budgets, deadlines and the accepted snapshot.

`--blood` adds the kernel of [rlm.blood](https://github.com/timfewi/rlm.blood).
The guest agent starts its kernel `rlm-blood` with the first request, as the
unprivileged user of the shell, and speaks its JSON lines. The kernel holds one
text and compiles each cell with a JIT, so a cell takes milliseconds. It returns
a number or a text and can neither run commands nor edit files. Bash
does that. The kernel gives up files, networks and other programs before it reads
the first request, and each cell runs in a process of its own.

For a sub-query the agent takes the slice from the kernel and asks the host itself,
like an `ask` in the shell and with the same budget. A cell can ask too. The kernel
then sends a `host_request` while the cell waits, and the agent passes the question on
in the same way. A refused or failed question ends the cell and keeps the text. A cell
that uses `try_ask` can go on instead. The waits for the host do not count towards the
time of a cell, so the agent stops one that keeps asking after 10,000 refusals.

The host sends a work limit and a time limit with every cell, and the kernel stops
the cell itself. The work limit is far below the default of the kernel, so an endless
cell usually stops within seconds. The time limit is shorter than the one of the
request. If a request still exceeds its time or the kernel ends, the next request
starts a new one without a text.

`--nix-rlm` offers a single `nix` tool instead. A Nix cell is evaluated like `let` with its
bindings and an optional body, and the names are added to the scope of a
persistent `nix repl`. Nix itself parses each cell, so the shell function
`nixr` only locates the body. `bash`, `ask`, `read` and `write` use
`builtins.exec`. Nix disables it by default because an expression could then
run commands. In the guest the model may run any command anyway. Budgets,
snapshots and checks are the same in all modes.

Every tool declares where it runs. A guest session registers no host tool by
default. Files listed on the command line, `--nix`, `--memory` and `--host` add
one, and the ready line then names all tools outside the guest. `--shell --plain`
leaves only Bash and a short prompt as the baseline for comparisons.

The design follows [Prime Agent](https://github.com/PrimeIntellect-ai/prime-agent),
which runs Python cells with the permissions of the user. Child agents with
tools, saved prompts and background sessions are not part of this version.

The host sends text through a read-only inbox share and announces it with a
small frame, so a stalled guest cannot block the kernel. Patches travel as
Base64 because source files can use any encoding.

### Trust boundary

QEMU runs in bubblewrap with only its Nix closure, the project seed and
the context directory. All shares are read-only. The guest has no network
adapter and no host environment. Its writes live in guest memory. Model
commands run as an unprivileged guest user. The guest agent runs as root
in the guest and the host treats its frames as untrusted text. Frames are
limited to 48 MiB. The live shell reports its own completion. A command can
fake that report, which has the same effect as starting a background job. It
changes neither budgets nor the accepted snapshot. Patches are written to
the state directory and never applied by the program. The session directory holds
a copy of the program for the guests, so a new build does not disturb an open chat.
The kernel removes the directory when the chat ends or is killed. What stays behind when both
are killed at once is readable by its owner alone and goes with the next chat.
That chat finds the owner by its process number, so containers with their own
process numbers need separate state directories.
On Linux the same holds for a local model whose chat was killed.

Two assumptions remain. The checkout is trusted and stable while the seed is
copied, as for the other file tools. The guest agent follows the protocol. A
model command that became root in the guest could stall the chat, but it would
still face the same read-only shares and the checked export.

A snapshot is a Git tree of the workspace, stored as a patch against the
original. It holds the files of the original and every new file that no
ignore rule matches. It depends on the workspace alone and not on earlier
snapshots. A check, a rollback and a lost guest all use
the same operation. The kernel boots a new guest, applies the patch and
compares the tree hash. Nothing else survives, including background
processes, temporary files and store paths built by the model. The check
command comes from the user. A patch is limited to 8 MiB.

A check runs the code of the patch, for example its tests, and that guest
reports the exit code. A passed check means that the command succeeded with
exactly these files in a guest without leftovers of the session. It is no proof
against code that was written to fake a success, so review a patch before you
apply it.

The guest uses virtio over PCI. With virtio-mmio about three percent of
430 stress boots stopped answering 9p requests. With PCI none of 201 did. The
cause inside QEMU is unknown.

### What is formally covered

`cli/src/sandbox/host/ledger.blood` models a turn as a state machine with the phases
Idle, Running, Asking and Checking. With `s` steps, `q` sub-queries and
the open work `w` (0 when Idle, 2 when Asking, otherwise 1), let

```text
μ = 3s + 2q + w
```

| Property | Argument |
| --- | --- |
| Every event except a new user turn lowers μ | Starting costs 3 and opens 1. `n` questions of an `ask` cost 2n and open 1. Every other event closes work. |
| A turn has at most 3·34 + 2·16 = 134 kernel events | μ is a natural number and strictly decreases. The longest sequence has 100. |
| The host can always close a turn | Two of the 34 steps are reserved for the final snapshot and its check. |
| The accepted snapshot changes only through a passed check | It is the only transition that assigns it. |

`successor` is the only transition function. Its `ensures` clause checks on every
call at runtime that μ falls and that only a passed check changes the accepted
snapshot. The bound on events follows from the first of these. The two closing
steps are kept by a guard in `successor`, which a unit test covers. Another one
enumerates all states
with up to four steps and four sub-queries against every event and counts the
enabled transitions. This is a bounded exhaustive check with a short case
argument. It is not a machine-checked proof. The I/O code, Git, QEMU and the
quality of the check command are outside the model. Each command has an
absolute deadline. Only a budgeted `ask` extends it. The chat limits that wait
to 120 seconds. The kernel trusts the chat as its parent process and stops
when the chat closes the channel.

## How to measure speed

Send standard error of a chat to a file. Each turn then writes a line there that
starts with `MEASURE` and holds JSON.

| Metric | Measurement |
| --- | --- |
| `firstTextMs` | Prompt submission to the first model text delta, excluding tool markers |
| `inferenceMs` | Sum of all model requests including sub-queries |
| `verificationMs` | Final snapshot and check after the model finished |
| `totalMs` | Prompt submission through the result that the user sees |

Each turn reports its result after the final verification. `modelCompleted`
only says that the model stopped normally. `callLimitReached` marks a turn that
used up its model calls and `stopReason` names why the last response ended.
`verificationPassed` says whether
the final workspace passed the project check. It is null without a check, without
edits and when the check could not finish. `verificationInterrupted` marks that last
case, for example a lost check guest or an expired limit. `patchExported` says whether the
user received a patch and `exportFailed` that an accepted one could not be
saved. An interrupted turn reports what it cost so far, without
the request that was still running.

Failures have different kinds. `toolFailures` counts calls that did not run to
their end, such as refused steps, expired limits or a lost guest.
`subQueryFailures` counts sub-queries without an answer, even when the command
around them continued. `commandFailures` counts commands that ran and returned
an error status. A command that worked without solving the task shows only in the verification.
`tools` names each call with the place where it ran.

The small benchmark detects regressions in a single workflow. To compare
thread counts, alternate runs using the same model, prompts, tool set and
power settings. Separate first turns from follow-ups. For larger samples
report median and p95 latency, correctness, tool errors and model calls.
Count cloud spend separately. Local estimated USD is null.

## Proposed next experiments

| Order | Change one thing | Evidence required to keep it |
| --- | --- | --- |
| 1 | Compare model-selected reads with a bounded automatic read for a single explicitly selected file. | Correct answers on unseen files with fewer model calls and lower median latency. Include tasks where the file is irrelevant. |
| 2 | Compare plain chat with Linux service and budget tools on the same disposable guest seed. | Reproduce the active unit and store relation, including a wrapper and a restarted service. Reject unsupported restart advice. |
| 3 | Compare `--shell --check` with selected-file editing on the same tasks. The mechanism exists. Its benefit is unmeasured. | More verified patches per minute on held-out checks. Repeat the exported patch from the original seed and obtain the same verdict. |
| 4 | Compare `ask` on slices with one long prompt and with search only. | Higher accuracy on inputs beyond the context window, including the cost of all sub-queries. |
| 5 | Compare local-only and explicitly authorized cloud runs on the same tasks. | Report verified tasks per minute and cost per success including failures. Keep cloud access opt-in. |

Start with one worker. Add parallel workers only after a single task can be
replayed from a clean seed. Measure CPU, memory and I/O pressure alongside
queue time before introducing adaptive concurrency.
