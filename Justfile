set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

default:
    @just --list

build:
    mkdir -p build/lib
    blood --frozen build -o build/nix-store-shopper
    cp agent.mjs chat.mjs fly.mjs evidence.mjs build/lib/
    ln -sfn "$SHOPPER_PI_MODULES" build/lib/node_modules
    ln -sfn "$(dirname "$SHOPPER_PI_MODULES")" build/lib/pi
    ln -sfn "$(command -v node)" build/lib/node
    ln -sfn "$SHOPPER_FLYCTL" build/lib/flyctl

start *args: build
    @build/nix-store-shopper "$@"

chat model *args: build
    @secretspec run --profile chat --reason "Run coding session" -- build/nix-store-shopper chat "$@"

check: build
    blood --frozen check
    blood --frozen lint
    blood --frozen test
    node --test evidence.test.mjs session.test.mjs
    secretspec schema --profile chat > /dev/null
    secretspec schema --profile anthropic > /dev/null
    secretspec schema --profile sprites > /dev/null

sonnet *args: build
    @secretspec run --profile anthropic --reason "Run Sonnet coding session" -- build/nix-store-shopper chat claude-sonnet-5-6 "$@"

# Boot an isolated offline session with a disposable copy of budget.blood.
vm:
    @runner=$(nix-build microvm.nix --arg interactive true --no-out-link --max-jobs 1 --cores 2); exec "$runner/bin/microvm-run"

# Check the guest with the same project seed and two offline variants.
vm-test:
    @runner=$(nix-build microvm.nix --no-out-link --max-jobs 1 --cores 2); systemd-run --user --scope --quiet -p RuntimeMaxSec=90s -p TimeoutStopSec=3s -- "$runner/bin/microvm-run" 2>&1 | grep -aE 'shopper-test-start|SHOPPER_VM_PASS|Power down' | awk '{ print } /SHOPPER_VM_PASS/ { passed=1 } END { exit !passed }'
