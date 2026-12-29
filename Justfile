set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

default:
    @just --list

build: bridge
    cd cli && blood --frozen build -o ../build/nix-store-shopper

# Build and test the Blood program with a built checkout of Sangulum Build.
sangulum checkout: bridge
    #!/usr/bin/env bash
    set -euo pipefail
    engine=$(nix --extra-experimental-features 'nix-command flakes' build --no-link --print-out-paths "$1#engine")
    export SANGULUM_ENGINE=$engine/bin/sangulum
    export SANGULUM_BUILD_HOME=${SANGULUM_BUILD_HOME:-${XDG_STATE_HOME:-$HOME/.local/state}/sangulum-build}
    mkdir -p -m 700 "$SANGULUM_BUILD_HOME"
    name=shopper-$(date +%s%N)
    "$1/build/sangulum-build" verify nix-store-shopper --project cli --keep-outputs "$name"
    install -m 755 "$SANGULUM_BUILD_HOME/outputs/$name/build/nix-store-shopper" build/nix-store-shopper
    rm -r "$SANGULUM_BUILD_HOME/outputs/$name"

# Assemble everything around the Blood program.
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

# Fetch and link the virtual machine for `chat --shell`.
guest: build
    test -n "$SHOPPER_GUEST"
    ln -sfn "$(nix --extra-experimental-features nix-command build --no-link --print-out-paths "$SHOPPER_GUEST")" build/lib/guest

start *args: build
    @build/nix-store-shopper "$@"

local *args: build
    @build/nix-store-shopper chat local "$@"

# Exercise the shell kernel against real KVM guests.
shell-test: guest
    @systemd-run --user --scope --quiet -p RuntimeMaxSec=90s -p TimeoutStopSec=3s -- node --test tests/guest/*.test.mjs

host-test: build
    @node tests/host.mjs

bench-local: build
    @node benchmarks/local.mjs

chat model *args: build
    @secretspec run --profile chat --reason "Run coding session" -- build/nix-store-shopper chat "$@"

check: build
    cd cli && blood --frozen check
    cd cli && blood --frozen lint
    cd cli && blood --frozen test
    node --test tests/*.test.mjs
    secretspec schema --profile chat > /dev/null
    secretspec schema --profile anthropic > /dev/null
    secretspec schema --profile sprites > /dev/null

sonnet *args: build
    @secretspec run --profile anthropic --reason "Run Sonnet coding session" -- build/nix-store-shopper chat claude-sonnet-5-6 "$@"

# Boot an isolated offline session with a disposable copy of budget.blood.
vm:
    @runner=$(nix-build nix/microvm.nix --arg interactive true --no-out-link --max-jobs 1 --cores 2); exec "$runner/bin/microvm-run"

# Check the guest with the same project seed and two offline variants.
vm-test:
    @runner=$(nix-build nix/microvm.nix --no-out-link --max-jobs 1 --cores 2); systemd-run --user --scope --quiet -p RuntimeMaxSec=90s -p TimeoutStopSec=3s -- "$runner/bin/microvm-run" 2>&1 | grep -aE 'shopper-test-start|SHOPPER_VM_PASS|Power down' | awk '{ print } /SHOPPER_VM_PASS/ { passed=1 } END { exit !passed }'
