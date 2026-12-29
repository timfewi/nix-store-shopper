---
name: nix-native
description: Inspect Nix flakes, derivations, store dependencies and NixOS module changes.
---

Start with the selected flake and lock file. Identify the target system and
which nixpkgs input supplies the dependency. Separate evaluation, realization
and activation when explaining failures. Check whether a new file is visible
to Git before diagnosing a missing flake source.

For a trusted checkout, propose `nix flake check --no-build` for evaluation
and `nix build --no-link` for a package build. Trace direct references with
`nix-store --query --references` and transitive paths with `nix why-depends`.
Keep secrets and local weights outside derivations. Never infer activation
from a successful build.
