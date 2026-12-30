set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

import? 'local.just'

[default]
[private]
default:
    @just --list --unsorted --list-heading $'Nix Store Shopper\n'

[doc('Build the CLI and link its helper programs.')]
[group('Development')]
[working-directory('cli')]
build: helpers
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
sangulum checkout: helpers
    engine=$(nix --extra-experimental-features 'nix-command flakes' build --no-link --print-out-paths "$1#engine")
    export SANGULUM_ENGINE=$engine/bin/sangulum
    export SANGULUM_BUILD_HOME=${SANGULUM_BUILD_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/sangulum-build}
    mkdir -p -m 700 "$SANGULUM_BUILD_HOME"
    name=shopper-$(date +%s%N)
    "$1/build/sangulum" verify nix-store-shopper --project cli --keep-outputs "$name"
    install -m 755 "$SANGULUM_BUILD_HOME/outputs/$name/build/nix-store-shopper" build/nix-store-shopper
    rm -r "$SANGULUM_BUILD_HOME/outputs/$name"

[arg("args", help="Arguments passed to the chat command.")]
[doc('Start a local model session.')]
[group('Chat')]
local *args: build
    @build/nix-store-shopper chat local "$@"

[doc('Fetch and link the VM for guest modes.')]
[group('Virtual Machines')]
guest: build
    test -n "$SHOPPER_GUEST"
    ln -sfn "$(nix --extra-experimental-features nix-command build --no-link --print-out-paths "$SHOPPER_GUEST")" build/lib/guest

[doc('Boot an offline VM with a disposable copy of budget.blood.')]
[group('Virtual Machines')]
vm:
    @runner=$(nix-build nix/microvm.nix --arg interactive true --no-out-link --max-jobs 1 --cores 2); exec "$runner/bin/microvm-run"

[doc('Lint the Nix, shell and Blood sources.')]
[group('Testing')]
lint: lint-cli
    deadnix --fail flake.nix guest nix
    for path in flake.nix guest nix; do statix check "$path"; done
    shellcheck --severity=warning $(grep -lE '^#(!.*sh$| shellcheck shell=)' guest/* benchmarks/*)

[doc('Lint the sources, check the CLI and run unit tests.')]
[group('Testing')]
check: build lint check-cli (test-tagged "program")

[doc('Test the built program without a guest.')]
[group('Testing')]
program-test: build (test-tagged "program")

[doc('Test the guest modes in KVM guests.')]
[group('Testing')]
shell-test: guest (test-tagged "vm")

[doc('Check two offline sessions in a disposable VM.')]
[group('Testing')]
vm-test:
    @runner=$(nix-build nix/microvm.nix --no-out-link --max-jobs 1 --cores 2); systemd-run --user --scope --quiet -p RuntimeMaxSec=600s -p TimeoutStopSec=3s -- "$runner/bin/microvm-run" 2>&1 | grep -aE 'shopper-test-start|SHOPPER_VM_PASS|Power down' | awk '{ print } /SHOPPER_VM_PASS/ { passed=1 } END { exit !passed }'

[doc('Measure three local sessions and verify the answers.')]
[group('Benchmarks')]
bench-local: build
    @bash benchmarks/local.sh

[private]
[working-directory('cli')]
check-cli:
    blood --frozen check
    blood --frozen test --skip-tag program,vm

[private]
[working-directory('cli')]
test-tagged tag:
    SHOPPER_TEST_PROGRAM="$(realpath ../build/nix-store-shopper)" BLOOD_NO_VERDICT_CACHE=1 BLOOD_JOBS=8 timeout --kill-after=5 600 blood --frozen test --tag "$1"

[private]
[working-directory('cli')]
lint-cli:
    blood --frozen lint

[private]
helpers:
    mkdir -p build/lib
    ln -sfn nix-store-shopper build/shopper
    ln -sfn "$(command -v tmux)" build/lib/tmux
    ln -sfn ../../skills build/lib/skills
    ln -sfn "$SHOPPER_MCP_NIXOS" build/lib/mcp-nixos
    if [[ -n "$SHOPPER_ICHNORA" ]]; then ln -sfn "$SHOPPER_ICHNORA" build/lib/ichnora; fi
    ln -sfn "$SHOPPER_LLAMA_SERVER" build/lib/llama-server
    ln -sfn "$SHOPPER_FLYCTL" build/lib/flyctl
