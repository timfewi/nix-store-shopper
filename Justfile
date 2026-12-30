set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

[default]
[private]
default:
    @just --list --unsorted --list-heading $'Nix Store Shopper\n'

[doc('Build the CLI and assemble the bridge.')]
[group('Development')]
[working-directory('cli')]
build: bridge
    blood --frozen build -o ../build/nix-store-shopper

[arg("args", help="Arguments passed to the CLI.")]
[doc('Run the CLI with the supplied arguments.')]
[group('Development')]
start *args: build
    @build/nix-store-shopper "$@"

[arg("checkout", help="Path to a built Sangulum Build checkout.")]
[doc('Build and test the CLI with Sangulum Build.')]
[group('Development')]
[script('bash', '-euo', 'pipefail')]
sangulum checkout: bridge
    engine=$(nix --extra-experimental-features 'nix-command flakes' build --no-link --print-out-paths "$1#engine")
    export SANGULUM_ENGINE=$engine/bin/sangulum
    export SANGULUM_BUILD_HOME=${SANGULUM_BUILD_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/sangulum-build}
    mkdir -p -m 700 "$SANGULUM_BUILD_HOME"
    name=shopper-$(date +%s%N)
    "$1/build/sangulum-build" verify nix-store-shopper --project cli --keep-outputs "$name"
    install -m 755 "$SANGULUM_BUILD_HOME/outputs/$name/build/nix-store-shopper" build/nix-store-shopper
    rm -r "$SANGULUM_BUILD_HOME/outputs/$name"

[arg("args", help="Arguments passed to the chat command.")]
[doc('Start a local model session.')]
[group('Chat')]
local *args: build
    @build/nix-store-shopper chat local "$@"

[arg("args", help="Arguments passed to the chat command.")]
[arg("model", help="Model ID to use for the session.")]
[doc('Start a session with the selected model.')]
[group('Chat')]
chat model *args: build
    @secretspec run --profile chat --reason "Run coding session" -- build/nix-store-shopper chat "$@"

[arg("args", help="Arguments passed to the chat command.")]
[doc('Start a Claude Sonnet session.')]
[group('Chat')]
sonnet *args: build
    @secretspec run --profile anthropic --reason "Run Sonnet coding session" -- build/nix-store-shopper chat claude-sonnet-5-6 "$@"

[doc('Fetch and link the VM for guest modes.')]
[group('Virtual Machines')]
guest: build
    test -n "$SHOPPER_GUEST"
    ln -sfn "$(nix --extra-experimental-features nix-command build --no-link --print-out-paths "$SHOPPER_GUEST")" build/lib/guest

[doc('Boot an offline VM with a disposable copy of budget.blood.')]
[group('Virtual Machines')]
vm:
    @runner=$(nix-build nix/microvm.nix --arg interactive true --no-out-link --max-jobs 1 --cores 2); exec "$runner/bin/microvm-run"

[doc('Check the CLI, run unit tests and validate secret schemas.')]
[group('Testing')]
check: build check-cli
    node --test tests/*.test.mjs
    secretspec schema --profile chat > /dev/null
    secretspec schema --profile anthropic > /dev/null
    secretspec schema --profile sprites > /dev/null

[doc('Run host integration tests.')]
[group('Testing')]
host-test: build
    @node tests/host.mjs

[doc('Test the shell kernel in KVM guests.')]
[group('Testing')]
shell-test: guest
    @for suite in tests/guest/*.test.mjs; do systemd-run --user --scope --quiet -p RuntimeMaxSec=600s -p TimeoutStopSec=3s -- node --test "$suite"; done

[doc('Check two offline sessions in a disposable VM.')]
[group('Testing')]
vm-test:
    @runner=$(nix-build nix/microvm.nix --no-out-link --max-jobs 1 --cores 2); systemd-run --user --scope --quiet -p RuntimeMaxSec=600s -p TimeoutStopSec=3s -- "$runner/bin/microvm-run" 2>&1 | grep -aE 'shopper-test-start|SHOPPER_VM_PASS|Power down' | awk '{ print } /SHOPPER_VM_PASS/ { passed=1 } END { exit !passed }'

[doc('Measure three local sessions and verify the answers.')]
[group('Benchmarks')]
bench-local: build
    @node benchmarks/local.mjs

[private]
[working-directory('cli')]
check-cli:
    blood --frozen check
    blood --frozen lint
    blood --frozen test

[private]
bridge:
    mkdir -p build/lib/providers build/lib/tools
    ln -sfn nix-store-shopper build/shopper
    ln -sfn "$(command -v tmux)" build/lib/tmux
    cp bridge/*.mjs build/lib/
    cp bridge/providers/*.mjs build/lib/providers/
    cp bridge/tools/*.mjs build/lib/tools/
    ln -sfn ../../skills build/lib/skills
    ln -sfn "$SHOPPER_MCP_NIXOS" build/lib/mcp-nixos
    if [[ -n "$SHOPPER_ICHNORA" ]]; then ln -sfn "$SHOPPER_ICHNORA" build/lib/ichnora; fi
    ln -sfn "$SHOPPER_LLAMA_SERVER" build/lib/llama-server
    ln -sfn "$SHOPPER_PI_MODULES" build/lib/node_modules
    ln -sfn "$(dirname "$SHOPPER_PI_MODULES")" build/lib/pi
    ln -sfn "$(command -v node)" build/lib/node
    ln -sfn "$SHOPPER_FLYCTL" build/lib/flyctl
