---
name: nixos-mcp-rust
description: Use the Rust mcp-nixos server to identify locked flake inputs and scope Nix lookups.
---

With `--nix`, call `nix_inputs` to read the current project's flake.lock.
Identify the locked owner, repository and revision for each relevant input.
Report missing or conflicting pins explicitly. A lock entry does not prove a
package was installed or activated.

For a separate MCP client, select `nix` with `action=info`, `source=pinned`,
the package or option and the target system when checking a project pin.
Label remote catalogue results with their channel. Keep private repository
paths and credentials out of remote queries.
