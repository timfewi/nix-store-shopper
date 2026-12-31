#!/bin/busybox sh
set -eu
export PATH=/bin
mkdir -p /proc /sys /dev /root
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -t devtmpfs dev /dev
for module in virtio_pci virtio_console 9pnet_virtio 9p overlay; do /sbin/modprobe "$module"; done

read -r tools database nixpkgs < /guest.conf
share() {
  mkdir -p "$2"
  mount -t 9p -o "trans=virtio,version=9p2000.L,ro,cache=${3:-loose},msize=512000,nosuid,nodev" "$1" "$2"
}
mount -t tmpfs -o mode=0755,size=70% root /root
cd /root
mkdir -p dev proc sys run etc/nix tmp out work usr/bin nix/store nix/var nix/.upper nix/.work
share store nix/.lower
share seed seed
share context context none
share inbox inbox none
share boot boot
mount -t overlay -o "lowerdir=nix/.lower,upperdir=nix/.upper,workdir=nix/.work" store nix/store
chmod 1777 tmp
mount -t tmpfs -o mode=0755,size=320m out out
for number in $(seq 32); do : > "out/$number"; done
chmod 0666 out/*
chmod 1775 nix/store
ln -s "$tools/bin" bin
ln -s "$tools/bin/env" usr/bin/env
cp /etc/passwd /etc/group /etc/environment /etc/hosts etc/
cp /etc/nix.conf etc/nix/
mkdir -p nix/var/nix/db
cat "nix/store/${database##*/}/db.sqlite" > nix/var/nix/db/db.sqlite
cat "nix/store/${database##*/}/schema" > nix/var/nix/db/schema
mkdir -p home/shell
chown shell:shell home/shell
for name in dev proc sys; do mount --move "/$name" "$name"; done
mkdir -p dev/pts dev/shm
ln -s /proc/self/fd dev/fd
for stream in 0:stdin 1:stdout 2:stderr; do ln -s "/proc/self/fd/${stream%%:*}" "dev/${stream#*:}"; done
mount -t devpts devpts dev/pts
mount -t tmpfs -o mode=1777 shm dev/shm
hostname shopper
export NIX_PATH="nixpkgs=$nixpkgs"
exec switch_root /root /bin/sh /boot/start.sh
