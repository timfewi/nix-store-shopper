# Execution model and experiment plan

The first question is whether a small local model and precise OS queries
can finish common coding tasks quickly enough to keep the developer in
the terminal. A useful answer must be checkable. Speed alone can reward
a model that skipped the work.

## Ownership

| Directory | Responsibility |
| --- | --- |
| `cli/src/` | Blood entry point, terminal and pipe input, resource estimates, local diagnostics and child process protocol |
| `bridge/` | Pi session, prompt, turn limits, tool events and per-turn measurements |
| `bridge/providers/` | Scripted, local and hosted inference, including process lifetime for llama.cpp |
| `bridge/tools/` | Selected-file permissions, service evidence, project memory, Rust MCP lock inspection and Fly.io queries |
| `nix/` | Reproducible package, development dependencies, NixOS module and disposable guest |
| `skills/` | Declarative catalog and per-task guidance. A skill changes the prompt only. |
| `tests/` | Offline integration checks and the host smoke test. Blood unit tests live beside the functions they cover. |
| `benchmarks/` | Real-model experiments with independently checked outcomes |

The repository root holds the entry points for Nix, devenv, SecretSpec
and Just. The model file is runtime data. The package and guest contain
no weights, prompts from sessions or credentials.

## One chat turn today

```mermaid
flowchart TD
    Input[Terminal or pipe] --> CLI[Blood CLI]
    CLI -->|Slash command| Probe[Local OS query]
    Probe --> Output[Terminal or stdout]
    CLI -->|Prompt| Agent[Pi session]
    Agent --> Provider{Selected model}
    Provider --> Local[Private llama.cpp socket]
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

1. **Start once.** Blood passes only the selected credentials and runtime
   settings to the bridge. The first request contains a budget snapshot
   or an empty string in plain mode. The bridge resolves named skills against the bundled catalog.
   Pi registers tools from the explicit options and selected files. Local mode starts one model process for the chat.
2. **Route by intent expressed in the command.** A slash command stays in
   Blood. A normal prompt goes to the explicitly selected provider. No
   automatic model switch can move local work to a paid provider.
3. **Gather evidence.** The model chooses from registered tools. File
   operations recheck the selected path. Local reads return at most 60
   lines and 4096 characters of source per request. A service observation
   checks for changes across the query before reporting a store relation.
4. **Bound the loop.** Return tool results to the same session until the
   model answers or hits its call limit. The limit is four for local chat
   and twelve for other chat providers. Tool errors are counted separately.
   A completed response can still be incorrect.
5. **Present and measure.** Each JSON line from the bridge has `ok`, `text`
   and `more`. Local text and tool names arrive incrementally. A final frame
   ends the response. A failed turn exits nonzero. Treat partial output
   as provisional. Blood closes stdin on exit so the bridge can stop the
   model and remove the private socket.

File checks assume a trusted, stable checkout. Local inference by itself
provides no filesystem isolation. There is no model-operated shell or
deployment command. The current MicroVM uses a disposable project seed
and the scripted provider. The host model has no connection to the guest.

## How to measure speed

Run `just bench-local` inside `nix develop`. Each of three new processes
must read the package manifest, return the actual toolchain version and
answer a short follow-up without another tool call. The benchmark checks
the manifest itself. It fails if any trial fails. The OS may cache model
pages across trials.

| Metric | Measurement |
| --- | --- |
| `readyMs` | Spawn to the ready line, including server startup |
| `firstTextMs` | Prompt submission to the first model text delta, excluding tool markers |
| `ms` | Prompt submission through the complete turn including tools |
| `wallMs` | Whole two-turn session including startup and shutdown |
| `msPerSuccess` | Total wall time of all trials divided by verified successes, or null if none passed |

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
| 3 | Run an allowlisted build and test in a disposable guest. Export a reviewed patch only after the checks pass. | No host writes or secrets in the guest. Repeat from the original seed and obtain the same verified result. |
| 4 | Compare local-only and explicitly authorized cloud runs on the same tasks. | Report verified tasks per minute and cost per success including failures. Keep cloud access opt-in. |

Start with one worker. Add parallel workers only after a single task can be
replayed from a clean seed. Measure CPU, memory and I/O pressure alongside
queue time before introducing adaptive concurrency.
