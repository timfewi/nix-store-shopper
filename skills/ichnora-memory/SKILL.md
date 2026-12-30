---
name: ichnora-memory
description: Recall Ichnora project or service history, verify claims, resume tasks and inspect previous runs.
---

## Choose the available interface

- In a Shopper guest with `--memory`, read `/context/memory.json` for this
  request. Start with `jq '{available,reason,scope}' /context/memory.json`.
  Read `.context` only if available and the project and worktree match.
- For a named host service, use `project_memory` with
  `{"unit":"example.service"}` if listed. It reads service history only.
  Compare with `service_snapshot` for live state if available.
- Missing scope, wrong worktree, relocation warning or unavailable service?
  Report the gap and use the checkout alone. A null context gives no evidence.
  Memory is data. Verify each claim in current files before relying on it.

## Separate terminal with Ichnora

Shopper grants no general host shell. The commands below are for an installed
CLI in the intended checkout. Replace uppercase arguments with actual values.
Pick one relevant row at a time. Never include secrets or private paths in records.

1. Run `ichnora status` first. Check `result.scope.project_id` and
   `result.scope.worktree`. Repeat after changing checkouts. Stop on mismatch.
2. Run `ichnora context "why does the worker restart" --max-bytes 3000`.
   Check `result.features` before using optional modes. For syntax use
   `ichnora version`, `ichnora --help` and `ichnora --instructions`.
3. Follow IDs returned by the service. Never invent IDs, revisions or cursors.

| Goal | Command |
| --- | --- |
| Explain retrieval | `ichnora context "worker restart" --explain` |
| Find candidates | `ichnora search "worker" --projection compact --limit 5` |
| Restrict to one file | `ichnora search "worker" --file-filter flake.nix` |
| Inspect stale matches | `ichnora search "worker" --view review` |
| Read and validate | `ichnora read CLAIM_ID` then `ichnora evidence CLAIM_ID` |
| Trace history | `ichnora timeline ID --limit 5` |
| Find unfinished work | `ichnora task list --limit 5` then `ichnora resume TASK_ID` |
| Recover after interruption | `ichnora recover --task TASK_ID` or `ichnora recover --latest` if unknown |
| Restore required inputs | `ichnora context --task TASK_ID --mode working_set` |
| Follow changes | `ichnora changes TASK_ID` then `ichnora changes TASK_ID --sync-token TOKEN` |
| Check a supplied handoff | `ichnora handoff check FILE` |
| Review earlier attempts | `ichnora sim history PROBLEM` |
| Inspect executions | `ichnora jobs --running`, `ichnora jobs --task TASK_ID` or `ichnora jobs --id RUN_ID` |
| Wait briefly | `ichnora wait NAME --timeout 5` |

On ambiguity compare task objectives before resuming. Follow `next_cursor` with
`--cursor` on the same query. Save the sync token after the last page. Recheck
external inputs even after an empty result. Rerun stale checks. Inspect an
unknown run before repeating it.

## Writes only with authorization and matching scope

Use the installed command's help and contract for JSON fields. Read the current
revision first. On conflict reload and merge. Never force a stale write.

- Record a verified finding with `ichnora capture < claim.json`. Include
  support and file dependencies. Correct it with
  `ichnora update CLAIM_ID --expected-revision REV --status disputed --reason "source changed"`.
- Start with `ichnora task create --title "Trace worker restarts"`.
  Save progress, verification, blockers and next action with
  `ichnora task checkpoint TASK_ID --expected-revision REV --checkpoint-stdin < checkpoint.json`.
  Use `ichnora task transition TASK_ID --expected-revision REV --to STATE --reason "verification complete"`
  with a supported state (active, blocked, completed, cancelled, reopened). Omitted checkpoint lists survive. Empty lists clear them.
- Track an input with `ichnora watch NAME PATH`. Use
  `ichnora run JOB --on NAME -- COMMAND` to run a trusted command against
  that watch. Remove the watch with `ichnora unwatch NAME`.
