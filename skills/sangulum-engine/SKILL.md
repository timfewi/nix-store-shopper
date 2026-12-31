---
name: sangulum-engine
description: Fork workspaces to try several changes side by side, replay commands, compare checkpoints and diagnose VM backends.
---

Sangulum Engine copies a project into named workspaces. Use it to try two or more
solutions side by side, to repeat a command from exactly the same files or to compare
states. For a single change edit the project directly.

A Shopper guest has it ready to run as `sangulum engine`. `sangulum engine --help` lists the
commands. Where only the Engine is installed, the program is `sangulum-engine` with the same
commands. Outside of a guest set `SANGULUM_HOME` to a private absolute directory outside
the project. A chat without a guest cannot run commands, so suggest them there.

## Try several solutions

```sh
sangulum engine prepare --source . --working-tree --name start --json
sangulum engine fork start --name first --json
sangulum engine fork start --name second --json
```

1. `prepare` saves the files as they are now, without ignored ones. `--rev HEAD` in place
   of `--working-tree` takes the last commit instead.
2. Each `fork` prints a `workspace_path`. Edit the files there.
3. Test each one: `sangulum engine exec first --json --timeout 60 -- COMMAND ARG`.
4. Compare: `sangulum engine diff first --json` lists what changed since `start`.
5. Take the winner: `sangulum engine checkpoint first --name good --json`, then
   `sangulum engine export start good --output /tmp/good.patch --json` and
   `git apply /tmp/good.patch` at the top of the project.
6. `sangulum engine drop second --json` removes a workspace that nobody needs.

Names are used once. `sangulum engine list --json` shows the ones taken.

## Run and repeat

- Everything after `--` is the program and its arguments. For pipes write `-- bash -c '...'`.
- The JSON answer has the run ID, `exit_code`, `timed_out` and the paths of the logs.
  Exit 124 with `timed_out` is the time limit. A failed command can leave changes behind.
- `sangulum engine replay RUN_ID --name again --json` runs a command once more from the
  files that it started with. Use it to tell a flaky test from a real failure.
- A copy does not isolate anything: a command reaches the files and the network of its user.
  In a Shopper guest the virtual machine does that. On a host add `--sandbox` and run
  trusted commands only.

## Backends and storage

`directory` is the default and needs nothing else. `sangulum engine capabilities --backend
firecracker --json` tells in `available` and `reason` whether virtual machines work.
They need `/dev/kvm` and a boot bundle, which a Shopper guest does not have. If a person
asked for a virtual machine, say that it is missing instead of using a directory.

`sangulum engine gc --dry-run --json` shows what could be removed. Remove saved states only
when the person asked for it, with `gc --collect` or `gc --collect --expire NAME`.
