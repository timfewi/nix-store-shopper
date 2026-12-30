{ pkgs, blood }:
let
  inherit (pkgs) lib;
  kernel = pkgs.linuxPackages.kernel;
  cc = import ./blood-cc.nix { inherit pkgs; };
  tools = pkgs.buildEnv {
    name = "shopper-guest-tools";
    paths = [
      (import ./offline-blood.nix { inherit pkgs blood; })
      (import ./rlm-blood.nix { inherit pkgs blood; })
    ]
    ++ (with pkgs; [
      bashInteractive
      busybox
      clang
      coreutils
      diffutils
      fd
      findutils
      gawk
      git
      gnugrep
      gnused
      jq
      just
      nix
      nodejs
      patch
      python3
      ripgrep
      util-linux
    ]);
    pathsToLink = [ "/bin" ];
    ignoreCollisions = true;
  };
  closure = pkgs.closureInfo {
    rootPaths = [
      tools
      pkgs.path
      cellCache
      cc
    ];
  };
  modules = pkgs.makeModulesClosure {
    kernel = pkgs.aggregateModules [ kernel.modules ];
    firmware = pkgs.emptyDirectory;
    rootModules = [
      "virtio_pci"
      "virtio_console"
      "9pnet_virtio"
      "9p"
      "overlay"
    ];
  };
  # The compiled library functions, so the first cell of a fresh guest starts quickly.
  cellCache =
    pkgs.runCommand "shopper-cell-cache"
      {
        nativeBuildInputs = [
          blood
          pkgs.clang
          pkgs.util-linux
        ];
        BLOOD_CC = "${cc}";
        BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
        BLOOD_TOOLCHAIN_AUTO = 0;
        SHOPPER_CELL_CACHE = "";
      }
      ''
        export HOME=$PWD
        bash ${../guest}/cell run <<'END'
        let lines: Vec<str> = "a b".split(" ")
        if lines.is_empty() {
            save("lines", lines)?
            let kept: Vec<str> = saved("lines")?
            let run = bash(read("x")?)?
            say(ask("''${run.code} ''${kept.len()}", run.text)?)?
        }
        END
        bash ${../guest}/cell vet
        cp -r .cache/blood $out
      '';
  etc = {
    "/etc/passwd" = ''
      root:x:0:0::/root:/bin/sh
      shell:x:1000:1000::/home/shell:/bin/bash
      nixbld1:x:30001:30000::/var/empty:/bin/sh
    '';
    "/etc/group" = ''
      root:x:0:
      shell:x:1000:
      nixbld:x:30000:nixbld1
    '';
    "/etc/hosts" = ''
      127.0.0.1 localhost shopper
      ::1 localhost
    '';
    "/etc/nix.conf" = ''
      experimental-features = nix-command flakes
      sandbox = false
      substituters =
      flake-registry =
    '';
    "/etc/environment" = ''
      BLOOD_CC=${cc}
      BLOOD_STD_STORE=${blood}/libexec/blood/std-store
      BLOOD_TOOLCHAIN_AUTO=0
      SHOPPER_CELL_CACHE=${cellCache}
    '';
    "/guest.conf" = "${tools} ${closure}/registration ${pkgs.path}\n";
  };
  initrd = pkgs.makeInitrdNG {
    contents = [
      {
        source = "${pkgs.busybox}/bin";
        target = "/bin";
      }
      {
        source = "${pkgs.kmod}/bin/modprobe";
        target = "/sbin/modprobe";
      }
      {
        source = "${modules}/lib";
        target = "/lib";
      }
      {
        source = pkgs.writeScript "init" (builtins.readFile ../guest/init.sh);
        target = "/init";
      }
    ]
    ++ lib.mapAttrsToList (target: text: {
      inherit target;
      source = pkgs.writeText (baseNameOf target) text;
    }) etc;
  };
  host = pkgs.closureInfo {
    rootPaths = [
      tools
      closure
      pkgs.path
      pkgs.qemu_kvm
    ];
  };
in
pkgs.writeShellScriptBin "run-guest" ''
  set -eu
  session=$1 inbox=$2 shopper=$3 cpus=$4 memory=$5
  binds=()
  while read -r path; do binds+=(--ro-bind "$path" "$path"); done < ${host}/store-paths
  scripts=()
  for script in start.sh repl ask enter nixr nix-call rlm.nix cell rlm.blood; do scripts+=(--ro-bind "${../guest}/$script" "/boot/$script"); done
  shares=()
  for name in store seed context inbox boot; do
    source=/$name
    if [[ $name == store ]]; then source=/nix/store; fi
    shares+=(
      -fsdev "local,id=$name,path=$source,security_model=none,readonly=on,multidevs=remap"
      -device "virtio-9p-pci,fsdev=$name,mount_tag=$name"
    )
  done
  exec ${pkgs.bubblewrap}/bin/bwrap \
    --unshare-all --unshare-user --disable-userns --cap-drop ALL \
    --die-with-parent --new-session --clearenv --hostname shopper \
    --dev /dev --dev-bind /dev/kvm /dev/kvm --proc /proc --tmpfs /tmp \
    "''${binds[@]}" \
    --ro-bind ${kernel}/bzImage /kernel --ro-bind ${initrd}/initrd /initrd \
    --ro-bind "$session/seed" /seed \
    --ro-bind "$session/context" /context \
    --ro-bind "$inbox" /inbox \
    --tmpfs /boot ''${scripts[@]} --ro-bind "$shopper" /boot/shopper \
    --remount-ro / -- \
    ${pkgs.qemu_kvm}/bin/qemu-system-x86_64 \
    -machine microvm,accel=kvm,isa-serial=on,pcie=on -cpu host -smp "$cpus" -m "$memory" \
    -nodefaults -no-user-config -no-reboot -display none -monitor none -nic none \
    -sandbox on,obsolete=deny,elevateprivileges=deny,spawn=deny,resourcecontrol=deny \
    -chardev stdio,id=frames,signal=off \
    -device virtio-serial-pci -device virtserialport,chardev=frames,name=frames \
    -chardev file,id=console,path=/dev/stderr -serial chardev:console \
    "''${shares[@]}" \
    -kernel /kernel -initrd /initrd -append "console=ttyS0 quiet loglevel=1 panic=-1 reboot=t"
''