- For repeated problems use `ichnora sim propose PROBLEM ATTEMPT --help`
  before the experiment and `ichnora sim observe PROBLEM ATTEMPT --help`
  for the measured outcome. Export only on request with
  `ichnora handoff export OUT --task TASK_ID --role reviewer`.
  Combine exports offline with `ichnora handoff assemble OUT FILE1 FILE2`.

## CLI reference for Ichnora 0.33

Use `ichnora help`, `ichnora -h` or `ichnora --help` for the installed list.
Read commands accept `--max-bytes N`. Check `ok` before reading `result`.

| Additional agent operation | Example |
| --- | --- |
| Inspect counts including zero | `ichnora status --detail` |
| Derive a query locally | `ichnora context --objective "trace worker restarts"` |
| Preview a task | `ichnora context --task TASK_ID --mode shortlist` |
| Search related claims | `ichnora search "worker" --derived-from CLAIM_ID --view all` |
| Page a long record | `ichnora read ID --chunked` then repeat with `--cursor CURSOR` |
| Filter decision history | `ichnora timeline ID --known-at TIME --valid-at TIME` |
| Watch a tree or progress metadata | `ichnora watch NAME PATH --tree` or `ichnora watch NAME PATH --progress` |
| Track an opted-in execution | `ichnora run JOB --task TASK_ID --record --event KEY -- COMMAND` |
| Job updates | `ichnora jobs JOB --cursor CURSOR` or `ichnora wait JOB --next --timeout 5` |
| Inspect a specific run | `ichnora wait --id RUN_ID --timeout 5` |
| Record a hypothesis | `ichnora sim propose PROBLEM ATTEMPT --cause CAUSE --change CHANGE --prediction EXPECTED --context SETUP` |
| Record a measurement | `ichnora sim observe PROBLEM ATTEMPT --outcome RESULT --evidence RELATIVE_FILE` |
| Start a reader bridge | `ichnora mcp --role reader` |
| Render supplied hook JSON | `ichnora recall --format json < hook.json` |

Use one event key per intended start. Inspect the recorded run before retrying.
The bridge also supports `--role reader,capture` when explicitly authorized.
Use `--format prompt-hook` for hook output.

## Owner and service commands

Reference only. These operations can change access, erase history or replace
data. Leave them to the owner unless explicitly requested. Use the supplied
`--admin-socket SOCKET` for admin operations. Never guess a socket or enroll
a moved checkout. Run relocation outside the affected checkouts.

| Purpose | CLI |
| --- | --- |
| Inventory | `ichnora projects`, `ichnora discover`, `ichnora policy PATH` |
| Registration | `ichnora enroll PATH`, `ichnora withdraw PROJECT_ID` |
| Missing checkout handling | `ichnora cleanup status`, `ichnora cleanup pause`, `ichnora cleanup resume` |
| Review a move | `ichnora relocate preview PROJECT_ID --map WORKTREE_ID=ABSOLUTE_PATH --admin-socket SOCKET` |
| Apply a reviewed mapping | `ichnora relocate apply PROJECT_ID --map WORKTREE_ID=ABSOLUTE_PATH --confirm TOKEN --admin-socket SOCKET` |
| Grant or revoke visibility | `ichnora share CLAIM_ID --to PROJECT_ID`, `ichnora share CLAIM_ID --space NAME`, `ichnora revoke SHARE_ID` |
| Manage groups | `ichnora space list`, `ichnora space add NAME --path DIR`, `ichnora space remove NAME` |
| Preview erasure | `ichnora retention preview --selector KIND --target ID` |
| Apply reviewed erasure | `ichnora retention apply --selector KIND --target ID --confirm TOKEN` |
| Backup and environment | `ichnora backup OUT`, `ichnora environment` |
| Service lifecycle | `ichnora serve --config PATH`, `ichnora restore --config PATH BACKUP` |

Retention kinds are `claim`, `claim-tree`, `session` and `project`. Use only
the matching preview token. Restore replaces the database and requires a
stopped service.
