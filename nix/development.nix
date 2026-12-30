{ pkgs, runtime }:
let
  blood = pkgs.callPackage ./blood.nix { };
  host = import ./host-tools.nix { inherit pkgs; };
  guest = import ./guest.nix { inherit pkgs blood; };
  outputOf = package: "${builtins.unsafeDiscardOutputDependency package.drvPath}^out";
  agent = withGuest: outputOf (import ./package.nix { inherit pkgs runtime withGuest; });
  inherit (pkgs.stdenv.hostPlatform) isx86_64;
  # A new machine and every action of Sangulum Build start with an empty package cache.
  offlineBlood = import ./offline-blood.nix { inherit pkgs blood; };
  # Keep the derivation available even when the CLI does not compile yet.
  launcher = pkgs.writeShellScriptBin "shopper" ''
    set -e
    agent="${agent false}"
    case " $* " in
      *" --shell "* | *" --blood "* | *" --nix-rlm "*) agent="${agent isx86_64}" ;;
    esac
    package=$(nix --extra-experimental-features nix-command build --no-link --print-out-paths "$agent")
    exec "$package/bin/shopper" "$@"
  '';
in
{
  packages = [
    offlineBlood
    pkgs.tmux
    launcher
    runtime.flyctl
    runtime.llama-cpp
  ]
  ++ builtins.attrValues host
  ++ (with pkgs; [
    clang
    just
    jq
    nixfmt
    deadnix
    statix
    shellcheck
    coreutils
  ])
  ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
    pkgs.iproute2
    pkgs.util-linux
  ];
  env = {
    BLOOD_CC = "${import ./blood-cc.nix { inherit pkgs; }}";
    BLOOD_STD_STORE = "${blood}/libexec/blood/std-store";
    BLOOD_TOOLCHAIN_AUTO = "0";
    SANGULUM_BLOOD_V1_PATH = pkgs.lib.makeBinPath (
      [ offlineBlood ]
      ++ (with pkgs; [
        clang
        bash
        coreutils
        findutils
        gawk
        git
        gnugrep
        gnused
        gnutar
      ])
    );
    SHOPPER_LLAMA_SERVER = "${runtime.llama-cpp}/bin/llama-server";
    SHOPPER_MCP_NIXOS = "${host.mcp-nixos}/bin/mcp-nixos";
    SHOPPER_ICHNORA = if host ? ichnora then "${host.ichnora}/bin/ichnora" else "";
    SHOPPER_GUEST = if isx86_64 then outputOf guest else "";
    SHOPPER_FLYCTL = "${runtime.flyctl}/bin/flyctl";
  };
}
