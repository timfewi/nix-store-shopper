---
name: nixos-mcp-rust
description: Use Shopper nix_inputs or a separate Rust mcp-nixos client to verify lock revisions, packages, options and channels.
---

## Shopper host tool

Check the tool list. With `--nix`, call `nix_inputs` with exactly `{}`.
Shopper asks the Rust server for the current host checkout's lock. The
tool cannot accept another path, command, package name or action. A
selected skill grants no extra tools. Use nix-native for local CLI checks.

1. Find the requested **input name**. Record owner, repository, revision
   and hash if supplied. Two inputs can use the same repository at
   different commits. Check which input the consumer imports.
2. On truncation, read the permitted `flake.lock` directly. A missing row
   in a truncated summary proves nothing. In a guest check the copy for
   local edits before comparing it with the host result.
3. If the tool is absent or fails, inspect the lock with the commands
   below where a shell exists. Otherwise request the relevant lock nodes.
   Report missing evidence instead of substituting an unrelated channel.

```sh
jq -r '.root' flake.lock
jq '.nodes[.root].inputs' flake.lock
jq '.nodes | to_entries[] | {id: .key, rev: .value.locked.rev}' flake.lock
rg -n 'inputs|follows|nixpkgs|runtime' flake.nix
```

For a string input ID look up `jq '.nodes["NODE_ID"].locked' flake.lock`.
An array represents a follows path. Resolve each step through the inputs
of the referenced node. Never assume every input is named nixpkgs or
has a Git revision. A path input can use another identity.

## Separate MCP client with the full nix tool

Only use these argument objects when that client exposes the matching
schema. Replace the sample system and query. Use local lock inspection
before any remote lookup. Keep private repository details out of queries.

| Intent | Arguments for nix |
| --- | --- |
| Read pins without fetching | `{"action":"flake-inputs","type":"lock","flake_dir":"."}` |
| Inspect an archived input | `{"action":"flake-inputs","type":"ls","query":"nixpkgs"}` |
| Check a package against the pin | `{"action":"info","source":"pinned","query":"hello","system":"x86_64-linux"}` |
| List channel identifiers | `{"action":"channels"}` |
| Search package names | `{"action":"search","query":"ripgrep"}` |
| Find a program provider | `{"action":"search","type":"programs","query":"rg"}` |
| Find the package owning a file | `{"action":"search","source":"nix-locate","query":"include/zlib.h"}` |
| Find NixOS options | `{"action":"search","type":"options","query":"openssh"}` |
| Inspect an exact option | `{"action":"info","type":"option","query":"services.openssh.enable"}` |
| Browse Home Manager | `{"action":"browse","source":"home-manager","query":"programs.git"}` |
| Search Darwin options | `{"action":"search","source":"darwin","query":"homebrew"}` |
| Check a cache result | `{"action":"cache","query":"hello"}` |
| Search documentation | `{"action":"search","source":"nix-dev","query":"derivation"}` |

Use an actual channel from `channels` for a channel-specific lookup.
For package version history use the separate `nix_versions` tool when
provided. Keep channel index revisions distinct from branch heads.

## Interpret the result

- A lock revision identifies source. A package version also depends on
  system, overlay and configuration. Check the project's evaluated output.
- An option declaration describes a possible setting. Inspect the machine's
  evaluated config to establish its value.
- Cache availability does not establish a local realization. Check the
  store path on the target. For activation compare the running generation.
- Report source, revision or channel, target system and uncertainty. If
  results disagree, show which source each answer used.
