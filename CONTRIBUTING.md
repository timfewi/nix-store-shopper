# Contributing to Nix Store Shopper

Start with the [architecture](docs/architecture.md) to find the component
that owns the behavior. Open an issue for design changes so others can
discuss the trade-offs before implementation.

## Run the checks

From the repository root with Nix flakes enabled, run

```sh
nix flake check
nix develop -c just check
```

These checks use fixtures and the scripted provider. They need no model
weights, provider account, memory service or KVM. Include new source files
in Git so Nix sees them.

For trusted local changes, use `just program-test` to check the built program,
`just shell-test` for the guest shell with KVM, `just vm-test` for the
disposable NixOS guest or `just bench-local` for
a real GGUF benchmark in the development shell. Report which checks ran.
For performance changes include the model, settings, trial count, latency
and verified success count. Include failed trials.

## Submit a change

Keep the diff focused. Add a regression test for a bug fix and update
the examples for changed commands. Skills belong in `skills/catalog.json`
and a matching `skills/NAME/SKILL.md`. A skill must not grant tool access.

Use synthetic examples. Review the diff for private paths, credentials,
machine identifiers and model data. Follow the [security policy](SECURITY.md)
for sensitive reports. Contributions are licensed under the [MIT License](LICENSE).
