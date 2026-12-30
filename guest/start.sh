#!/bin/sh
export PATH=/bin
nix-store --load-db < "$1"
nix-daemon > /dev/null 2>&1 &
ip link set lo up
port=$(grep -lx frames /sys/class/virtio-ports/*/name)
port=/dev/$(basename "$(dirname "$port")")
/boot/shopper guest 0<> "$port" 1>&0 2> /dev/ttyS0
reboot -f
