# Security policy

The current development branch is the target for security fixes.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting option if available. If it
is unavailable, open an issue titled “Private reporting channel requested”
and wait for a maintainer to arrange a private channel. Keep the public
request free of technical details. Never post credentials or real user data.

In private, include the affected revision, impact and minimal steps using
synthetic data. Revoke exposed credentials at their provider.

## Trust boundaries

Run host mode only in trusted checkouts. File selection and prompt
instructions do not isolate processes. Explicitly enabling tools can
make file contents, project memory or infrastructure metadata available
to the selected provider. Inspect edits before running changed code.

Local inference requires trusted GGUF files. Keep them outside the checkout.
The guest shell isolates model commands in an offline virtual machine and
exports patches only. A hosted model can still read every tracked file of
the checkout there. Review a patch and its test changes before applying it.
The disposable NixOS guest uses a scripted model. See the [execution model](docs/architecture.md)
for the current isolation limits.
